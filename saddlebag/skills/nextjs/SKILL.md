---
name: nextjs
description: "Load when writing Next.js, React or TypeScript web code: app routes, components, server actions, caching, proxy.ts, next.config. Skip for style-only or copy-only edits."
---

# Next.js, React, TypeScript

## Answer before writing

- Which Next.js version does the lockfile resolve, and is `cacheComponents` on? Read the docs for that version.
- Does this code run on the server, the client, or both?
- Who may call each new action or route handler, and on which records?
- Is this data per user, per tenant or shared, and how stale may it be?
- What does the user see after the write, and on failure?

## Check

Server and client boundary:

- Put `'use client'` on the smallest interactive leaf. Server content can pass through a client component as `children`.
- Every prop sent to a client component reaches the browser. Pass the fields it renders, not the database row.
- Mark modules that hold secrets or data access with `import 'server-only'`.
- A `NEXT_PUBLIC_` variable is in the client bundle. Never give a secret that prefix.

Server actions:

- Each exported action is a public POST endpoint. Authenticate, authorize the specific record, and validate input inside it. A page or layout check does not cover it.
- TypeScript argument types are not validation. Take ids and changes from the client, never owner, role or price.
- Return only what the UI needs. For expected errors return a value; thrown messages are not a user interface.
- `redirect()` throws. Call it outside `try`, after revalidation.
- The client sends actions one at a time, so `Promise.all` over actions does not run in parallel. Do not use actions to fetch data.

Next 16 changes:

- `params`, `searchParams`, `cookies()`, `headers()`, `draftMode()` must be awaited.
- `middleware.ts` is deprecated in favor of `proxy.ts` with a `proxy` export. It is for optimistic checks, not authorization.
- `next lint` is gone. Run ESLint or Biome directly.
- `revalidateTag(tag, 'max')` serves stale data while refreshing. `updateTag(tag)` is for Server Actions whose user must see their own write. In a webhook that must expire now, use `revalidateTag(tag, { expire: 0 })`.
- With `cacheComponents`: `dynamic`, `revalidate`, `fetchCache`, `dynamicParams` and `runtime` segment exports are not supported; use `'use cache'` with `cacheLife` and `<Suspense>`.
- A `'use cache'` scope cannot read `cookies()` or `headers()`. Read outside and pass the value in; every value that changes the result must be an argument or captured variable.
- With `cacheComponents`, component state survives navigating away and back. Reset forms and dialogs explicitly.

React and TypeScript:

- Do not derive state in an effect; compute it during render.
- Call a `useActionState` dispatcher from an `action` prop or inside `startTransition`. A thrown error cancels the queued calls.
- Do not silence a type error with `any`, `as` or `!`. Parse untrusted data at the boundary.

## Stop and ask

- Turning `cacheComponents` on, or a major version upgrade.
- Making per-user data cacheable, or choosing how stale money or permission data may be.
- A new public route handler, or `allowedOrigins` changes.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `biome` or `eslint` after an edit, and `gitleaks` if installed. Authorization and data exposure are not checked for you.
