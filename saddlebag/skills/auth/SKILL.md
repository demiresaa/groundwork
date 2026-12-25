---
name: auth
description: Load when adding or changing an endpoint, RPC, job or query that reads or writes user or tenant data, or login, sessions, tokens, roles or permissions. Skip for public static content.
---

# Auth

## Answer before writing
- Who may call this, and how is their identity proven?
- Which resource does it touch, and where is it checked that this caller may touch that one?
- How is the tenant determined, and is every read and write limited to it?
- What happens when the check errors, times out or finds no rule?
- Which other paths reach the same data?

## Check
On the resource:
- Being logged in, or having a role, is not access to this object. Load or update it with the owner or tenant in the condition, or check the loaded object before using it.
- Check every identifier from the client, including nested ones: parent and child ids, attachment ids, ids in bulk lists.
- Unguessable ids are not authorization.
- Enforce on the server. Hidden buttons, client route guards and middleware matched by path can all be bypassed or miss a route.
- Allow list the fields a caller may set, so a body cannot change role, owner, tenant or price.

Other paths:
- List, search, count, export, download, websocket subscriptions, background jobs, webhooks and admin routes need the same rule.
- A job checks access for the person it acts for, and again if it runs much later.

Tenant isolation:
- Derive the tenant from the verified session or token. A tenant id from the request is only a claim to verify.
- Scope cache keys, storage paths, search indexes and queued messages by tenant.
- If the database enforces row-level policies, confirm the application's role does not bypass them and that the tenant setting cannot leak between pooled connections.

Fail closed:
- Error, missing rule, unknown role or missing configuration means refuse. No "allow" default branch.
- No auth bypass for development that a production setting can switch on.

Tokens and sessions:
- Use the framework's or provider's library. Verify signature, expiry, issuer and audience, with the algorithm fixed by the server.
- Say how logout, password change or removal from a team ends access that was already issued.
- Cookie sessions need CSRF protection on state changes.
- Rate limit login, reset and code checks. Responses should not reveal whether an account exists.

## Stop and ask
- Who should have access, when the code or request does not say.
- Before making anything public, widening a role, or adding impersonation or a service credential that skips checks.
