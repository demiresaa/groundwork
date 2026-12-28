---
name: release
description: Load when adding or removing a feature flag, or changing behavior that needs a staged rollout or a rollback plan in a deployed system. Skip for code that is not deployed and changes with no user-visible effect.
---

# Release

## Answer before writing

1. Does this need a flag, or is redeploying the previous version a good enough way back?
2. Who owns the flag, and on what date or condition is it removed?
3. What happens to data and messages written by the new path if it is switched off?
4. Which number says stop, and at what value?
5. Must anything ship in a set order (schema, service, client)?

## Check

Flags:
- Use the project's existing flag system. Record owner, expiry, and default where the project keeps flags (definition, config, or a comment beside it).
- The default, and the value when the flag service is unreachable, is the old behavior.
- One flag controls one behavior. Read it once per request or job so the two paths do not mix halfway.
- Queued jobs and retries may run after the flag flips. Store the choice with the work if it must not change.
- A flag is not an authorization check. Client-side flags do not hide unreleased code or data.
- Removing a flag deletes the losing path, its config, and its tests together.

Old and new together:
- Cached values, queued messages, sessions, and stored JSON written by one version are readable by the other, including after a rollback.
- A new enum value or message type is understood by every reader before any writer emits it.
- Mobile and desktop clients cannot be rolled back and update slowly. The server keeps serving old ones.

Staged rollout:
- Write the stages (for example internal, small share, half, all), how long each one holds, and the stop value.
- Assign users to the share by a stable key, so one user does not flip between paths.
- Compare the new group with the old group, not only with yesterday.
- A stage with too little traffic to show a failure proves nothing. Say so.

Rollback plan:
- Name the exact action (flag off, revert, redeploy a version) and what it does not undo: sent emails, charges, migrated rows, published events.
- A down migration that drops new data is not a rollback.
- Put the plan in the pull request.

## Stop and ask

- A change that cannot be undone, or whose rollback loses data.
- Rollout percentages, hold times, and stop values the project does not already define.
- Turning a flag on in any shared or production environment. The user does that.
