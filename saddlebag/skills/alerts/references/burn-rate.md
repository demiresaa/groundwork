# Multiwindow burn-rate alerts

Burn rate is the observed error ratio divided by the allowed error ratio (1 minus the SLO target). At burn rate 1, the budget lasts exactly the SLO window.

Starting values from the Google SRE Workbook, "Alerting on SLOs", for a 99.9% SLO over 30 days:

| Action | Long window | Short window | Burn rate | Budget used |
| --- | --- | --- | --- | --- |
| Page | 1 hour | 5 minutes | 14.4 | 2% |
| Page | 6 hours | 30 minutes | 6 | 5% |
| Ticket | 3 days | 6 hours | 1 | 10% |

Each row fires only when both windows exceed `burn rate * (1 - target)`. For a 99.9% target, the first row's threshold is `14.4 * 0.001`.

The short window makes the alert stop soon after the errors stop.

Check that metric retention covers the longest window.

With low traffic, the workbook's options are: add synthetic traffic, group related services, make single failures matter less (retries, fallbacks), or lower the target or lengthen the window. The last one is a product decision.
