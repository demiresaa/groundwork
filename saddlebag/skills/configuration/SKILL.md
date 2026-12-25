---
name: configuration
description: Load when adding or changing an environment variable, config file, default, feature flag, secret reference, or per-environment setting, including in CI workflows. Skip for plain code constants.
---

# Configuration

Code that works on your machine can be missing its values everywhere else.

## Answer before writing

1. What happens when this value is missing, empty, or malformed, and when is that found: at startup or at first use?
2. Is it safe to default it, and what does the default do in production?
3. Is it a secret, or visible to the client?
4. Where else must it be declared: example env file, deploy manifests, CI, compose file, test setup, docs?
5. Can a non-production environment reach production data, money, or users with it?

## Check

- Read config in the project's one config module, validate and convert it once at startup, and fail with the variable's name (not its value).
- No default for credentials, endpoints of real services, or signing keys. A localhost or test-key fallback that ships is silent failure or a security hole.
- A dangerous default is worse than none: the safe state of a flag is what happens when it is unset.
- The string "false" or "0" is truthy in many languages. Parse booleans, numbers, and durations explicitly, and state units in the name.
- Empty string often differs from unset.
- Check the environment by an explicit allow value. `env != "production"` turns a typo into development behavior with production data.
- Web frameworks inline prefixed variables (`NEXT_PUBLIC_`, `VITE_`) into client bundles at build time: never secrets, and changing them needs a rebuild.
- Mobile and desktop binaries cannot hold secrets, and shipped values cannot be changed.
- A new required variable must be set in each environment before the code that needs it deploys. Say so in the change description, with the order.
- Renaming a variable: accept both until every environment has moved.
- Removing a flag: remove the dead branch, the config entry, and the manifest line together.
- Do not open real env files to learn names. Use the example file and the config module.
- Commit example values that are obviously fake.

## Stop and ask

- A real value, secret, or environment change is needed: name the variable and where it goes; a person sets it.
- The default in production is a product or cost decision.
- A committed secret is found: it must be rotated, not only deleted.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs `actionlint` on edited workflow files and `gitleaks` for secrets written into files, for each one that it enables and that is installed. Neither checks that a variable exists in any environment.
