---
name: debug
description: Finds the cause of a failure with evidence before changing code. Use for bugs, failing or flaky tests, crashes, wrong results, and slowness when the cause is not proven yet.
---

# Debug

Do not fix what you cannot explain.

1. **Reproduce it.** Capture the exact error, input, and environment. If you cannot reproduce it, collect evidence from logs, versions, and timing, and say that it is not reproduced.
2. **Narrow it down.** Compare a working case with a failing one. Check what changed recently. Use `git bisect` when an older version worked.
3. **Test one hypothesis at a time.** State it, state what you would see if it were wrong, and run the cheapest check that can tell. Change one thing per experiment and undo it afterwards.
4. **Prove the cause.** It must explain every symptom, including why it worked before or works elsewhere. If it does not, keep looking.
5. **Fix it.** Write a test that fails because of this cause, then fix the cause where it lives, not where it shows.
6. **Look for siblings.** Search for the same mistake elsewhere. Fix it within the scope of the task and report the rest.

After three wrong hypotheses, stop. Question what you took for granted, then tell the user what is known, what is ruled out, and what you need.

**Slowness:** measure before and after with a realistic load. Optimize only what the measurement points to.

**Live incidents:** reducing the impact on users comes before finding the cause. Suggest the fastest reversible step, such as a rollback or turning off a flag, and let the user run it. Save logs and state before they are lost.
