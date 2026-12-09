// Drive the checked-out listener's callbacks with an in-memory state file,
// a manual retry round and a webhook that explicitly accepts or rejects each POST.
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
  const files = new Map();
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
    console: { log(line) { assert.doesNotMatch(line, /\berror:/); } },
    AbortSignal,
    setInterval() {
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
      if (holdRetry) await new Promise((resolve) => { releaseRetry = resolve; });
      return { ok: status === 200, status, text: async () => "rejected" };
    },
  };
  const boot = () => vm.runInNewContext(source + `
    C = { ...fixtureConfig, routing: compileRouting(fixtureConfig), ...reliability(fixtureConfig) };
    if (savedState) S = JSON.parse(savedState);
    syncBots();
    ({ reportEnd, onItem, drain: () => catchUpChain, tick: () => mainBot.retryRound() })
  `, { ...context, savedState: files.get(stateFile) }, { filename: listener });
  let api = boot();
  const snapshot = async (threads) => {
    await api.onItem(endpoint, { kind: "snapshot", snapshot: { threads } },
      true, { ws: { readyState: 1 }, gen: 0 });
    await api.drain();
  };

  await snapshot([]);
  await api.reportEnd(endpoint, thread, run.id, { live: true });
  assert.deepEqual(statuses, [firstStatus]);
  const retained = Boolean(JSON.parse(files.get(stateFile)).finished[run.id].e);
  if (order === "snapshot first") {
    await snapshot([thread]);
    assert.deepEqual(statuses, [firstStatus], "a reconnect leaves the retry to the timer");
    await api.tick();
  } else if (order === "retry first") {
    await api.tick();
    await snapshot([thread]);
  } else if (order === "overlap during retry") {
    // The retry timer has drained the queue and its POST is still in flight
    // when the reconnect snapshot runs.
    holdRetry = true;
    const pending = api.tick();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(releaseRetry, "the retry reached the webhook");
    holdRetry = false;
    await snapshot([thread]);
    assert.deepEqual(statuses, [400, 200], "a reconnect does not post beside the pending retry");
    releaseRetry();
    await pending;
  }
  // A fresh process loads the last saved state and runs its first full snapshot.
  api = boot();
  await snapshot([thread]);
  assert.equal(eventIds.size, 1);
  return { retained, statuses };
}

(async () => {
  const initialSuccess = await replay(200, "snapshot first");
  const snapshotFirst = await replay(400, "snapshot first");
  const retryFirst = await replay(400, "retry first");
  const restartBeforeRetry = await replay(400, "restart before retry");
  const overlapDuringRetry = await replay(400, "overlap during retry");
  console.log(JSON.stringify({ initialSuccess, snapshotFirst, retryFirst, restartBeforeRetry, overlapDuringRetry }));
})().catch((error) => { console.error(error); process.exitCode = 1; });
