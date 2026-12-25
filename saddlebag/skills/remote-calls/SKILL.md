---
name: remote-calls
description: Load when adding or changing a call over the network (HTTP, RPC, third-party SDK, model API), a retry, a timeout, or a webhook sender or receiver. Skip for in-process calls.
---

# Remote calls

A call can succeed, fail, or end with no answer. Design for the third.

## Answer before writing

1. What is the deadline for this call, and what deadline does the caller already have?
2. If the answer is lost after the other side did the work, what does the next attempt cause?
3. Which single layer retries? Check the SDK, HTTP client, proxy, queue, and caller for retries already on.
4. What does the user or caller get when the dependency is down or slow?
5. For a webhook: what happens on the same delivery twice, or two deliveries out of order?

## Check

- Many clients have no timeout by default, and SDK defaults are often minutes. Set one explicitly and pass the caller's context or abort signal through.
- A timeout does not undo the request. Treat it as "unknown", not "failed": query the result or repeat with the same idempotency key.
- The idempotency key belongs to the business operation and is stored before the first attempt. A key generated inside the retry loop does nothing.
- On the receiving side, a key check followed by a write races. Use a unique constraint or an atomic insert, and return the stored result to repeats.
- Retry only what can succeed later: connection errors, timeouts, 429, and 502, 503, 504. Not validation or auth errors. Honor `Retry-After`.
- Bound attempts and total time, use exponential backoff with jitter. Retries in three layers of three attempts make 27 calls.
- Never hold a database transaction or a lock across a remote call.
- A database write plus a remote call is not atomic. Record the intent first (outbox or pending state) and have something finish or reconcile it.
- Webhook receiver: verify the signature over the raw body before parsing, reject old timestamps, store the event ID, answer fast, and do slow work afterwards in a durable job.
- Webhooks arrive late, twice, out of order, or never. Fetch current state from the provider when order matters, and have a reconciliation path for missed ones.
- A URL supplied by a user needs an allow list or a block on internal addresses, including after redirects.
- Bound response size, page through lists to the end, and close response bodies.
- A success status can carry an error or a partial result in the body.

## Stop and ask

- A repeated call would charge, send, or create something twice and the provider offers no idempotency or lookup.
- The fallback when the dependency is down (fail, queue, serve stale, skip) changes what the user sees.
- Testing needs a real call to a live third party.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `golangci-lint`, `biome`, `eslint` or `swiftlint` after an edit, for each one that it enables. They do not check timeouts or retry safety unless the project enables a rule that does.
