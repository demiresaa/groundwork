---
name: observability
description: Load when adding or changing logging, metrics, tracing, error handling, or a new request path or job that someone will have to debug. Skip for pure refactors that keep signals and errors the same.
---

# Observability

Write for the person who has only these signals when it fails.

## Answer before writing

1. When this fails, which signal shows it, and does anyone or anything watch that signal?
2. Which IDs let someone follow one operation across services and jobs?
3. Which layer handles this error: who logs it once, and what does the caller receive?
4. Could any value logged, tagged, or attached to an error be a secret or personal data?
5. Can any metric label take an unlimited number of values?

## Check

- Use the project's logger, error type, and naming. Do not add a second logging or metrics library.
- Log or return an error, not both at every layer. Wrap with context and keep the cause so type checks still work.
- A swallowed error, an empty catch, or a fallback to an empty result hides outages as "no data".
- Expected outcomes (not found, validation failure, client cancelled) are not error level.
- Never log whole requests, responses, headers, config objects, or user records. Log chosen fields. Tokens also hide in URLs, query strings, and third-party error messages.
- Attach the same rules to error trackers, trace attributes, and analytics events as to logs.
- Internal error text, stack traces, and queries do not go to clients. Return a stable code and a request ID.
- Metric labels come from a fixed set: route template not path, status class, operation name. Never user ID, email, URL, or raw error message. Put high-cardinality values in logs or traces.
- Propagate trace context through outgoing calls and into job payloads.
- Count failures together with attempts, and measure duration as a distribution, not an average.
- For jobs, the useful signals are age of the oldest item, dead-letter count, and last successful run. Silence from a job that stopped raises no error.
- Do not log inside tight loops; summarize.

## Stop and ask

- A new alert, dashboard, retention rule, or paid telemetry volume is needed.
- Personal data must be recorded for audit or support reasons.
- A secret or personal data is already being logged: report where, since stored logs need cleanup by a person.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `golangci-lint`, `biome`, `eslint` or `swiftlint` after an edit, and `gitleaks` if installed, for each one that it enables. None of them sees what gets logged at runtime.
