---
name: ci-dependencies
description: Load when editing CI workflow files, or adding, upgrading or removing a package, action, or lockfile. Skip for code changes that touch neither pipelines nor dependencies.
---

# CI and dependencies

A workflow or a new package runs code with your repository's credentials.

## Answer before writing

1. Who can trigger this job, and can an outsider control any of its inputs (fork code, titles, branch names, artifacts)?
2. Which secrets and token permissions does each job actually use?
3. Does the standard library or an installed package already do this?
4. Who maintains the new package or action, is it still released, and what license and transitive packages does it bring?

## Check

Workflows (GitHub Actions; apply the same ideas elsewhere):
- `permissions` starts read-only and is raised per job, only where needed.
- Third-party actions are pinned to a full-length commit SHA taken from the action's own repository, not a fork. If the repository uses an Actions dependency lockfile, update it instead.
- Dependabot alerts do not cover SHA-pinned actions, so pins need their own update path.
- `pull_request_target` and `workflow_run` are privileged. Never check out or run untrusted code in them.
- Never put `${{ github.event.* }}` or other outside text inside a `run:` script. Pass it through `env:` and quote the variable.
- Cloud access uses OIDC short-lived tokens, not stored long-lived keys, where the provider supports it.
- Self-hosted runners do not run untrusted pull requests.
- Caches and artifacts from untrusted jobs are not consumed by deploy or release jobs.
- A check is not made green by `continue-on-error`, `|| true`, a skipped job, or a removed step.
- A renamed job can silently drop a required status check.

Packages:
- Confirm the exact name in the registry before adding it. Models invent plausible names, and attackers register them.
- Check the current version and its API in the registry or official docs, not from memory.
- Add and upgrade with the package manager, never by hand-editing the lockfile.
- CI installs from the lockfile and fails on drift (for npm, `npm ci`).
- Read the lockfile diff: unexpected upgrades, new registries, new install scripts.
- For a major version, read the changelog for breaking changes and keep it in its own change.
- One package manager and one lockfile per project.

## Stop and ask

- A new dependency with a copyleft or unclear license, or one that replaces a core part.
- More token permissions, a new secret, a new trigger open to outsiders, or a new self-hosted runner.
- Removing or weakening a required check or a security scan.
- Publishing a package, cutting a release, or running a deploy job.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs `actionlint` on edited workflow files and `gitleaks` for secrets, for each one that it enables and that is installed. Neither checks action pins, permissions, or packages.
