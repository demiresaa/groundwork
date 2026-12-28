# Saddlebag

A portable engineering layer for coding agents while they write code. It has two parts:

- **Skills** in `skills/`, loaded only when the task calls for them.
- **A hook** that runs your project's own checkers on the files the agent just edited.

It works next to Groundwork, which covers the working method. Saddlebag does not repeat it and does not need it to run. Agents never operate production.

On macOS, the hook script was run against every check's real tool, with clean and failing files. Inside Claude Code 2.1.358, loaded with `--plugin-dir`, only an ESLint finding and a gitleaks skip note were tried. Installing from a marketplace has not been tried, and the skill texts have not been evaluated.

## Install

Saddlebag is for Claude Code only. This is an intended exception to the rest of this repository, which supports five tools: it ships no manifest for the others.


```text
/plugin marketplace add <owner>/<repo>
/plugin install saddlebag@groundwork
```

`<owner>/<repo>` is the repository that holds this marketplace. A local path to a clone also works. It needs Node.js 22 or newer.

## Set up a project

The hook does nothing until the project root has a `.saddlebag.json`. Claude Code puts the plugin's `bin/` on the `PATH` of its Bash tool, so from inside the project ask the agent to run:

```bash
saddlebag.mjs init           # for the whole team
saddlebag.mjs init --local   # only for you, listed in .git/info/exclude
saddlebag.mjs status
```

In your own terminal, run `node <path-to-a-clone>/saddlebag/bin/saddlebag.mjs` with the same arguments.

`init` looks at the project's files, enables the matching checks, and writes `.squawk.toml` when it finds SQL migrations. It never overwrites a file. Look at the result and edit it:

```json
{
  "checks": ["squawk", "golangci-lint", "gitleaks"],
  "migrations": ["db/migrations/**/*.sql"]
}
```

`checks` names what may run. `migrations` says which `.sql` files are migrations. Without it, any `.sql` file under a `migrations`, `migration`, or `migrate` folder counts.

## What runs after an edit

The hook runs after `Edit` and `Write`. Saddlebag installs none of these tools.

| Check | Edited files | Needs | Runs |
|---|---|---|---|
| `squawk` | Migration `.sql` | `.squawk.toml`, squawk in `node_modules` or on `PATH` | The edited migration only. One that is already on the default branch is skipped |
| `golangci-lint` | `.go` | `.golangci.*`, `go.mod` | The edited file's package |
| `biome` | JS, TS, JSON, CSS | `biome.json(c)`, Biome in `node_modules` | `biome check` on the edited files |
| `eslint` | JS, TS | An ESLint config, ESLint in `node_modules` | The edited files |
| `swiftlint` | `.swift` | `.swiftlint.yml`, swiftlint on `PATH` | The edited files |
| `buf` | `.proto` | `buf.yaml`, buf on `PATH` | `buf lint` on the edited files |
| `actionlint` | `.github/workflows/*.yml` | actionlint on `PATH` | The edited workflows |
| `gitleaks` | Every file | gitleaks with the `dir` command on `PATH` | The edited files, with secrets redacted |

- When everything passes, the hook says nothing.
- Findings go back to the agent, cut to a limited length.
- A check that cannot run (tool or config missing, timeout, tool error) gives one short note per session and blocks nothing.
- Every tool has a time limit. No command goes through a shell.

## Migrations

`defaults/squawk.toml` keeps only the rules about data loss, breaking changes, and long locks. It is written for **squawk-cli 2.77.0**; the file says why and which rules to turn off for some migration runners.

An intended destructive change passes only with a `-- squawk-ignore <rule>` line directly above the statement. The agent adds it only after you approve. Squawk's comment covers that one statement, not the whole file.

## Limits

- **Trust:** the checkers come from the project. ESLint configs and `node_modules` tools are code that runs on your machine. A cloned repository can already ship `.saddlebag.json` together with such code, and the first matching edit runs it. Claude Code's folder trust prompt is the only gate, so trust a folder only when you trust its code.
- ESLint and SwiftLint warnings do not fail the tool, so the hook does not report them.
- The hook checks after the edit. It does not stop the edit, and it sees nothing a shell command changes.
- Only files inside the git project of the session's current folder are checked.
- A lint run on a package or file also reports problems that were there before the edit.
- Squawk reads PostgreSQL only. Down migrations that drop things are flagged like any other.
- "Already on the default branch" uses the local copy of `origin`. Fetch to keep it current.
- On Windows, squawk and the other `PATH` tools are found only as `.exe` files.
- A clean run is not proof that the code is safe.
