---
name: background-jobs
description: Load when adding or changing a queue producer or consumer, event handler, cron or scheduled job, worker, or a goroutine, task, or promise that outlives the request. Skip for work awaited in line.
---

# Background jobs

Every job runs late, twice, or half way at some point.

## Answer before writing

1. What happens if the same message is processed twice, including twice at once?
2. Does order matter, and what actually guarantees it here?
3. If the process dies between any two steps, what is left, and who finishes it?
4. Where does a message go after it keeps failing, and who notices?
5. Who owns this task: who waits for it, cancels it, and receives its error?

## Check

- Assume at-least-once delivery. Make the effect idempotent in the same transaction as the record that it happened.
- "Exactly once" from a broker does not cover your database writes or remote calls.
- Enqueue after commit can lose the job; enqueue before commit can run it before the data exists. Use an outbox, or a queue inside the same database and transaction.
- Acknowledge only after the work is durable.
- A visibility timeout or lease shorter than the job causes a second worker to run it. Extend it or split the job.
- Retries and multiple consumers break ordering. Compare a version or sequence number and ignore stale updates.
- Separate errors that retry from errors that never will. A bad payload goes to a dead-letter place on the first try, with enough context to replay it.
- In a batch, one failed item must not fail or repeat the successful ones.
- Payloads carry IDs rather than snapshots when the latest state is wanted; handle the record being gone.
- Messages queued by the previous version must still decode after deploy.
- Scheduled jobs: decide on overlap with the previous run, several instances firing, a missed window, and daylight saving time.
- Shutdown: stop taking work, finish or release what is in flight within the platform's grace period, then exit.
- A request's context is cancelled when the response is sent. Work that must survive needs its own context and a durable record; work that may be lost still needs a timeout, a panic or rejection handler, and logged errors.
- Bound concurrency and queue growth. Unbounded fan-out overloads the database or the provider.
- On serverless, code after the response may never run.

## Stop and ask

- No queue or scheduler exists and one would have to be introduced.
- Losing or duplicating this work costs money or reaches a user, and the current tools cannot prevent it.
- Replaying, purging, or backfilling messages in a live environment: prepare it, a person runs it.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `golangci-lint`, `biome`, `eslint` or `swiftlint` after an edit, for each one that it enables. Unhandled errors and promises are caught only if those rules are on.
