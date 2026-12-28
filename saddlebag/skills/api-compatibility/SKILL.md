---
name: api-compatibility
description: Load when changing an API schema, proto, event payload, stored format, enum, or shared type that other code reads. Skip for types private to one module that are never sent or stored.
---

# API compatibility

Old and new code run at the same time, and old data outlives both.

## Answer before writing

1. Who reads this: every service, client, job, consumer, export, and script? Search the whole workspace, including generated code and string references to field names.
2. Which readers cannot be updated together with this change (installed apps, open browser tabs, outside integrators, queued messages)?
3. What does an old reader do with the new shape, and a new reader with old data?
4. Is data in the old shape stored (rows, caches, logs of events, files, queues), and for how long?
5. Which side deploys first, and does the other order also work?

## Check

- Adding is not automatically safe: a new enum value breaks exhaustive switches, strict decoders, and database check constraints in old code. Old readers need an unknown-value branch before the value is ever sent.
- A decoder that rejects unknown fields turns an added field into an outage.
- A rename is a delete plus an add. So is moving a field, or changing the JSON name while keeping the Go or TypeScript name.
- Removed proto field: reserve both its number and its name. Never reuse either. Removed enum value: same.
- Changes that keep the type but break the meaning: units, time zone, precision, nullability, default, sort order, ID format, error code, pagination cursor contents.
- Absent, null, empty, and zero are different inputs. Check which one an old writer produces.
- Making an optional input required, or tightening validation, rejects requests that old clients still send.
- 64-bit integers lose precision in JavaScript numbers.
- Events already queued or replayed carry the old shape. The consumer needs both until the retention period passes.
- Breaking changes go in steps: add the new form, write both, backfill, move readers, stop writing the old form, then remove it in a later release.
- Regenerate clients and types with the project's own command. Do not hand-edit generated files.
- List every consumer in your result, and say for each whether it changed, is unaffected, or is outside your reach.

## Stop and ask

- The change breaks a reader that cannot be updated in the same release.
- A consumer lives in a repository or team you cannot see.
- Stored data needs rewriting, or a field with data in it is to be removed.
- A public version number or a deprecation date has to be chosen.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs `buf lint` after a `.proto` edit, if it enables `buf`. It checks style, not compatibility: if the project uses Buf, run `buf breaking --against '.git#branch=main'` with its real base branch.
