---
name: go
description: Load when writing or changing Go (*.go, go.mod), especially goroutines, context, shutdown, handlers or newer language and library APIs. Skip for comment-only or generated-code changes.
---

# Go

## Answer before writing

- Which `go` version does `go.mod` declare? It decides which APIs and semantics apply.
- For each new goroutine: who stops it, who waits for it, and where does its error go?
- Which context bounds each blocking call, and may this work outlive the caller?
- How many goroutines can run at once, and what sets that limit?
- What happens to in-flight work when the process gets SIGTERM?

## Check

Context and goroutines:

- A request context is canceled when the handler returns. Work started from it dies then. `context.WithoutCancel` keeps the values but has no deadline and a nil `Done`, so add a timeout and make shutdown wait for the work.
- A channel send or receive in a goroutine needs a way out: select on `ctx.Done()`, or a buffer that fits every send. Early returns by the reader are the usual leak.
- `errgroup.WithContext` cancels its context on the first error and also when `Wait` returns. Do not use that context after `Wait`.
- `errgroup.Go` blocks when `SetLimit` is reached. Calling it from inside a goroutine of the same group can deadlock.
- The function given to `sync.WaitGroup.Go` (1.25) must not panic. It returns no error; use `errgroup` when errors matter.
- `context.AfterFunc`'s `stop` does not wait for a callback that already started.
- `ListenAndServe` returns `http.ErrServerClosed` as soon as `Shutdown` starts. `main` must wait for `Shutdown` itself to return, and `Shutdown` needs a fresh context, not the canceled signal context.

Version changes that are easy to get wrong:

- 1.22: each loop iteration has its own variable. Do not add `v := v`.
- 1.23: an unreferenced timer is collected, so `time.After` in a loop is no longer a leak.
- 1.25: `GOMAXPROCS` follows the cgroup CPU limit on Linux. Do not add a library for this.
- 1.26: `new(expr)` returns a pointer to that value. `errors.AsType[T](err)` replaces the `errors.As` variable dance. `httputil.ReverseProxy.Director` is deprecated: use `Rewrite`.
- 1.27: methods may declare their own type parameters (interface methods still may not). `encoding/json` runs on the v2 implementation and error text may differ, so never match on it.
- Use a newer API only if the `go` line in `go.mod` allows it. Do not raise that line just to use one.

Tests and diagnosis, when the task includes them:

- `testing/synctest` (1.25) gives goroutine tests a fake clock. Prefer it to sleeps.
- The `goroutineleak` pprof profile (1.27) finds goroutines blocked forever.

## Stop and ask

- Raising the `go` or `toolchain` line in `go.mod`, or adding a module dependency.
- Fire-and-forget work that must not be lost. It needs durable storage or a queue, which is a design choice.
- A concurrency limit or timeout that the code and config give no basis for.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `golangci-lint` after an edit, and `gitleaks` if installed. Ownership, lifetime and shutdown are not checked for you.
