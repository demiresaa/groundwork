---
name: design
description: Designs a risky change before any code is written. Use for changes to stored data, public contracts, auth, money, concurrency, several components, or anything costly to reverse. Skip it for local changes that are easy to undo.
---

# Design

Decide what must stay true, then choose the simplest design that keeps it true.

1. **Know the current system.** Read how the project solves similar problems and follow it. If the best design breaks the existing architecture, stop and ask.
2. **Name the invariants.** Write what must always hold, such as "an order is charged at most once". Name the one component that owns each fact. Write who may read or change it, and which input cannot be trusted.
3. **Compare real options.** Include the smallest change that could work. For each option, say what it makes harder later and how costly it is to reverse. Judge the options by the real amount of data and traffic. If you do not know it, ask.
4. **Walk through failure.** For each step that changes state or calls another system, answer each question in one line:
   - **Twice:** what if the same request or message arrives again?
   - **No answer:** what if the dependency is slow, down, or answers after the timeout? How long do we wait, and how often do we try?
   - **Halfway:** what if the process stops right after this step? What is lost, and what is written in one place but not the other?
   - **Together:** what if two arrive at once, or out of order?
   - **Versions:** what if old data or an old version is still in use?

   For example: "Twice: the send is keyed by order id, a second one is skipped." Say why a question does not apply instead of leaving it out.

   Give every remote call a time limit. Retry in one layer only, and only what is safe to repeat. Decide what happens when a check itself fails: anything about access or money refuses.

   Say how the system recovers. Skip cases that cannot happen here.
5. **Remove what is not needed.** Every new service, queue, cache, dependency, or abstraction must name the requirement that fails without it.
6. **Test the riskiest assumption** with the smallest experiment before building on it.

Present the chosen option, why it won, what you rejected, the remaining risks, and small steps that each leave the system working. Get approval before costly or hard-to-reverse steps.

Record lasting decisions where the project already keeps them. If it has no such place, ask before adding one.
