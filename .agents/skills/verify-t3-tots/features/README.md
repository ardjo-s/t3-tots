# T3 Tots verification map

This directory is the maintained source for verifying what a user of T3 Tots can do from the terminal. Read this index first, then follow the matching feature file as the recipe. Launch, doctor, evidence and cleanup are in [../SKILL.md](../SKILL.md).

## Baseline preconditions

- Commands run from the repo root with `V=.agents/skills/verify-t3-tots/scripts/vt`, a fresh `VT_RUN_ID`, `$V prep` done and `eval "$($V paths)"` run.
- `$V doctor` prints `DOCTOR OK`. Journeys that use `t3ctl` API commands or `t3listen` also need `$V mock-start` before doctor.
- Never drive a T3 instance this run didn't start. Every tool runs through `$V run`.

Seed (project `Verify Demo`, all activity within the last 4 hours):

| id | title | state | notes |
|---|---|---|---|
| `t-verify-held` | Held queue | queued, queue held | waiting: "queue held" |
| `t-verify-running` | Behind a run | running | not waiting |
| `t-verify-approval` | Approve the cleanup | idle, pending approval | `req-verify-approval-01`, command `rm -rf build` |
| `t-verify-question` | Pick a database | idle, pending question | `req-verify-question-01`, `[db]` Postgres / SQLite |
| `t-verify-asks` | Asks a question | idle | last reply "Should I merge it?" |
| `t-verify-settled` | Settled question | idle, settled | asks a question but is settled |
| `t-verify-done` | Finished work | idle | "Done." |
| `t-verify-snig-a`, `t-verify-snig-b` | Snig review round, Snig review pass | idle | near-identical titles |
| `t-verify-spawned` | Spawned helper task | idle | agent-spawned (`creationSource: mcp`) |

## Driving conventions

- Start every recipe from a fresh run, or reset the mock with `$V mock-stop && $V mock-start` after a journey that answers, settles or sends.
- Use one `$V run <label> ...` per user action, and take labels from the bullet names.
- Treat commands as literal. Keep quoted titles, flags and env settings unchanged.
- Assert status words, fixture ids, counts and exit codes. Timestamps change with every run.

## Proof and skip reporting

- CLI proof is the `NN-<label>.txt` file: command, pinned env, exit code, stdout, stderr.
- Mutation proof also needs a second user-facing read after the change, plus its line in `mock-requests.jsonl`.
- Dry-run proof shows what was not written (`ls -a`, or a missing `--to` folder).
- Name the feature file and the sub-feature ids with every proof.
- Report an unreachable path with the command you tried and the precondition it lacked. Don't report a skipped entry point as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 and one paragraph on the user-visible behavior. Four H2s follow, in this order:

1. `Sub-features`: short ids, one line each.
2. `How to get to it (user POV)`: every user entry point.
3. `Driving it with vt`: opens with `Preconditions:`, then labeled bullets that pair a user action with an exact command and the result you can see.
4. `Gotchas`: traps that waste or invalidate a run.

## Features

- [What needs me](./inbox.md): `t3q.py waiting` and `overview`, covering held queues, pending requests, questions, settled and agent-spawned threads, and bad settings.
- [Find a thread](./thread-lookup.md): fuzzy lookup in `t3q.py thread` and exact lookup in `t3ctl read`, with match, id, ambiguous and not-found outcomes.
- [Answer questions and approvals](./answers.md): `t3ctl pending` and `answer` with the approval gate, decline with redirect and option picks, plus the `t3listen` dry run that would page the phone.
- [Install skills](./skills-install.md): `t3ctl skills list` and `install`, covering dry run, install, up to date, local edits, `--force` with backup, and hash mismatch.

Not mapped yet: `t3q.py health|projects|usage`, the other `t3ctl` API commands (`new`, `send`, `queue`, `settle`, `archive`, `rename`, `status`, `watch`, `limits`, `tasks`, `prs`, `files`, `diff`; the mock models only settle, unsettle, rename, respond and message dispatch), `t3listen setup|test|status|preview-finish`, `export.js`, `survey.js`, `cleanup/scan.py` and `t3ui`.
