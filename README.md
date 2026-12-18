# iPak Desktop

A considered, local-first workspace for your package managers.

**Tauri 2 · Rust · Tokio · React · TypeScript · Tailwind CSS · shadcn/ui · SQLite**

## Start

Prerequisites: Node.js 24 LTS, pnpm 11, the Rust toolchain in `rust-toolchain.toml`,
and [Tauri's native platform prerequisites](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install --frozen-lockfile
pnpm tauri dev
```

Browser design preview:

```sh
pnpm dev
```

The browser preview is explicitly labeled and uses sample inventory. The desktop
app reads actual local managers; it never substitutes sample data for a failed scan.

## Current foundation

- Premium Midnight/Daylight workspace, search, category filters, pinned tools,
  grid/list layout, package review drawer, settings and session activity.
- Native read-only detection for Homebrew/MacPorts, WinGet and APT.
- Installed inventory for Homebrew formulae, active MacPorts ports and installed
  dpkg packages. WinGet detection works; structured WinGet inventory is pending.
- SQLite-backed preferences in the OS-standard application data directory.
- Confirmed native install/remove/update jobs with live stdout/stderr, cancellation,
  bounded logs, single-operation exclusion and inventory refresh.
- MacPorts/APT native OS authorization and a process-bound administrator session.
  No password input or storage in iPak. See [authorization](docs/AUTHORIZATION.md).
- A curated starter catalog, not a live universal package/version registry.
- No cloud service, account, telemetry, Python service, or Go runtime.

The old CLI and its release remain archived:

- [Branch: archive/go-cli-2026-12-17](https://github.com/Khojimatov14/iPak/tree/archive/go-cli-2026-12-17)
- Tag: `archive-go-cli-2026-12-17`

Historical CLI releases are separate from this desktop rewrite; they are not GUI installers.

## Verify

```sh
pnpm build
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
cargo test -p ipak-core --locked
cargo clippy -p ipak-core --all-targets --locked -- -D warnings
cargo check -p ipak-desktop --locked
```

## Build

```sh
pnpm tauri build
```

Development builds use ad-hoc signing on macOS. Public distribution will require
platform signing/notarization and a dedicated desktop release pipeline.

See [operations](docs/OPERATIONS.md), [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md),
and [validation](docs/VALIDATION.md).
