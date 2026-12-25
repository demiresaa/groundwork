---
name: cache
description: Load when adding or changing a cache (in memory, key-value store, HTTP or CDN headers, memoized data) or writing data that is cached somewhere. Skip for build caches and pure values that never change.
---

# Cache

## Answer before writing
- Is the cache needed, and what measurement says so?
- How stale may this data be, and who is harmed if it is?
- Which writes change it, and how does each one invalidate it?
- Who may see the value, and is every part of that in the key?
- What happens when the cache is empty, slow or down?

## Check
Invalidation:
- Find every writer: other endpoints, jobs, admin tools, imports, direct SQL. Include derived entries such as lists, counts and search results.
- Invalidate after the database commit. Before it, a concurrent read can put the old value back.
- A reader that loaded before the write can still store the old value after the delete. A TTL bounds this; use a version in the key or value when that is not enough.
- Old and new code share the cache during a release. Change the key version when the value's shape changes.

TTL and stale data:
- Every entry has a TTL, even with explicit invalidation. Check that an update does not drop or endlessly extend it.
- "Not found" and errors: do not cache errors as data; give a cached "not found" a short TTL and clear it on create.
- Do not decide permissions, balances or stock from stale data unless the user accepted that.

Stampede:
- For a hot or expensive key, let one caller rebuild (single flight or a lock with expiry) while others wait or get the stale value.
- Add jitter so entries written together do not expire together.
- With the cache down, the origin gets all the load. Use a short cache timeout and decide whether to limit or fail.

Keys and tenants:
- The key includes tenant, user or role, locale and every parameter that changes the result, joined so that different inputs cannot collide.
- Take tenant and user from the authenticated session, not from the request body or an unchecked header.
- Check access on a cache hit too.
- HTTP: a shared cache must not store per-user responses. Set `Cache-Control: private` or `no-store`, and check `Vary` and the CDN key.
- In-process caches differ between instances and need a size limit.

## Stop and ask
- How much staleness is acceptable, when the code does not already say.
- Before adding a new cache system or service.
- Before anything that flushes or purges a shared cache.
