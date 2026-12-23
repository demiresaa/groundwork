---
name: plan
description: Research a feature with parallel agents, write its design and tasks as one document, then build it after approval. Use only when the user asks for this plan by name.
argument-hint: <request>
disable-model-invocation: true
---

# Plan

You coordinate. The `researcher` agents collect facts and the `planner` agent designs. If this tool has no agents with these names, start new agents with a fresh context and tell them to read and follow [researcher.md](../../roles/researcher.md) or [planner.md](../../roles/planner.md). When you can choose, research with a cheaper model and plan with the strongest one.

1. **Understand.** Read enough to know the goal, the limits, and what is out of scope. If something only the user can decide changes the research, ask now.
2. **Create the folder** with the Groundwork command `plan <short-name>`. It prints the path.
3. **Research in parallel.** Start one `researcher` for each topic below, all at once. Give each the request, the user's decisions, its topic, and its report path. Skip a topic that does not apply and tell the planner why.

   | Report | Topic |
   |---|---|
   | `research/1-behavior.md` | Business rules, user flows, roles, specs, and what the product does today |
   | `research/2-platform.md` | Architecture, boundaries, identity, permissions, and patterns to reuse |
   | `research/3-outside.md` | Vendors, libraries, regulation, comparable products |
   | `research/4-contracts.md` | Calls, events, jobs, errors, clients, release order |
   | `research/5-data.md` | Stored data, who writes it, integrity, migrations |

4. **Design.** When every report exists, start `planner` with the request, the user's decisions, the folder, and the skipped topics. If a researcher failed, run it again first.
5. **Ask once.** Show the user the plan's path, a short summary, and every waiting decision with its recommendation. Say plainly what stops working or changes for current users, what people must do by hand at release, and what the plan adds beyond the request. Do not write code before the user approves the plan. Then give the answers to `planner`, so it updates the document and removes the defaults they replace.
6. **Build.** Read the plan's tasks. Run a group marked parallel with one agent per task, all in this folder, each changing only its own files. Do the rest in order, and also anything that shares a port, database, or other running service. Do not stop between tasks. An agent's report is not proof: read its changes and run the task's proof yourself. Mark each task done in `plan.md` as soon as its proof passes, so another session can continue.
7. **Stay honest.** If the code proves the plan wrong, stop and tell the user what changed.
8. **Finish** as always: review the whole change, fix, run the checks, commit, push. If the plan has several parts, do this for each part on its own branch, and start the next part from the previous branch. When all parts are pushed, ask about the pull requests.
9. **Keep the decisions.** If the project records design decisions, add the lasting ones there. The plan itself stays outside the project.
