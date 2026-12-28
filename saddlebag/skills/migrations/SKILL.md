---
name: migrations
description: Load when adding or editing a database migration, schema file or backfill, or removing, renaming or retyping a column or table. Skip for query-only changes and throwaway local databases.
---

# Migrations

The user applies migrations to shared and production databases. Write them; never run them there.

## Answer before writing
- How many rows and how much write traffic does the table have?
- Does the code now running still work after this migration and before the new code is deployed, and after a code rollback?
- Does the migration tool wrap each file in a transaction, and can it turn that off?
- Which data is lost or rewritten, and where would it be restored from?
- Has this file already been applied anywhere outside your own machine?

## Check
- Expand, then contract, in separate releases: add the new shape, write both, backfill, move reads, stop old writes, then remove. A rename or type change is this sequence, not one `ALTER`.
- Before dropping anything, search for every reader: other services, jobs, views, reports, `SELECT *`, ORM models that still list the column.
- Backfills do not share a file or transaction with schema changes. Run them in bounded batches that commit, can stop and resume, and are safe to run twice. Rows written during the backfill must end up correct too.
- A short statement can still cause an outage: while it waits for its lock, later queries on the table queue behind it. Set a short `lock_timeout` and retry.

PostgreSQL:
- `CREATE INDEX CONCURRENTLY` cannot run inside a transaction block. A failed build leaves an `INVALID` index, which `IF NOT EXISTS` will not repair: drop it and build again.
- Add foreign key and check constraints `NOT VALID`, then `VALIDATE CONSTRAINT` in a later transaction.
- `SET NOT NULL` scans the table unless a valid `CHECK (col IS NOT NULL)` constraint already proves it. Add that check `NOT VALID`, validate it, set not null, drop the check.
- A new column with a volatile default, and most type changes, rewrite the table.
- A unique constraint on a large table: build a unique index concurrently, then `ADD CONSTRAINT ... USING INDEX`.

For any change that destroys data:
- Write the recovery steps in the change: what is restored, from what, and what written since would be lost. A down migration that recreates an empty column is not recovery.

Applied files are immutable. Fix a mistake with a new migration; do not edit, rename, reorder or delete an applied one.

## Stop and ask
- Before dropping or truncating data, or any change that cannot be undone.
- When you cannot learn the table size and the statement locks, scans or rewrites.
- Before adding any squawk ignore comment. Show the warning and why it is safe here. Only after approval, add `-- squawk-ignore <rule-name>` above that one statement. Never use `squawk-ignore-file` or exclude the rule in config to get past it.

## Checked by a hook
In a project with `.saddlebag.json`, saddlebag runs `squawk` on edited migration SQL files, if it enables `squawk`. It is for PostgreSQL only, and a clean run does not prove the migration is safe: it knows neither table sizes nor which code still reads a column.
