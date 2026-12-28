---
name: swift
description: "Load when writing Swift for iOS or macOS: *.swift, Package.swift, async code, actors, Sendable errors, SwiftUI data flow. Skip for asset, copy or layout-only edits."
---

# Swift

## Answer before writing

- Which Swift language mode, deployment target and default actor isolation does this target use? Check `Package.swift` or the Xcode build settings; targets can differ.
- Is `NonisolatedNonsendingByDefault` (part of Xcode's Approachable Concurrency) on?
- Which actor owns each piece of mutable state this change touches?
- Who cancels each new task, and what happens to a result that arrives late?
- Does any of this block the main actor?

## Check

Isolation:

- With default isolation `MainActor` (`-default-isolation`, or `.defaultIsolation(MainActor.self)`), unannotated code is main-actor code. SwiftPM targets default to `nonisolated`.
- With `NonisolatedNonsendingByDefault`, a `nonisolated async` function runs on the caller's actor. Without it, it leaves the actor. Mark work that must run off the caller `@concurrent` (Swift 6.2); its arguments and results cross isolation.
- `async` alone does not move CPU work or blocking I/O off the main actor.
- Actors are reentrant. State checked before an `await` may have changed after it. Re-check, or store the in-flight `Task` so callers share it.
- Never block a cooperative thread with a semaphore, `DispatchGroup.wait` or a sync wait on async work.
- Do not silence diagnostics with `@unchecked Sendable`, `nonisolated(unsafe)`, `@preconcurrency` or `Task.detached`. Fix ownership, or write down the lock that makes it safe.
- `MainActor.assumeIsolated` traps when not on the main actor. It asserts; it does not hop.
- `isolated deinit` (6.2) lets an isolated class clean up its own state in `deinit`.

Tasks and cancellation:

- `Task {}` inherits the actor; `Task.detached` does not, and also drops priority and task-locals.
- Cancellation is cooperative. Check it in loops, and do not show `CancellationError` to the user.
- In SwiftUI use `.task` or `.task(id:)` so work is canceled with the view. A `Task {}` in `onAppear` or a button is not.
- A stored task that captures `self` strongly and loops keeps `self` alive, so canceling in `deinit` never runs.
- A continuation must resume exactly once on every path, including errors and cancellation.
- `withTaskCancellationShield` (6.4) is for cleanup that must finish. It needs the new runtime, so check the deployment target.

SwiftUI:

- For `@Observable` models use `@State` in the owner and `@Bindable` for bindings, not `@StateObject` or `@ObservedObject`. Keep the older pattern where the deployment target or the codebase requires it.
- Guard newer APIs with `if #available`.

## Stop and ask

- Raising the deployment target or language mode, or changing default isolation or upcoming features.
- Adding a package dependency, entitlement or permission prompt.
- Changing persisted model schemas: installed apps hold old data.

## Checked by a hook

In a project with `.saddlebag.json`, saddlebag runs the project's `swiftlint` after an edit, and `gitleaks` if installed. It does not check isolation; only the compiler does.
