# Groundwork

A senior engineer's working method for coding agents: think first, change little, prove it, and never ship unreviewed code.

Groundwork is a plugin for **Claude Code, Codex, Gemini CLI, Antigravity, and OpenCode**. It works with any language and framework, and your project's own instructions always win over it.

## What it does

**A mindset, always on.** [One page](core.md) loaded into every session: read before editing, ask before risky decisions, make the smallest change, test the expected behavior, and report what is still unverified.

**Skills the agent opens when it needs them.**

| Skill | When |
|---|---|
| [`frame`](skills/frame/SKILL.md) | The request is unclear |
| [`design`](skills/design/SKILL.md) | The change is risky: data, public contracts, auth, money, concurrency |
| [`debug`](skills/debug/SKILL.md) | The cause of a failure is not proven yet |
| [`review`](skills/review/SKILL.md) | The code for a task is finished |
| [`ship`](skills/ship/SKILL.md) | The change affects a running system |

**A plan command that you start.** Several agents research your request in parallel, and a stronger model turns their reports into one design document with tasks. No code is written before you approve it.

**A gate that is enforced, not suggested.** Hooks hold the agent to this order:

    code finished → independent review → fixes → your checks → commit and push on a branch → ask about a pull request

- Unreviewed or unchecked code cannot be committed or pushed. Changes to documentation only (`.md`, `.rst`, `.adoc`) are exempt.
- The first time, the agent asks you to approve your project's own lint, test, and build commands.
- In Claude Code and Codex a reminder comes only while files the session changed are unreviewed, unverified, or unpushed, so other work in the same folder does not stop it. Changes another agent makes while one of the session's shell commands runs are counted too. Writes by background commands and connector tools are not seen. A commit or push still needs the whole folder to be verified.
- To turn the reminders off, ask the agent to run `pause --keep`. They stay off in that folder until `resume`. The commit and push rules stay on.
- After three failed check runs or two review rounds with open findings, the agent stops and asks you.
- The agent never pushes to the default branch and never merges.

**A guard for costly mistakes.** It refuses commands that read or commit secrets, discard work, delete files outside the project, write to a database that is not local, change live infrastructure, publish packages, or skip your git hooks.

## Install

You need Git and Node.js 22 or newer. There are no other dependencies.

```bash
git clone https://github.com/demiresaa/groundwork ~/groundwork
```

**Claude Code**

```bash
claude plugin marketplace add ~/groundwork
claude plugin install groundwork@groundwork
```

**Codex**. Approve the hooks when Codex asks, because they do nothing until you do.

```bash
codex plugin marketplace add ~/groundwork
codex plugin add groundwork@groundwork
```

**Gemini CLI**

```bash
gemini extensions link ~/groundwork
```

**Antigravity**

```bash
agy plugin install ~/groundwork
```

**OpenCode**. Add the full path to `opencode.json`:

```json
{ "plugin": ["/full/path/to/groundwork"] }
```

Codex and Antigravity keep their own copy, so install the plugin again after you update the folder.

**Saddlebag** is a second plugin in this repository: engineering skills and checker hooks that you add only to the projects that need them. Claude Code only. See [saddlebag/README.md](saddlebag/README.md).

## Use

Work as you always do. To start a plan:

| Tool | Command |
|---|---|
| Claude Code, Gemini CLI, Antigravity, OpenCode | `/groundwork:plan <request>` |
| Codex | `$groundwork:plan <request>` |

Your approved checks, the progress of each project, and the plans are stored in `~/.groundwork`, never in your project. Set `GROUNDWORK_HOME` to use another folder.

## Limits

- **The guard is not a sandbox.** It catches known patterns and accidents, not an agent that is trying to get around it.
- **It costs more.** In a small trial, one feature built with Claude Sonnet cost $0.66 to $0.86 with Groundwork and $0.21 to $0.26 without it.
- **A review does not find everything.** In the same trial, one of three runs with Groundwork still shipped a bug that the review had caught in the other two.
- **Only Claude Code confirms that the reviewer ran.** In the other tools the agent's own record of the review is trusted.
- **Old Claude Code versions** refuse to load the plugin (`Hook load failed`). Version 2.1.101 fails and 2.1.354 works. Run `claude update` first.
- **Codex** blocks writes to your home folder by default. Approve them when asked, or add `~/.groundwork` to `writable_roots`.
- **Gemini CLI** does not expand `/groundwork:plan` in `gemini -p`. Use it in an interactive session.
- **Antigravity** has its own `/plan`. Write `/groundwork:plan` to start the plan of this kit.
- **Nobody there to answer?** In one trial with `agy -p`, the agent got no answer to its questions, chose for itself, and pushed its branch. The rule against this is stricter now, but that was not tried again. Stay near the session when the work is risky.
- **Tested so far:** real sessions in Claude Code, Codex, and Antigravity on macOS. The plan command was built through to a pushed branch only in Codex, with tasks in order, never in parallel. Gemini CLI and OpenCode were tested with a scripted model. Windows is untested.

## License

[MIT](LICENSE)
