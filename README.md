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

## Current workspace

- Compact grid/list package cards with direct Install, Remove and real Update actions.
- Live manager catalog search for MacPorts, Homebrew formulae, APT and WinGet.
- Native installed inventory and manager-reported available updates, with visible
  errors for incomplete/unrecognized manager output.
- A premium bottom progress card with observed stages, elapsed time and cancellation.
  No command review, terminal/log view or fabricated progress percentage.
- Native OS authorization and process-bound administrator sessions for MacPorts/APT.
- SQLite appearance preferences and local pins; no cloud/account service.

See [package workspace behavior and adapter limits](docs/PACKAGE-WORKSPACE.md)
and [system authorization](docs/AUTHORIZATION.md).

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
