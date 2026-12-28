# Working on Groundwork

A plugin that gives coding agents a senior engineer's working method. It runs in Claude Code, Codex, Gemini CLI, Antigravity, and OpenCode.

## Rules

- **Every word costs tokens.** `core.md` loads in every session, so keep it to one page. State each rule once, in the file where it is needed.
- **Stay general.** No rule may depend on a language, framework, or model.
- **Plain JavaScript for Node.js, no dependencies, no build step.**
- **A change must work in all five tools.** They read different files, so check the table below. The separate plugin in `saddlebag/` is for Claude Code only for now.
- **Hooks fail open and loudly.** A bug in a hook warns the user. It never stops all work.
- Write in plain, simple English.

## Where things are

| Path | Used by |
|---|---|
| `core.md` | All. Gemini CLI loads it as its context file, the others through `hooks/session-start.mjs` |
| `skills/` | All |
| `roles/` | Claude Code and OpenCode as named agents. The others are told to read the files. Not called `agents/`, because Gemini CLI would load that folder and expects another format |
| `hooks/hooks.json` | Claude Code, Codex, and Gemini CLI. Only `SessionStart` is shared, the rest is for Gemini CLI |
| `hooks/claude-codex.json` | Claude Code and Codex. Separate, because Gemini CLI warns about events it does not know |
| `hooks.json`, `hooks/antigravity.mjs` | Antigravity. It wants its hooks in the root folder and has its own names for events, tools, and answers, so the script translates them for the hooks below |
| `hooks/claude.json` | Claude Code only, for an event Codex does not have |
| `hooks/track.mjs` | Claude Code and Codex. The other tools record nothing, so there a reminder covers the whole folder |
| `hooks/*.mjs`, `hooks/lib/` | All |
| `opencode/plugin.mjs` | OpenCode. Runs the same hooks |
| `commands/` | Gemini CLI |
| `skills/plan/agents/openai.yaml` | Codex. Keeps the model from starting `plan` by itself |
| `bin/groundwork.mjs` | The command the agent runs to record reviews and run checks |

## Checks

```bash
npm test
claude plugin validate .
agy plugin validate .
```

- The tests run the real hooks and command against temporary repositories. Set `GROUNDWORK_HOME` in every new test, so it never touches the real `~/.groundwork`.
- When you change a guard rule, test one command it must refuse and a similar one it must allow.
- Keep the name, version, and description equal in `package.json`, `plugin.json`, `.claude-plugin/plugin.json`, and `gemini-extension.json`.
- When you change how a tool loads the plugin, also start a real session in that tool.
