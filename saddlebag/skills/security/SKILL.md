---
name: security
description: Load when handling outside input, building queries, commands, paths or URLs, taking uploads, using secrets, or adding or upgrading packages. Skip for changes with no input, secret or dependency. Access checks are in auth.
---

# Security

## Answer before writing
- Which values here can someone outside control, including stored data, webhooks, file names and third-party responses?
- Where does each one end up: query, shell, path, URL, markup, log?
- What is the largest input accepted, and where is that enforced?
- Which secrets does this use, where do they come from, and can they reach a client, log or error?
- Does this add or upgrade a package, and is it needed?

## Check
Secrets:
- No real secret in code, fixtures, examples, images or URLs. Variables that a web build exposes to the browser are public.
- A secret that was committed is compromised. Removing the line is not enough; tell the user to rotate it.
- A missing secret stops startup. No fallback default.

Packages:
- Confirm the exact name in the registry before installing; invented and look-alike names get registered by attackers.
- Check known advisories with the ecosystem's audit tool when the project has one. Commit the lockfile. Note install scripts.

Injection:
- SQL: parameters for values. Table names, column names and sort direction cannot be parameters: map them from an allow list. Check raw-query escapes in the ORM.
- Commands: pass an argument array with no shell. A value starting with `-` can still become an option: validate it, or put `--` before it where the program supports that.
- Webhooks: verify the signature over the raw body before parsing or acting.

SSRF, when the server fetches a URL it was given:
- Allow list hosts when possible. Otherwise allow only http and https, and reject loopback, private, link-local and metadata addresses, in IPv4 and IPv6, after DNS resolution.
- Check the address actually connected to, and again on every redirect.

Paths and files:
- Do not build paths from client file names; generate the name. If you must, resolve it and confirm it stays inside the base directory, including through symlinks.
- Archive entries can escape the target directory or expand enormously.
- Uploads: limit size while streaming, check type from content, not the extension or header, store outside anything executed, and do not serve user HTML or SVG from the application's origin.

Limits:
- Bound body size, array lengths, page size, nesting, decompressed size and image dimensions. Patterns with nested repetition can stall on crafted input.

## Stop and ask
- Before turning off a check, certificate verification or CSRF or CORS protection to make something work.
- When a secret is found in the repository or its history.
- Before adding a package with a known serious advisory or no maintenance.

## Checked by a hook
In a project with `.saddlebag.json`, saddlebag runs `gitleaks` after an edit, if it enables it and it is installed. It finds known secret patterns, not every secret, and none of the other items here.
