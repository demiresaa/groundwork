---
name: ship
description: Prepares a change for safe release. Use when a change affects a running system, such as data migrations, public APIs, events, configuration, background jobs, or infrastructure. Skip it for code that is not deployed.
---

# Ship

Plan the release and the way back before the code is merged. The user deploys.

1. **Check compatibility.** Old and new versions run together during a release. Make sure old code works with new data, new code works with old data, and clients that have not updated still work.
2. **Split breaking changes into separate releases:** add the new form, move data and callers, then remove the old form once nothing uses it. Move data in small batches that can resume, and avoid long table locks.
3. **Treat configuration, flags, and generated data as releases.** Validate them before use, and decide what happens when they are invalid.
4. **Limit the first exposure.** Use the project's own flags or gradual rollout when it has them. Do not add a new system for one change.
5. **Write the way back.** Give exact steps. Say whether rolling back the code is enough or data must be restored too. If something cannot be undone, stop and ask.
6. **Choose the signal.** Name what shows that users are fine, the value that means stop, and how long to watch. If nothing shows it, add the smallest useful log or metric, without secrets or personal data.

Put this in the pull request, or in your final report if there is none: what changed, how it was verified, the release steps, when to stop, and how to recover.
