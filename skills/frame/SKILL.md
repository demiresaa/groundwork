---
name: frame
description: Turns an unclear request into an agreed goal. Use before designing or coding when a request is vague, broad, or has more than one reasonable meaning. Skip it for clear, small tasks.
---

# Frame

Agree on what to build before deciding how.

1. **Look first.** Read the related code, tests, docs, and history. Never ask what the project can answer.
2. **Find the real problem.** If the request names a solution, work out the outcome behind it. If something simpler reaches that outcome, say so.
3. **List the open decisions that would change the result.** Check who uses it, what is out of scope, what happens on errors, empty input, and limits, and what existing data or callers expect. Keep only what this request leaves open.
4. **Ask in rounds.** Ask independent questions together. Give each one a recommended answer and say what it changes. Save questions that depend on another answer for the next round. Stop when the remaining answers would not change the work.
5. **State the agreement briefly:**
   - the outcome and what is out of scope
   - examples of concrete input and expected result, including at least one failure
   - the assumptions you made

Wait for confirmation if you asked questions or a wrong guess would be costly. Otherwise continue.

The examples become the tests.
