---
name: alerts
description: Load when editing alerting or SLO rule files, or adding a failure path that someone must be told about. Skip for dashboards and logging changes that add no alert.
---

# Alerts

An alert asks a person to act. If there is nothing to do, it is not an alert.

## Answer before writing

1. What does the user experience when this fires?
2. Is there an SLO for it, with what target and window?
3. Page now, or ticket for working hours?
4. What is the first thing the responder does?
5. How much traffic does it see at its quietest?

## Check

- Alert on symptoms (failed or slow requests, stale or lost work), not causes such as CPU or one restarting pod.
- With an SLO, use burn rate over a long and a short window, both above the threshold. See `references/burn-rate.md`.
- Every alert has a severity, an owner or routing label the existing router matches, and a runbook link that exists. Never invent a URL; write the runbook or ask.
- The annotation says what is broken for users. Labels stay low in cardinality and carry no personal data.
- Metric and label names are taken from the code or the metrics endpoint, not guessed. A misspelled selector never fires and never errors.
- Missing data is handled: a ratio with no traffic returns nothing, and a dead exporter looks healthy. Alert on absence where silence is a failure, including scheduled jobs that stopped running.
- `for` delays firing until the condition has held; `keep_firing_for` reduces flapping. Neither replaces a correct window.
- Low traffic makes one failure a large burn rate.
- For Prometheus, add rule tests run by `promtool test rules`: one series that must fire and one that must not (empty `exp_alerts`).
- Follow the rule format and test setup the project already has.

## Stop and ask

- SLO targets, windows, and who gets paged.
- Deleting, silencing, or loosening an existing alert.
- Applying rules or silences to a live monitoring system. The user does that.
