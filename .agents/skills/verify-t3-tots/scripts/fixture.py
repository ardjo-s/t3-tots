#!/usr/bin/env python3
"""Seed for verify-t3-tots. Writes <t3home>/statev2.sqlite (read by t3q.py) and <t3home>/seed.json (served by mock-t3.js)
from one thread list, so the database and the mock server tell the same story.
Usage: python3 fixture.py <t3home> <workspace>   (vt prep runs it). Refuses to write inside the live ~/.t3 folder.
Schema: the minimal tables tests/t3q_test.py builds, which are the only ones t3q.py reads."""
import json, os, sqlite3, sys, datetime as dt

if len(sys.argv) != 3: sys.exit("usage: fixture.py <t3home> <workspace>")
home3, ws = (os.path.realpath(a) for a in sys.argv[1:3])
live = os.path.realpath(os.path.expanduser("~/.t3"))
if home3 == live or home3.startswith(live + os.sep): sys.exit(f"REFUSED: {home3} is inside the live T3 folder {live}")
if os.path.exists(os.path.join(home3, "statev2.sqlite")): sys.exit(f"REFUSED: {home3}/statev2.sqlite already exists")

NOW = dt.datetime.now(dt.timezone.utc)
iso = lambda h: (NOW - dt.timedelta(hours=h)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
PROJECT = {"id": "p-verify", "title": "Verify Demo", "workspaceRoot": ws}
APPROVAL = {"id": "req-verify-approval-01", "kind": "command", "item": {"type": "approval_request", "requestKind": "command", "prompt": "rm -rf build",
    "reason": "deletes the build folder before a clean rebuild",
    "options": [{"decision": "accept", "label": "Allow"}, {"decision": "acceptForSession", "label": "Always allow"}, {"decision": "decline", "label": "Deny"}]}}
QUESTION = {"id": "req-verify-question-01", "kind": "user_input", "item": {"type": "user_input_request", "responseMode": "live", "questions": [
    {"id": "db", "header": "Database", "question": "Which database should I use?", "multiSelect": False,
     "options": [{"label": "Postgres", "description": "server database"}, {"label": "SQLite", "description": "single file"}]}]}}
# id, title, last run status, last assistant reply, hours since last activity, extras
THREADS = [
    ("t-verify-held", "Held queue", "queued", "Queued the follow-up.", 1, {"held": True}),
    ("t-verify-running", "Behind a run", "running", "Working on it.", 1, {}),
    ("t-verify-approval", "Approve the cleanup", "completed", "I need to delete the build folder.", 1, {"request": APPROVAL}),
    ("t-verify-question", "Pick a database", "completed", "Which database should I use?", 1, {"request": QUESTION}),
    ("t-verify-asks", "Asks a question", "completed", "Should I merge it?", 2, {}),
    ("t-verify-settled", "Settled question", "completed", "Want me to open the PR?", 2, {"settled": True}),
    ("t-verify-done", "Finished work", "completed", "Done.", 3, {}),
    ("t-verify-snig-a", "Snig review round", "completed", "Reviewed.", 2, {}),
    ("t-verify-snig-b", "Snig review pass", "completed", "Reviewed.", 2, {}),
    ("t-verify-spawned", "Spawned helper task", "completed", "Helper done.", 1, {"source": "mcp"}),
]

os.makedirs(home3, exist_ok=True); os.makedirs(ws, exist_ok=True)
db = sqlite3.connect(os.path.join(home3, "statev2.sqlite"))
db.executescript("""
create table projection_projects (project_id text, title text, workspace_root text, deleted_at text);
create table orchestration_v2_projection_threads (thread_id text, project_id text, title text, created_at text, updated_at text, archived_at text, deleted_at text, payload_json text);
create table orchestration_v2_projection_runs (run_id text, thread_id text, ordinal int, status text, requested_at text, completed_at text, payload_json text);
create table orchestration_v2_projection_runtime_requests (thread_id text, kind text, status text, created_at text, payload_json text);
create table orchestration_v2_projection_messages (thread_id text, role text, created_at text, payload_json text);""")
db.execute("insert into projection_projects values (?,?,?,null)", (PROJECT["id"], PROJECT["title"], ws))
seed = {"fixture": "verify-t3-tots", "projects": [PROJECT], "threads": [], "projections": {}}
for tid, title, run, reply, age, x in THREADS:
    src, held, req = x.get("source", "web"), x.get("held", False), x.get("request")
    goal = f"Verify fixture task: {title}"
    payload = {"creationSource": src, **({"settledAt": iso(0)} if x.get("settled") else {})}
    db.execute("insert into orchestration_v2_projection_threads values (?,?,?,?,?,null,null,?)", (tid, PROJECT["id"], title, iso(age + 4), iso(age), json.dumps(payload)))
    db.execute("insert into orchestration_v2_projection_runs values (?,?,1,?,?,?,?)", ("r-" + tid, tid, run, iso(age + 2), iso(age) if run == "completed" else None, json.dumps({"queueHeld": held})))
    db.execute("insert into orchestration_v2_projection_messages values (?,?,?,?)", (tid, "user", iso(age + 3), json.dumps({"text": goal})))
    db.execute("insert into orchestration_v2_projection_messages values (?,?,?,?)", (tid, "assistant", iso(age), json.dumps({"text": reply})))
    if req: db.execute("insert into orchestration_v2_projection_runtime_requests values (?,?,'pending',?,?)", (tid, req["kind"], iso(2), json.dumps({"id": req["id"]})))
    t = {"id": tid, "title": title, "projectId": PROJECT["id"], "status": {"completed": "idle"}.get(run, run), "createdAt": iso(age + 4), "updatedAt": iso(age),
         "creationSource": src, **payload, **({"activeRunId": "r-" + tid} if run == "running" else {}), **({"pendingRuntimeRequest": {"id": req["id"]}} if req else {})}
    seed["threads"].append(t)
    seed["projections"][tid] = {
        "runs": [{"id": "r-" + tid, "ordinal": 1, "status": run, "queueHeld": held, "startedAt": iso(age + 2), **({"completedAt": iso(age)} if run == "completed" else {})}],
        "runtimeRequests": [{"id": req["id"], "kind": req["kind"], "status": "pending", "createdAt": iso(2)}] if req else [],
        "turnItems": [{"type": "user_message", "role": "user", "text": goal, "createdAt": iso(age + 3)},
                      {"type": "assistant_message", "runId": "r-" + tid, "text": reply, "createdAt": iso(age)}] + ([{**req["item"], "requestId": req["id"]}] if req else []),
        "checkpoints": []}
db.commit(); db.close()
with open(os.path.join(home3, "seed.json"), "w", encoding="utf-8") as f: json.dump(seed, f, indent=1)
print(f"fixture: {len(THREADS)} threads in project \"{PROJECT['title']}\" -> {home3}")
