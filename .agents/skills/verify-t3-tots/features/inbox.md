# What needs me

`t3q.py waiting` lists the T3 threads that are blocked on the user: pending questions or approvals, held queues, and last replies that ask something. `t3q.py overview` lists recent threads with a one-word state. Both read T3's database read-only and need no token. The t3-waiting, t3-status and t3-digest skills build on them.

## Sub-features

- `inbox-waiting` lists every thread that waits on the user, with the reason, and a count line.
- `inbox-held` shows a held queue as waiting with a resume hint, not as running.
- `inbox-settled` leaves a settled thread out of waiting, even when its last reply asks a question.
- `inbox-spawned` hides agent-spawned threads unless `T3_ALL=1` is set.
- `inbox-overview` labels each thread `needs you`, `running`, `settled` or its run status.
- `inbox-bad-setting` stops with `BAD_SETTING` and exit 1 for a bad `T3_DAYS`.

## How to get to it (user POV)

- Run `python3 t3q.py waiting` in the tools folder (Windows: `py -3 t3q.py waiting`).
- Run `python3 t3q.py overview`, optionally with `T3_DAYS=<n>` or `T3_ALL=1`.
- Ask an agent "what's waiting" or "status" (the t3-waiting and t3-status skills run the commands above).

## Driving it with vt

Preconditions:

- A prepared run, with `$V doctor` printing `DOCTOR OK`. No mock is needed.

- **Waiting list.** Run `$V run waiting python3 t3q.py waiting`. Exit `0`. Stdout has `## [Verify Demo] Held queue`, `## [Verify Demo] Approve the cleanup`, `## [Verify Demo] Pick a database` and `## [Verify Demo] Asks a question`, and ends with `4 thread(s) waiting on you (last 14 days)`.
- **Reasons.** In the same output, `Held queue` shows `queue held: a message waits to start (resume: t3ctl queue --thread 't-verify-held' --resume, or cancel it)`, `Approve the cleanup` shows `pending command since`, `Pick a database` shows `pending user_input since`, and `Asks a question` shows `last reply asks you a question or hands a decision back`.
- **Left out.** The same output has no `Settled question`, `Behind a run`, `Finished work` or `Spawned helper task`.
- **Overview.** Run `$V run overview python3 t3q.py overview`. Exit `0`. The first line reads `T3 threads active in last 7 days: 9 shown, 1 agent-spawned hidden (T3_ALL=1 shows them)`. The rows include `Held queue | needs you`, `Behind a run | running`, `Settled question | settled` and `Finished work | completed`. The last line reads `agent-spawned by project: Verify Demo 1`.
- **Show spawned.** Run `$V run overview-all env T3_ALL=1 python3 t3q.py overview`. The first line reads `10 shown, 0 agent-spawned hidden` and a `Spawned helper task | completed` row appears.
- **Bad setting.** Run `$V run bad-days env T3_DAYS=abc python3 t3q.py waiting`. Exit `1`. Stdout is `BAD_SETTING: T3_DAYS must be a whole number of 1 or more (got 'abc')` with no traceback.

## Gotchas

- Without `T3_HOME`, `t3q.py` reads the live `~/.t3` database. Only `$V run` pins it.
- `waiting` looks back 14 days and `overview` 7 days. The seed is a few hours old, so a run started days after `prep` is still fine. A seed older than the window is not, so re-`prep` rather than raise `T3_DAYS`.
- `Pick a database` has both a pending request and a last reply ending in `?`. The pending request is the reason that shows.
- Times print in the local zone of the box (`Dec 01 00:53 UTC`). Don't assert them.
