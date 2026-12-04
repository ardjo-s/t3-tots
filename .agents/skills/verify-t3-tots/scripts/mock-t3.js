#!/usr/bin/env node
// Mock T3 Code server for verify-t3-tots. Serves <run>/t3home/seed.json over the HTTP + websocket API that t3ctl and
// t3listen use, applies the commands they send, and logs every call to <evidence>/mock-requests.jsonl (token never logged).
// Usage: node mock-t3.js <run-dir> <evidence-dir>   (vt mock-start runs it). Prints MOCK_READY when it listens.
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), crypto = require("crypto");
const [RUN, EVID] = process.argv.slice(2);
if (!RUN || !EVID) { console.error("usage: mock-t3.js <run-dir> <evidence-dir>"); process.exit(2); }
const RUN_ID = path.basename(RUN), HOME3 = path.join(RUN, "t3home"), TOKEN = "verify-fixture", LOG = path.join(EVID, "mock-requests.jsonl");
const S = JSON.parse(fs.readFileSync(path.join(HOME3, "seed.json"), "utf8"));
const log = (o) => fs.appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...o }) + "\n");
const authOf = (h) => (h === "Bearer " + TOKEN ? "fixture" : h ? "other" : "none");
const threadOf = (id) => S.threads.find((t) => t.id === id);

function apply(p) { // side effects of orchestration.dispatchCommand that the tools read back
  const t = threadOf(p.threadId), pr = S.projections[p.threadId], now = new Date().toISOString();
  if (!t) return { rpcFailure: `mock: no thread ${p.threadId}` };
  if (p.type === "thread.settle") { t.settledAt = now; delete t.settledOverride; }
  else if (p.type === "thread.unsettle") t.settledOverride = "unsettled";
  else if (p.type === "thread.metadata.update") t.title = p.title;
  else if (p.type === "runtime-request.respond") {
    const r = pr.runtimeRequests.find((x) => x.id === p.requestId); if (!r) return { rpcFailure: `mock: no request ${p.requestId}` };
    Object.assign(r, { status: "resolved", resolvedAt: now }, p.decision ? { decision: p.decision } : {}, p.answers ? { answers: p.answers } : {});
    if (t.pendingRuntimeRequest && t.pendingRuntimeRequest.id === p.requestId) delete t.pendingRuntimeRequest;
  } else if (p.type === "message.dispatch") {
    pr.turnItems.push({ type: "user_message", role: "user", id: p.messageId, text: p.text, createdAt: now });
    pr.runs.push({ id: `run-mock-${pr.runs.length + 1}`, ordinal: pr.runs.length + 1, userMessageId: p.messageId, status: "running", startedAt: now });
  } else return { rpcFailure: `mock: unsupported command ${p.type}` };
  t.updatedAt = now; return {};
}

function send(sock, obj) {
  const b = Buffer.from(JSON.stringify(obj)), n = b.length; let h;
  if (n < 126) h = Buffer.from([0x81, n]);
  else if (n < 65536) h = Buffer.from([0x81, 126, n >> 8, n & 255]);
  else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); }
  sock.write(Buffer.concat([h, b]));
}
function onMessage(sock, m) {
  if (m._tag === "Ping") return send(sock, { _tag: "Pong" });
  if (m._tag !== "Request") return; // Ack, Pong
  log({ kind: "rpc", tag: m.tag, payload: m.payload });
  if (m.tag === "orchestration.subscribeShell") return send(sock, { _tag: "Chunk", requestId: m.id, values: [{ kind: "snapshot", snapshot: { projects: S.projects, threads: S.threads } }] });
  const value = m.tag === "orchestration.dispatchCommand" ? apply(m.payload) : m.tag === "orchestration.getArchivedShellSnapshot" ? { threads: [] } : { rpcFailure: `mock: unsupported rpc ${m.tag}` };
  send(sock, { _tag: "Exit", requestId: m.id, exit: value.rpcFailure ? { _tag: "Failure", cause: { message: value.rpcFailure } } : { _tag: "Success", value } });
}

const srv = http.createServer((req, res) => {
  const auth = authOf(req.headers.authorization), u = decodeURIComponent(req.url.split("?")[0]);
  log({ kind: "http", method: req.method, url: u, auth });
  res.setHeader("x-verify-t3-tots-run", RUN_ID); res.setHeader("content-type", "application/json");
  if (auth !== "fixture") { res.statusCode = 401; return res.end("{}"); }
  if (u === "/api/orchestration/shell") return res.end(JSON.stringify({ projects: S.projects, threads: S.threads, archivedThreads: [] }));
  const m = u.match(/^\/api\/orchestration\/threads\/(.+)$/);
  if (m && S.projections[m[1]]) return res.end(JSON.stringify({ projection: { thread: threadOf(m[1]), ...S.projections[m[1]] } }));
  res.statusCode = 404; res.end("{}");
});
srv.on("upgrade", (req, sock) => {
  const auth = authOf(req.headers.authorization); log({ kind: "ws-open", url: req.url, auth });
  if (auth !== "fixture") return sock.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
  const accept = crypto.createHash("sha1").update(req.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  let buf = Buffer.alloc(0);
  sock.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 2) {
      let len = buf[1] & 127, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (buf.length < off + 4 + len) return;
      const op = buf[0] & 15, mask = buf.subarray(off, off + 4), body = Buffer.from(buf.subarray(off + 4, off + 4 + len)).map((b, i) => b ^ mask[i % 4]);
      buf = buf.subarray(off + 4 + len);
      if (op === 8) return sock.end();
      if (op === 1) onMessage(sock, JSON.parse(body.toString("utf8")));
    }
  });
  sock.on("error", () => {});
});
srv.listen(0, "127.0.0.1", () => {
  const port = srv.address().port;
  fs.writeFileSync(path.join(HOME3, "server-runtime.json"), JSON.stringify({ host: "127.0.0.1", port, pid: process.pid }));
  console.log(`MOCK_READY port=${port} pid=${process.pid} run=${RUN_ID}`);
});
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { try { fs.rmSync(path.join(HOME3, "server-runtime.json")); } catch {} process.exit(0); });
