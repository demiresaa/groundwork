---
name: review
description: Runs an independent review of a complete code change with the reviewer agent. Use when the code for a task is finished and before checks, commit, or push, and whenever the user asks for a code review.
---

# Review

The `reviewer` agent does the review. Do not replace it with your own opinion of the change.

1. **Start `reviewer`.** Give it the original request, any decisions the user made, and how to see the whole change, including new files. Do not give it your conclusions. If this tool has no `reviewer` agent, start a new agent with a fresh context and tell it to read and follow [reviewer.md](../../roles/reviewer.md).
2. **Check each finding against the code.** Reject wrong ones with a reason. If blocking findings remain, record their number with the Groundwork command.
3. **Fix the blocking findings.** Fix others only when they are cheap and within the task.
4. **Have `reviewer` check the fixes.** Any edit after a review needs this.
5. **Record the result** with `reviewed --blocking 0` once nothing blocks. Tell the user about findings you rejected or left open.

If you cannot start any agent, say so and ask the user how to continue.
