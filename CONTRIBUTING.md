# Contributing to iPak

Welcome! You can help by translating, reporting a reproducible problem, improving
accessibility, writing documentation, or contributing code.

**Translate without installing anything:** [Add your language](docs/TRANSLATING.md).
**Özbekça qisqa yöl-yöriq:** [Tarjima qöşiş](docs/TRANSLATING.md#özbekça).

## First contribution

1. Look for an open issue labeled `good first issue`, `help wanted`, or `translation`,
   or open an issue describing what you would like to change. Labels may be added as
   work becomes available; you do not need to wait for one to make a translation.
2. Fork the repository and create a branch for one focused change.
3. Follow the setup below for code changes. Translation-only changes need no local setup.
4. Open a pull request against `main` with the problem, resulting behavior and checks.
   Screenshots help for visible changes; include both light and dark themes when relevant.
5. Respond to review feedback. A maintainer reviews and merges contributions after checks.

You do not need to buy a signing certificate, have all three operating systems, or
install real packages to contribute. Tell us which platforms you could verify.
Never publish credentials, private paths, project files or unreviewed logs in issues.

## Local development

For interface work, install Node.js 24 and pnpm 11. The browser preview does not
require Rust, Tauri, a package manager or administrator access.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The browser preview uses sample packages and cannot install or remove system packages.
For native integration, additionally install the Rust toolchain selected by
`rust-toolchain.toml` and [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/),
then run `pnpm tauri dev`. Core adapter/parser tests can run with Rust without building
the desktop WebView.

```sh
pnpm check
pnpm exec playwright install chromium
pnpm test:e2e
cargo fmt --all -- --check
cargo test -p ipak-core --locked
cargo clippy -p ipak-core --all-targets --locked -- -D warnings
cargo check -p ipak-desktop --locked
```

CI runs platform checks. Translation checks produce readable file/key errors.
A failed check is something to fix together, not a reason to avoid contributing.
For ordinary translation changes, `pnpm i18n:check` and `pnpm test:translations`
are sufficient local checks; the broader checks run in CI.

## Project map

- `src/components/`, `src/App.tsx`: React interface.
- `src/locales/`: bundled, offline translations; a new JSON file is discovered automatically.
- `src/lib/i18n.ts`: language resolution, fallback and operation message codes.
- `crates/ipak-core/src/managers/`: the adapter contract, registry and five built-in adapters.
- `crates/ipak-core/`: shared operations, persistence and scoped Python projects.
- `src-tauri/`: fixed native commands, folder picker and desktop integration.
- `scripts/`: contributor tools, translation and installer verification.
- `docs/`: behavior, architecture and distribution details.

## Add a package manager

Follow [Adding a manager](docs/ADDING-MANAGER.md). A standard system adapter is one
module and one registry entry, with recorded-output tests. Its metadata supplies
capabilities, OS support, names and installation links; do not add new manager
switches in the engine, dashboard, catalog service or UI. Use the common read
runtime and mutation engine instead of starting extra processes or caches.

## Code expectations

Keep commands and their arguments validated in Rust. Never introduce arbitrary shell
execution, password storage, privilege-policy overrides or fixture tests that change
real system packages. Keep Python mutations scoped to the chosen interpreter/project.
Use disposable fixtures when testing mutations; native authorization is a manual test.

Give every new interface message a stable namespaced ID based on its purpose, for
example `packages.actions.installLabel` or `catalog.zstd.description`. Add that same ID
to `en.json` and `uz.json`, then call `t('catalog.zstd.description')` at render time.
English sentences must never be keys. Edit values when changing wording; keep IDs stable.
Only retire or rename an ID deliberately with all code and locale references updated.

`TranslationKey` is derived from English IDs, so unknown/misspelled lookups fail the
TypeScript build. CI also rejects sentence keys and checks native Rust description IDs.
Use explicit `descriptionKey` fields for app-authored package descriptions; display
external manager text directly rather than passing it to `t()`. Store keys or domain IDs
for deferred UI messages and translate them when rendered. Keep domain identifiers
independent of translated labels. Do not concatenate sentences
or translate package identifiers, versions, paths or untrusted manager output. Use
placeholders for values and plural forms for counts. Add meaningful behavior tests.

Please preserve dependency copyright and license notices. Contributions, including
translations and documentation, are submitted under this repository's [MIT license](LICENSE).
There is no additional CLA or mandatory sign-off process. Credit other authors and do
not contribute material you do not have permission to share.

## Community

Follow the [Code of Conduct](CODE_OF_CONDUCT.md). Be specific, constructive and patient
with people using a second language. [Contributors](CONTRIBUTORS.md) can opt into public credit.

For offline package marks and exact manager aliases, see [Package icons](docs/PACKAGE-ICONS.md).
