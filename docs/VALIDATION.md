# Validation

The legacy Go CLI was archived remotely before removing its active source tree.
The desktop rewrite is a new local-first product, not a GUI wrapper over the CLI.

Checks performed during implementation:

- Frontend TypeScript and production Vite build.
- Catalog filtering/source mapping unit tests.
- Rust core parser, plan validation, platform adapter and SQLite round-trip tests.
- Tauri desktop `cargo check`.
- Browser interaction checks for search/category/empty-state recovery, install-plan
  disclosure, settings persistence, inventory/navigation, activity, pinning/list view,
  and the minimum 1024px desktop breakpoint (no horizontal overflow).

Local environment limitations are recorded honestly:

- Headless Chromium cannot register Mach services inside the executor sandbox.
  Local browser UI testing uses the managed browser instead. Playwright tests are
  committed for an ordinary developer machine and Linux CI.
- Tauri CLI manifest file-watching can be blocked by sandbox FSEvents permissions.
  A direct Cargo custom-protocol build can verify/package the same native app
  without relying on a development file watcher.

Native Windows/Linux runtime behavior requires their platform CI/runtime checks;
this Mac does not establish universal distribution readiness by itself.
