---
name: database
description: Load when writing or changing queries, ORM calls, indexes, transactions, or code where requests can write the same rows. Skip for schema rollout (use migrations) and code that does not touch a database.
---

# Database

## Answer before writing
- How many rows can this read or write in a year, and what bounds it?
- Which index serves each filter, join and sort?
- What if two requests run this on the same rows at once?
- Which writes must succeed or fail together?
- Which rule must always hold, and does the database itself enforce it?

## Check
N+1 and volume:
- Queries in loops, including hidden ones: lazy-loaded relations, serializers, per-item permission checks. Fetch in one query or a fixed number.
- Lists have a limit. Deep `OFFSET` gets slower with depth; page by key with a unique tiebreaker in the sort.
- Large `IN` lists and bulk inserts need batching.

Indexes:
- Check column order against the actual query. A function or cast on the column can prevent index use.
- PostgreSQL does not automatically index the referencing columns of a foreign key.
- Confirm with the query plan on realistic data when you can; a plan on a near-empty table tells little.

Concurrent writes:
- Read, decide in code, then write is a race, even inside a transaction at the usual default isolation level. Use a conditional `UPDATE ... WHERE` and check the affected row count, an atomic increment, `SELECT ... FOR UPDATE`, or a version column.
- "Check it does not exist, then insert" needs a unique constraint and handling of the conflict.
- Serializable isolation and deadlocks fail transactions: retry the whole transaction, a bounded number of times.
- Lock rows in a consistent order.

Transactions:
- No network calls, user waits or slow work inside one.
- Every query inside it uses the transaction handle, not the pool. This is easy to miss when calling helpers.
- Effects outside the database (email, queue, payment) do not roll back. Do them after commit, or record them in the same transaction for a worker to send.

Consistency:
- Put invariants in constraints (unique, foreign key, check, not null), not only in application code. With soft delete, uniqueness usually needs a partial index.
- Read-after-write through a replica can return old data.
- Store money as integer minor units or decimal, never float.

## Stop and ask
- When the right behavior on a conflict is a product decision: reject, merge or last write wins.
- Before a one-off statement that changes or deletes existing data.
