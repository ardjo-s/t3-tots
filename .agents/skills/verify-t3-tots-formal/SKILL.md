---
name: verify-t3-tots-formal
description: Model-check t3listen run-end webhook delivery when changing reconnect snapshots, retry timers, or acknowledgment bookkeeping. Replay the delivery order against the listener.
---

# Check run-end webhook delivery

The [phone-answers skill](../../../skills/t3-phone-answers/SKILL.md) promises one report per run. The webhook should acknowledge at most one `thread.finished` POST for a completed run. Two successful POSTs can trigger two notifications for the same finish.

## Run from the repository root

```sh
python3 .agents/skills/verify-t3-tots-formal/check.py
```

Use Python 3, Node 22+, Java (verified with OpenJDK 25), and `gh`. The [runner](check.py) downloads TLA+ Tools v1.7.4 into a temporary directory and checks its SHA-256. For offline use, set `TLA2TOOLS` to an existing copy of that release's `tla2tools.jar`. The [JavaScript replay](replay.cjs) uses the checkout's listener with an in-memory state file, synthetic HTTP replies and a manually driven retry round.

## Bound and source mapping

At fork commit `1d87d0e`, `reportEnd` records one completed run under `S.finished`. The replay sends its first POST through the main bot. A 200 clears the saved payload through `settleDelivery`. An explicit 400 leaves both a saved payload and a queued retry.

In the same process, `onItem` schedules `catchUp` after a full snapshot. The replay waits for that work. Once `resentSaved` is set, a reconnect does not rescan the saved payloads. The entry in `S.finished` also stops a second report for the run. The replay drives the main bot's real `retryRound` before the reconnect, after it, and with its POST still awaiting a reply during the reconnect.

A fresh VM represents a process restart between attempts. Its retry queue starts empty. Its first full snapshot scans the last persisted state and resends any recent saved payload. The model's `RestartSnapshot` represents this step. Same-process reconnects leave the modeled state unchanged. The runner probes whether the listener cleared the payload on success and sets `AckClearsPayload` accordingly before invoking TLC.

With one main bot, one recent completed run, room in the retry queue, one restart and explicit HTTP replies, expect one 200 for initial success and 400 followed by one 200 for each recovery. Additional bots, queue overflow, restart during an outstanding POST, ambiguous network outcomes, receiver-side effects and exhausted retries are outside this model.

## Maintain the check

After listener changes, compare `reportEnd`, `onItem`, `catchUp`, `Bot.retryRound` and `settleDelivery` against the model and replay. Inspect any TLC counterexample alongside the HTTP sequence.

To check sensitivity, copy this skill and the two files `tools/t3listen` and `tools/thread-match.js` into a temporary folder with the same layout. Remove only `delete f.e;` from the run-end branch of `settleDelivery` in that copy. The replay should acknowledge the same run again after restart. TLC should exit 12 with an `AtMostOneAcknowledgedPost` counterexample.
