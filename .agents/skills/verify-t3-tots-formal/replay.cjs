// Drive the checked-out listener's callbacks with an in-memory state file,
// a manual interval and a webhook that explicitly accepts or rejects each POST.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { createRequire } = require("node:module");

const listener = path.resolve(__dirname, "../../../tools/t3listen");
const localRequire = createRequire(listener);
const source = fs.readFileSync(listener, "utf8");
const thread = { id: "thread-1", status: "idle", updatedAt: new Date().toISOString() };
const run = { id: "run-1", status: "completed", startedAt: thread.updatedAt, completedAt: thread.updatedAt };
const endpoint = { base: "https://t3.invalid" };
const webhook = "https://webhook.invalid";

async function replay(firstStatus, order) {
  const statuses = [];
  const eventIds = new Set();
  const intervals = [];
  const files = new Map();
  let holdSnapshot = false;
  let releaseSnapshot;
  let holdRetry = false;
  let releaseRetry;
  const stateFile = path.join(path.dirname(listener), "listen-state.json");
  const memoryFS = {
    writeFileSync(file, data) {
      assert.equal(file, stateFile + ".part");
      files.set(file, data);
    },
    renameSync(from, to) {
      assert.equal(from, stateFile + ".part");
      assert.equal(to, stateFile);
      files.set(to, files.get(from));
      files.delete(from);
    },
  };
  const context = {
    __dirname: path.dirname(listener),
    fixtureConfig: { machine: "fixture", url: webhook },
    module: { exports: {} },
    require: (id) => id === "fs" ? memoryFS : localRequire(id),
    process: { argv: [], env: {} },
    console: { log() {} },
    AbortSignal,
    setInterval(callback, ms) {
      if (ms === 60000) intervals.push(callback);
      return { unref() {} };
    },
    async fetch(url, options) {
      if (url === endpoint.base + "/api/orchestration/threads/" + thread.id) {
        return { ok: true, json: async () => ({ projection: { runs: [run] } }) };
      }
      assert.equal(url, webhook);
      assert.equal(options.method, "POST");
      const event = JSON.parse(options.body);
      assert.equal(event.event, "thread.finished");
      assert.equal(event.runId, run.id);
      assert.ok(event.eventId);
      eventIds.add(event.eventId);
      const status = statuses.length === 0 ? firstStatus : 200;
      statuses.push(status);
      if (holdSnapshot) await new Promise((resolve) => { releaseSnapshot = resolve; });
      if (holdRetry) await new Promise((resolve) => { releaseRetry = resolve; });
      return { ok: status === 200, status, text: async () => "rejected" };
    },
  };
  const api = vm.runInNewContext(source + "\nC = fixtureConfig; ({reportEnd, onItem})",
    context, { filename: listener });
  const snapshot = (threads) => api.onItem(endpoint, { kind: "snapshot", snapshot: { threads } },
    true, { ws: { readyState: 1 }, gen: 0 });
  const tick = async () => { for (const callback of intervals) await callback(); };

  await snapshot([]);
  await api.reportEnd(endpoint, thread, run.id, { live: true });
  assert.deepEqual(statuses, [firstStatus]);
  const retained = Boolean(JSON.parse(files.get(stateFile)).finished[run.id].e);
  if (order === "snapshot first") {
    await snapshot([thread]);
    await tick();
  } else if (order === "retry first") {
    await tick();
    await snapshot([thread]);
  } else if (order === "overlap during retry") {
    // The retry timer has drained the queue and its POST is still in flight
    // when the reconnect snapshot replays the saved payload.
    holdRetry = true;
    const pending = tick();
    while (!releaseRetry) await new Promise((resolve) => setImmediate(resolve));
    holdRetry = false;
    await snapshot([thread]);
    releaseRetry();
    await pending;
  } else {
    // Let the retry finish while the snapshot is still awaiting its POST.
    holdSnapshot = true;
    const pending = snapshot([thread]);
    holdSnapshot = false;
    await tick();
    releaseSnapshot?.();
    await pending;
  }
  assert.equal(eventIds.size, 1);
  return { retained, statuses };
}

(async () => {
  const initialSuccess = await replay(200, "snapshot first");
  const snapshotFirst = await replay(400, "snapshot first");
  const retryFirst = await replay(400, "retry first");
  const overlapping = await replay(400, "overlap");
  const overlapDuringRetry = await replay(400, "overlap during retry");
  console.log(JSON.stringify({ initialSuccess, snapshotFirst, retryFirst, overlapping, overlapDuringRetry }));
})().catch((error) => { console.error(error); process.exitCode = 1; });
