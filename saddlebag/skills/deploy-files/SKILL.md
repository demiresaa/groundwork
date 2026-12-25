---
name: deploy-files
description: Load when editing a Dockerfile, Kubernetes manifest, Helm chart or values, or Terraform, or when adding per-environment settings. Skip for CI workflow files (ci-dependencies) and app code with no deploy change.
---

# Deploy files

These files change running systems. You edit and validate them. The user applies them.

## Answer before writing

1. Which environments use this file, and where do their values differ?
2. Does the change replace or delete anything that holds data or an address (volume, database, bucket, load balancer)?
3. Where does each secret come from at build time and at run time?
4. Can old and new instances run side by side while this rolls out?

## Check

Environment separation:
- One artifact is built once and promoted. Environment differences are configuration, not rebuilds or `if env == ...` branches in code.
- No environment inherits production values by default. A missing value fails loudly.
- State, credentials and service identities are separate per environment.

Docker:
- Secrets never pass through `ARG` or `ENV`; they persist in the image. Use `RUN --mount=type=secret,id=...`.
- `.dockerignore` keeps credentials, env files and `.git` out of the build context.
- Base images are pinned the way the project already pins them; prefer a digest. The process does not run as root.
- The exec form of `ENTRYPOINT`/`CMD` lets the process receive the stop signal.

Kubernetes and Helm:
- A liveness probe does not depend on a database or another service. A wrong one restarts healthy pods under load.
- Slow starters get a `startupProbe`, not a long liveness delay.
- Resource requests are set, and the memory limit fits the runtime's real use.
- A Secret manifest is only base64 encoded. Do not commit real values.
- Changing a selector or other immutable field fails on upgrade or forces recreation.
- Render the chart with each environment's values (`helm template`) and read the output.

Terraform:
- A rename or move of a resource uses a `moved` block, or the plan destroys and recreates it.
- `sensitive = true` only hides output. The value is still in state and plan files. Use ephemeral values or write-only (`_wo`) arguments where the version and provider support them.
- `.terraform.lock.hcl` is committed. It covers providers only, so pin remote module versions exactly.
- Data stores keep `lifecycle { prevent_destroy = true }` if they have it. Never remove it to make a plan pass.

## Stop and ask

- Anything destroyed, replaced, or recreated that holds data or a public address.
- Wider network exposure, IAM permissions, or a privileged container.
- Changes to production sizing, replica counts, or cost.
- Running `apply`, `helm upgrade`, `kubectl` writes, or pushing an image. Never do these against production.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs `gitleaks` on edited files, if it enables it and it is installed. No saddlebag hook validates Dockerfiles, manifests, charts, or Terraform; run the project's own validators.
