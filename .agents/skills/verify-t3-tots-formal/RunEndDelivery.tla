--------------------------- MODULE RunEndDelivery ---------------------------
EXTENDS Naturals
CONSTANT AckClearsPayload
VARIABLES initial, saved, retry, snapshot, acknowledgments
vars == <<initial, saved, retry, snapshot, acknowledgments>>

\* reportEnd has saved S.finished[runId].e and is awaiting the first POST.
Init ==
    /\ initial = "posting"
    /\ saved = TRUE
    /\ retry = "empty"
    /\ snapshot = "ready"
    /\ acknowledgments = 0

\* The synchronous success branch after await post(e) counts a 200 and
\* calls markDelivered. The measured flag records whether it clears f.e.
Accept ==
    /\ acknowledgments' = acknowledgments + 1
    /\ saved' = IF AckClearsPayload THEN FALSE ELSE saved

InitialPostAccepted ==
    /\ initial = "posting"
    /\ Accept
    /\ initial' = "done"
    /\ UNCHANGED <<retry, snapshot>>

\* A plain HTTP 400 ends the immediate attempts. With room, retryLater
\* pushes the item onto the queue. The saved payload is still present.
InitialPostRejected ==
    /\ initial = "posting"
    /\ initial' = "done"
    /\ retry' = "queued"
    /\ UNCHANGED <<saved, snapshot, acknowledgments>>

\* connect waits for its old busy chain. On the first full snapshot after
\* reconnect, onItem checks f.e and calls deliver(f.e), which skips when
\* the event is already queued for retry or in flight.
ReconnectSnapshot ==
    /\ initial = "done" /\ snapshot = "ready"
    /\ snapshot' = IF saved /\ retry \notin {"queued", "posting"} THEN "posting" ELSE "done"
    /\ UNCHANGED <<initial, saved, retry, acknowledgments>>

SnapshotPostAccepted ==
    /\ snapshot = "posting"
    /\ Accept
    /\ snapshot' = "done"
    /\ UNCHANGED <<initial, retry>>

\* The interval detaches the queue and starts the POST for its single item.
RetryTimerFires ==
    /\ retry = "queued"
    /\ retry' = "posting"
    /\ UNCHANGED <<initial, saved, snapshot, acknowledgments>>

RetryPostAccepted ==
    /\ retry = "posting"
    /\ Accept
    /\ retry' = "done"
    /\ UNCHANGED <<initial, snapshot>>

Done ==
    /\ initial = "done" /\ snapshot = "done" /\ retry \in {"empty", "done"}
    /\ UNCHANGED vars

Next == InitialPostAccepted \/ InitialPostRejected \/ ReconnectSnapshot
        \/ SnapshotPostAccepted \/ RetryTimerFires \/ RetryPostAccepted \/ Done
Spec == Init /\ [][Next]_vars
AtMostOneAcknowledgedPost == acknowledgments <= 1
=============================================================================
