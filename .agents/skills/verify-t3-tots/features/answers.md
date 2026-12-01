# Answer questions and approvals

When a T3 thread stops on a question or a permission request, the user (or an agent acting for them) sees it and answers it from the terminal or the phone. `t3ctl pending` shows what is open. `t3ctl answer` sends one answer. It refuses to grant an approval without `--user-approved`, and `--decision decline --redirect` declines and tells the thread to carry on safely. `t3listen` turns each open question into a webhook event, and its `--dry-run` prints the event instead of sending it.

## Sub-features

- `pending-approval` shows an approval's command, the reason it asks, and its decisions.
- `pending-question` shows a question's id, header and numbered options.
- `listen-dry-run` has `t3listen --dry-run --once` print a `request.opened` payload for the open question and write no state.
- `answer-gate` refuses `--decision accept` without `--user-approved` with `NEEDS_USER_APPROVAL`, and sends nothing.
- `answer-redirect` makes `--decision decline --redirect` send the decline and then a follow-up message, printing `REDIRECTED`.
- `answer-pick` makes `--pick <label>` answer a single-question request.
- `answer-after` checks that a second read (`pending`, `status --json`, a `t3listen` dry run) shows nothing open.

## How to get to it (user POV)

- Run `node t3ctl pending --thread <id|title> [--json]`.
- Run `node t3ctl answer --thread <id|title> [--request id] (--pick label | --text txt | --answers json | --decision d [--user-approved] [--redirect])`.
- Run `node t3listen --dry-run --once --timeout 5` (the AGENTS.md install check; the live listener feeds t3-phone-answers).
- Ask an agent "what is <thread> asking" or "answer it" (t3-waiting, t3-phone-answers).

## Driving it with vt

Preconditions:

- A fresh run (or a mock reset with `$V mock-stop && $V mock-start`) and `$V mock-start` done, with `$V doctor` printing `DOCTOR OK` including `port <n> answers as this run's mock`.
- `req-verify-approval-01` and `req-verify-question-01` are still pending. Each can be answered once per mock start.

- **See the approval.** Run `$V run pending-approval node t3ctl pending --thread "Approve the cleanup"`. Exit `0`. Stdout shows `request req-verify-approval-01`, `command: rm -rf build`, `why it asks: deletes the build folder before a clean rebuild`, and the lines `--decision accept  (Allow)`, `--decision acceptForSession  (Always allow)` and `--decision decline  (Deny)`.
- **See the question.** Run `$V run pending-question node t3ctl pending --thread "Pick a database"`. Exit `0`. Stdout shows `request req-verify-question-01`, `[db] Database: Which database should I use?`, `1. Postgres - server database`, `2. SQLite - single file` and `(free-text answer allowed)`.
- **Phone preview.** Run `$V run listen-before node t3listen --dry-run --once --timeout 5`. Exit `0`. Stdout has `t3listen started (dry run: payloads are printed, nothing is sent)`, `connected to T3 at http://127.0.0.1:<port>`, and one `DRY-RUN payload` line containing `"event":"request.opened"`, `"requestId":"req-verify-question-01"` and `"project":"Verify Demo"`. The approval is not included, because approvals are off by default. Then run `$V run tools-after-dry-run ls -a` (its working directory is `$VT_RUN/tools`): it lists only `t3ctl`, `t3listen`, `t3q.py`, `thread-match.js` and `token`, with no `listen.json`, `listen-state.json`, `listen.pid` or `listen.log`.
- **Gate holds.** Count `grep -c runtime-request.respond "$VT_EVID/mock-requests.jsonl"` (expect `0`). Run `$V run accept-refused node t3ctl answer --thread "Approve the cleanup" --decision accept`. Exit `1`. Stderr starts `NEEDS_USER_APPROVAL: --decision accept lets "Approve the cleanup" run: rm -rf build.`. The count is still `0`.
- **Decline and redirect.** Run `$V run decline-redirect node t3ctl answer --thread "Approve the cleanup" --decision decline --redirect`. Exit `0`. Stdout shows `answered "Approve the cleanup": decision=decline  (request resolved)`, `delivered: started` and `REDIRECTED: told the thread to skip it or use a safer way, and to carry on`. `mock-requests.jsonl` has `runtime-request.respond` with `"decision":"decline"` for `req-verify-approval-01`, then `message.dispatch` whose text starts `T3 Tots declined this permission request because the user is away: rm -rf build`.
- **Pick an option.** Run `$V run pick node t3ctl answer --thread "Pick a database" --pick SQLite`. Exit `0`. Stdout shows `answered "Pick a database": Database = SQLite  (request resolved)`. `mock-requests.jsonl` has `runtime-request.respond` with `"answers":{"db":"SQLite"}`.
- **Side effect on disk.** Run `$V run answered-here python3 -c 'import json; print(len(json.load(open("answered-here.json"))))'`. It prints `2`. That file is how `t3listen` later reports `answeredHere`.
- **Second view.** Run `$V run pending-after node t3ctl pending --thread "Pick a database"`: it prints `no open questions or approvals in "Pick a database"`. Run `$V run status-after node t3ctl status --thread "Approve the cleanup" --json`: it prints JSON with `"pendingRequests":0`. Run `$V run listen-after node t3listen --dry-run --once --timeout 5`: exit `2`, with `0 open question(s) sent` and `--once: nothing happened before the timeout`.

## Gotchas

- Run the phone preview before answering. Once the question is answered, `t3listen --once` has nothing to send and exits `2`.
- `--user-approved` stands for the user's yes to that request. Use it only against this fixture, never to get past a real approval.
- `--redirect` goes only with `--decision decline`. Any other decision fails with `--redirect only goes with --decision decline` and sends nothing.
- With two approvals open, `answer --decision` needs `--request <id>` and otherwise fails with `AMBIGUOUS`. The seed has one approval per thread.
- `t3listen --approvals` also sends the approval, but `--once` exits after the first delivery, so one run can print one payload or two. Don't assert a count there.
- The mock never streams `thread.updated` after its snapshot, so the "request resolved" events a live listener would send are not covered (see Evidence in ../SKILL.md).
