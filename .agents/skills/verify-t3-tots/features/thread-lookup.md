# Find a thread

A user names a thread loosely ("the database one") and the tools find it or refuse to guess. `t3q.py thread` scores titles against `T3_Q` and prints the state, workdir, goal and last messages of the best match. `t3ctl read --thread` takes an exact id, an id prefix of 8+ characters, an exact title or a unique title fragment, and prints the last messages from T3's API. Both refuse to guess between close matches.

## Sub-features

- `lookup-fuzzy` picks a clear best match from words and prints `THREAD <title> [<project>] id <id>`.
- `lookup-id` matches an exact thread id with a score of 1.00.
- `lookup-ambiguous` prints `AMBIGUOUS` with the candidates and exits 1 when two titles score about equally.
- `lookup-none` prints `NO_GOOD_MATCH` with the closest titles and exits 1.
- `lookup-spawned` skips agent-spawned threads unless `T3_ALL=1` is set.
- `read-api` finds a thread by title or id in `t3ctl read` and prints its messages.
- `read-api-errors` prints `AMBIGUOUS` or `NOT_FOUND` from `t3ctl read` on stderr and exits 1.

## How to get to it (user POV)

- Run `T3_Q='<words or id>' python3 t3q.py thread` (`T3_LAST=<n>` sets how many messages print, `T3_ALL=1` includes agent-spawned threads).
- Run `node t3ctl read --thread <id|title> [--last N]` (needs T3 running and the token).
- Ask an agent "what is <thread> doing" or "recap <thread>" (t3-status and t3-waiting).

## Driving it with vt

Preconditions:

- A prepared run with `$V mock-start` done (only the `t3ctl read` bullets use the mock), and `$V doctor` printing `DOCTOR OK`.

- **Fuzzy match.** Run `$V run tq-match env T3_Q="pick a database" T3_LAST=2 python3 t3q.py thread`. Exit `0`. Stdout starts with `matches: Pick a database [Verify Demo] 0.90`, then shows `THREAD Pick a database [Verify Demo] id t-verify-question`, `pending requests 1`, `workdir <VT_RUN>/workspace`, `GOAL (first user message): Verify fixture task: Pick a database`, and the two last messages.
- **By id.** Run `$V run tq-id env T3_Q=t-verify-settled python3 t3q.py thread`. Exit `0`. Stdout shows `matches: Settled question [Verify Demo] 1.00` and `THREAD Settled question [Verify Demo] id t-verify-settled (settled)`.
- **Ambiguous.** Run `$V run tq-amb env T3_Q="snig review" python3 t3q.py thread`. Exit `1`. Stdout shows `AMBIGUOUS: 2 threads match "snig review" about equally.` and lists `id t-verify-snig-a` and `id t-verify-snig-b`, with no `THREAD ` line.
- **No match.** Run `$V run tq-none env T3_Q="zzz nonexistent thread" python3 t3q.py thread`. Exit `1`. Stdout shows `NO_GOOD_MATCH: no thread title matches "zzz nonexistent thread" well` and five `Closest:` rows.
- **Spawned hidden, then shown.** Run `$V run tq-spawn env T3_Q="spawned helper task" python3 t3q.py thread`: exit `1` with `NO_GOOD_MATCH`. Then run `$V run tq-spawn-all env T3_ALL=1 T3_Q="spawned helper task" python3 t3q.py thread`: exit `0` with `THREAD Spawned helper task [Verify Demo] id t-verify-spawned`.
- **API read by title.** Run `$V run ctl-read node t3ctl read --thread "Pick a database"`. Exit `0`. Stdout is `t-verify-question  Pick a database  status=idle`, `[user] Verify fixture task: Pick a database` and `[assistant] Which database should I use?`.
- **API read by id.** Run `$V run ctl-read-id node t3ctl read --thread t-verify-snig-a --last 1`. Exit `0`. Stdout is `t-verify-snig-a  Snig review round  status=idle` and `[assistant] Reviewed.`.
- **API ambiguous.** Run `$V run ctl-amb node t3ctl read --thread snig`. Exit `1`. Stderr shows `AMBIGUOUS: 2 threads match "snig". Pass the full id:` with both snig ids.
- **API not found.** Run `$V run ctl-none node t3ctl read --thread no-such-thread-xx`. Exit `1`. Stderr shows `NOT_FOUND: no thread matches "no-such-thread-xx". Find it with: T3_Q='<words>' python3 t3q.py thread`. `mock-requests.jsonl` has an `orchestration.getArchivedShellSnapshot` RPC, which shows the archive was checked before it gave up.

## Gotchas

- `t3q.py thread` runs `git -C <workdir>` read-only on the matched thread's project folder. The fixture folder is not a git repo, so the branch and head fields are empty and the remote is `none`.
- `t3ctl` prints status words on stderr. `t3q.py` prints them on stdout. Check the matching section of the evidence file.
- An id prefix shorter than 8 characters is not treated as an id. `t3ctl` says so in its `NOT_FOUND` message.
- `t3ctl read` without a mock fails with `T3_NOT_RUNNING` (no `server-runtime.json`), and with a stopped mock it fails with `T3_NOT_REACHABLE`. Run `$V doctor`.
