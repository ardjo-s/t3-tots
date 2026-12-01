---
name: verify-t3-tots
description: Drive the T3 Tots command-line tools (t3q.py, t3ctl, t3listen) the way a user types them, against a disposable fixture T3 database and a mock T3 server, and keep the evidence. Use to prove a change under tools/ or to a t3-* skill's commands works, to reproduce a T3 Tots bug, or for "verify t3-tots". Never touches the live ~/.t3 data, T3's own server, or an installed ~/t3-tots token.
---

# Verify t3-tots

T3 Tots has no UI of its own. Its user surface is three CLIs in `tools/`: `t3q.py` (read-only queries on T3's SQLite DB), `t3ctl` (client for T3's local HTTP/websocket API, plus the `skills` installer) and `t3listen` (follows T3's event stream and posts to a webhook). Not mapped here: `export.js`, `survey.js`, `cleanup/scan.py`, the report scripts and `t3ui` (macOS only).

Why the harness matters: a computer with T3 Code has live data in `~/.t3/userdata` (this box also runs T3 as `t3code.service`). Every tool falls back to that folder when `T3_HOME` is unset, and `t3ctl`/`t3listen` send the `token` file that sits next to them. Run the tools only through `vt`, never bare and never from an installed `~/t3-tots` folder. If output shows project names other than `Verify Demo`, stop: you are reading live data.

All commands run from the repo root. `$V` below is `.agents/skills/verify-t3-tots/scripts/vt`.

## Launch

1. Prepare a run (no build step: the tools are plain Node 22+ and Python 3.8+):
   ```sh
   export VT_RUN_ID=vt-$(date +%Y%m%d-%H%M%S)
   V=.agents/skills/verify-t3-tots/scripts/vt
   $V prep
   eval "$($V paths)"   # sets VT_RUN (scratch) and VT_EVID (evidence)
   ```
   Ready when it prints `prepared /tmp/verify-t3-tots-runs/<id> from <repo> @ <sha> (VERSION vX.Y.Z); evidence -> /tmp/verify-t3-tots-proof/<id>`. `prep` copies `t3q.py`, `t3ctl`, `t3listen` and `thread-match.js` into `$VT_RUN/tools`, writes the fixture token `verify-fixture` next to them, and builds `$VT_RUN/t3home/statev2.sqlite` plus `seed.json` (10 threads in project `Verify Demo`, listed in [features/README.md](features/README.md)).
2. Only for `t3ctl` API commands and `t3listen`: `$V mock-start`. Ready when it prints `MOCK_READY port=<port> pid=<pid> run=<id>`. It writes `$VT_RUN/t3home/server-runtime.json`, so the tools find it the way they find T3. `t3q.py` and `t3ctl skills` need no mock.

Reset after a mutating journey: `$V mock-stop && $V mock-start` (mock state lives in memory and reloads from `seed.json`). The SQLite fixture never changes, because `t3q.py` opens it read-only. Teardown is `$V cleanup`.

Isolation: each `VT_RUN_ID` gets its own folders and a random loopback port, so runs can go side by side. Set `VT_REPO=<checkout>` to verify another worktree's `tools/`.

## Doctor

`$V doctor` is read-only and answers "is this run worth driving?". It checks Node 22+ and Python 3.8+, that the run was prepared, that the tool copies are byte-identical to `$VT_REPO/tools` (and prints the commit and `VERSION`), that the token is the fixture token, that `T3_HOME` is outside the live `~/.t3`, and that `t3q.py` really opens the fixture (`1 T3 project(s)`). With a mock running it also checks that the pid's command line is this run's `mock-t3.js`, that the port answers with header `x-verify-t3-tots-run: <id>`, and that a call without the token gets 401. It ends with `DOCTOR OK` (exit 0) or `DOCTOR FAIL` (exit 1).

Run it first, after `mock-start`, and whenever output looks off: `T3_NOT_RUNNING`, `T3_NOT_REACHABLE`, `TOKEN_REJECTED`, unknown titles. A `FAIL` on tools means the checkout changed since `prep`: start a new run.

## Drive

`$V run <label> <command...>` runs the command in `$VT_RUN/tools` with `T3_HOME=$VT_RUN/t3home` and `HOME=$VT_RUN/home`, with `T3CODE_HOME` unset and stdin from `/dev/null`. It prints the evidence file and exits with the command's exit code. Tool settings go through `env`. Path arguments use `$VT_RUN`, which your shell expands.

```sh
$V run waiting python3 t3q.py waiting
$V run match env T3_Q="pick a database" python3 t3q.py thread
$V run read node t3ctl read --thread "Pick a database"
$V run listen node t3listen --dry-run --once --timeout 5
$V run skills-dry node t3ctl skills install --from "$PWD" --to "$VT_RUN/skills-to" --dry-run
```

Assert on stable handles: the status words the tools print (`NEEDS_USER_APPROVAL`, `AMBIGUOUS`, `NOT_FOUND`, `NO_GOOD_MATCH`, `HASH_MISMATCH`, `BAD_SETTING`, `REDIRECTED`, `DRY-RUN payload`), the fixture ids (`t-verify-*`, `req-verify-*`) and exit codes, never on timestamps. The recipes are in [features/README.md](features/README.md).

Never drive `t3listen install|uninstall|setup|test`: they write login services or post to a real webhook. The mock answers any command it doesn't model (`new`, `send`, `queue`, `tasks` and others) with `mock: unsupported command`, so those report failures here. That is a gap, not a bug.

## Evidence

Evidence goes to `$VT_EVID` (`/tmp/verify-t3-tots-proof/<id>`, override with `VT_EVIDENCE`). It sits outside the repo and the run folder, and cleanup keeps it.

- `NN-<label>.txt`, one per `vt run`: the shell-quoted command, the pinned env, the exit code, stdout and stderr.
- `mock-requests.jsonl`: every HTTP call and websocket RPC the tools made, with auth recorded as `fixture`, `other` or `none` (the token value is never logged). Doctor's own probes appear here too.
- `SHA256SUMS`, written by cleanup.

Proof standards:
- Drive the CLI entry points as a user types them. Don't `require()` internals or edit `seed.json` mid-run.
- Capture the action and the state that results. After a mutation, add a second user-facing read (`t3ctl pending` or `status`, a `t3listen` dry run) plus its wire record, for example `grep -c runtime-request.respond "$VT_EVID/mock-requests.jsonl"`.
- Check side effects on disk: `answered-here.json` next to `t3ctl`, `tools/out/skills-backup/`, files under `--to`. For dry runs, check that nothing was written: `ls -a "$VT_RUN/tools"` shows no `listen-state.json`, `listen.pid` or `listen.log` after `t3listen --dry-run`, and the `--to` folder doesn't exist after `skills install --dry-run`.
- The mock stands in for T3 Code's local server, which the README calls internal and unstable. A pass proves the tools against the API shape this repo's tests assume, not against today's T3 build. Not verified here: live `thread.updated` events after the first snapshot, real `dispatchCommand` behavior, real token expiry, and T3 database schema drift (the fixture uses the minimal tables from `tests/t3q_test.py`). Those need a disposable real T3 with its own `T3CODE_HOME`, never the user's instance.
- Your report names `$VT_EVID` and quotes the lines it relied on.

## Cleanup

Run `$V cleanup` after every run, including failed ones. It stops the mock only when `ps` shows the pid is this run's `mock-t3.js` (never by name), removes `$VT_RUN` only when its `.vt-run` marker matches, keeps `$VT_EVID` and writes `SHA256SUMS`. It ends with `evidence kept: <path> (<n> files, checksums in SHA256SUMS)`. To confirm, run `ls "$VT_EVID"` (files still there), `(cd "$VT_EVID" && sha256sum -c SHA256SUMS)` (all `OK`; macOS: `shasum -a 256 -c`) and `ps -eo pid,args | grep -F "mock-t3.js $VT_RUN"` (no output). Deleting old evidence is the user's call.

## Helpers

| File | Invocation | What it does |
|---|---|---|
| `scripts/vt` | `vt prep \| mock-start \| mock-stop \| doctor \| run <label> <cmd...> \| paths \| cleanup` (needs `VT_RUN_ID`) | The harness above. `vt help` prints usage. |
| `scripts/fixture.py` | `python3 fixture.py <t3home> <workspace>` (`vt prep` runs it) | Builds `statev2.sqlite` and `seed.json` from one thread list. Refuses paths inside `~/.t3`. |
| `scripts/mock-t3.js` | `node mock-t3.js <run-dir> <evidence-dir>` (`vt mock-start` runs it) | Mock T3 server: `/api/orchestration/shell`, `/api/orchestration/threads/<id>`, `/ws` RPCs `dispatchCommand` (settle, unsettle, rename, `runtime-request.respond`, `message.dispatch`), `subscribeShell` (one snapshot) and `getArchivedShellSnapshot`. |

Unit tests and release integrity are a separate check: `scripts/check.sh`. Without `~/.config/t3-tots/private-words.txt` its public safety step fails unless `T3TOTS_NO_PRIVATE_WORDS=1` is set.

## Gotchas

- Some agent harnesses reset the environment between tool calls. If `vt` says `NO_RUN_ID`, put `export VT_RUN_ID=<id>` and `eval "$($V paths)"` at the start of the same call.
- `vt run` numbers its evidence files. Reusing a label is fine, because the number keeps the files apart.
- `t3listen --once` exits 0 after the first delivered event and 2 when nothing arrives before `--timeout`.
- Keep the map honest as the tools change: `/maintain-verification-skill`.
