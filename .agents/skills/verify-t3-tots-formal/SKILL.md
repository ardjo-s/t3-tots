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

Use Python 3, Node 22+, Java (verified with OpenJDK 25), and `gh`. The [runner](check.py) downloads TLA+ Tools v1.7.4 into a temporary directory and checks its SHA-256. For offline use, set `TLA2TOOLS` to an existing copy of that release's `tla2tools.jar`. The [JavaScript replay](replay.cjs) uses the checkout's listener with an in-memory state file, synthetic HTTP replies and a manual timer.

Read **every** TLC result with pstack `/statechart`, using the [model](RunEndDelivery.tla) and [config](RunEndDelivery.cfg). On a violation, follow its shortest path. On a pass, inspect its state chart for a missing delivery path. The runner probes the actual listener for `AckClearsPayload` and uses that value in its temporary config. If it differs from the checked-in config, give `/statechart` a scratch copy of the config with the printed value.

## Coverage at sync commit `907d37a`

| Model step | Corresponding code in [tools/t3listen](../../../tools/t3listen) |
|---|---|
| Initial state | `reportEnd` saves `S.finished[runId].e` and calls `deliver`. The model starts with its first POST outstanding. |
| Initial POST | `deliver` handles success or a plain HTTP 400. On this rejection `retryLater` calls `keepForRetry` with room in the queue. |
| Reconnect snapshot | `connect` waits for the old socket's work to drain. In `onItem`, the first full snapshot calls `deliver(f.e)` if the payload is still present and less than a day old. `deliver` returns early when the event is already queued for retry, parked in state, or tracked in `inFlight`. |
| Timer retry | The 60-second retry callback detaches the queue, marks each item in `inFlight` and calls `post(item.e)`. Both POST paths yield while waiting for the webhook. |
| Acknowledgment | The synchronous success branch in each caller increments `delivered` and calls `markDelivered`. The model counts acknowledgments for this one run. |

TLC explores the order of those callbacks in one listener process, for one completed main-thread run, one reconnect and one timer batch with room for its single item. The initial POST returns 200 or an explicit 400. Recovery POSTs return 200. This covers both serial orders and overlapping requests. Multiple runs, process crashes, ambiguous network outcomes, retry exhaustion, queue overflow, request-open/resolved events, and receiver-side deduplication are outside the bound.

## Interpret the result

At the fixed commit, TLC exits **0** on `AtMostOneAcknowledgedPost`. `ReconnectSnapshot` only moves to `"posting"` when the payload is still saved and the retry is neither queued nor posting, which is what the `isTracked` guard in `deliver` checks: the retry `queue`, `inFlight` POSTs and parked state.

The replay prints `400, 200` for every recovery schedule — `snapshotFirst`, `retryFirst`, `overlapping` and `overlapDuringRetry` — and a single `200` when the first attempt succeeds. `overlapDuringRetry` holds the timer's POST in flight after the queue is drained, then runs the reconnect snapshot: the snapshot's `deliver(f.e)` returns early on the `inFlight` guard, so exactly one recovery POST reaches the webhook. A run with different output needs investigation. Match the trace to the two `await post` sites, the snapshot's `f.e` check and the `isTracked` guard, then reproduce its order in the replay. A path impossible in JavaScript is a model error. A reproducible duplicate is a product finding. Keep the invariant intact.

## Maintain the check

Inspect `git diff 907d37a -- tools/t3listen` including uncommitted changes. Compare the functions above, their callers and each point where they yield with the model. Update the transitions, replay and checked-in config for intentional behavior changes. Move the sync commit forward only after verifying that all three describe the source at the new commit. Use `/maintain-formal-verification-skill` after a change that missed this check.

To retest sensitivity, copy this skill, `tools/t3listen` and `tools/thread-match.js` into a temporary directory preserving their repository layout. In the copy of `markDelivered`, remove only `delete f.e;` from the run-end branch. Run the same command there. The replay now prints `initialSuccess: HTTP 200, 200`, the probe prints `AckClearsPayload = FALSE`, and TLC finds a three-step violation starting with a successful first POST. Discard the temporary copy and rerun the original command.
