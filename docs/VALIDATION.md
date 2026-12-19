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

## Operation engine increment

- 11 Rust core tests, including isolated process lifecycle (install/update/remove),
  streamed stdout/stderr/nonzero exit, missing executable, single-operation lock,
  cancellation and descendant cancellation, bounded log retention.
- 11 frontend tests, including confirmation/error/disabled states, log rendering,
  cancellation, terminal status and exactly-once completion refresh notification.
- TypeScript/production build, strict core Clippy, rustfmt and native Tauri check.
- Managed-browser review: install/remove/update confirmations, disabled browser
  mutations, visible modal geometry, dark theme card text 17px/14px and no page
  horizontal overflow at the tested desktop viewport.

These are fixture-process and UI checks, not real package transactions or an
administrator/UAC acceptance test. Existing host packages were not changed.

## Administrator dialog increment

Local checks cover consent, use-once/remember behavior, saved reuse/delete,
failed authentication/no-save, unavailable keychain/no file fallback, cancellation
before spawn, and secret redaction across all byte split boundaries. The local
executor could not write the nonsecret test fixture to macOS Keychain; that native
round-trip is therefore not reported as locally passed. The ignored integration
check is included in CI with an isolated macOS test keychain and Linux Secret
Service session. It does not touch the real administrator credential entry.

No real user's login password is requested by tests, and host package managers
are not mutated. Actual sudo/PAM authentication with a user's password remains
an interactive platform acceptance check.

Verified remotely for commit `ceda2e8`: all eight jobs in
[Desktop CI](https://github.com/Khojimatov14/iPak/actions/runs/49989957498) passed.
This includes actual credential-store round-trips on Linux, Intel macOS and ARM
macOS, plus frontend unit/E2E checks and Rust/native checks across the platform
matrix. Native root-helper invocation without sudo was also checked locally and
rejected with exit code 77. Local totals: 17 core tests and 14 frontend tests;
OS-store integration is isolated in its own CI jobs.

## System-authorization session replacement

The password-entry/storage path above is historical and has been retired. Native
OS authorization now opens a peer-checked root broker session. Local checks:
16 core tests (one OS-store cleanup integration skipped), 13 frontend tests,
strict core Clippy, rustfmt, TypeScript/production build and Tauri compile check.
Broker tests cover repeated use, cancel, owner EOF, framing limits and interrupted
frame reads. `osacompile` accepted the native prompt without executing it.
Actual OS approval and real manager transactions are left for the user's manual
test; no user's password is entered by automated tests.

## Direct-action package workspace

Review/command/terminal UI has been removed. New checks cover exact manager/package
actions, update-only candidates, debounce/stale-result rejection, direct native
start with no modal, and product-facing progress summaries without terminal data.
The local read-only MacPorts integration test passed against the actual `ffmpeg`
catalog entry, featured entries and update check. No package was changed by that
test. See [workspace behavior](PACKAGE-WORKSPACE.md) for adapter limitations.

## English, Uzbek and community translations

The UI bundles English and Uzbek translations offline, including iPak's authored
preview package descriptions. Uzbek follows the Ö/Ğ/Ş/Ç alphabet adopted by law
ÖRQ-1184 (2026-10-21), effective 2027-04-22; it is enabled early by project choice.
External manager descriptions and OS-owned dialog controls keep their original language.

- `pnpm i18n:check`: required-language coverage, duplicate keys, metadata, placeholders,
  language-specific plural forms, plain text and unlocalized JSX/attributes.
- `pnpm test:translations`: malformed/duplicate entries, interpolation, partial languages
  and Arabic plural-category fixtures.
- Frontend unit tests cover language discovery/resolution, English fallback, plural
  counts, safe structured operation messages and live rerenders.
- Rust tests cover old preferences loading with `system` language, language persistence,
  shared native translations and escaped administrator explanations in both languages.
- Browser tests cover language persistence and compact layouts in both themes.

Local build, frontend unit tests, translation checks, Rust tests, Clippy and native
compilation passed. The local Playwright suite could not launch Chromium because this
session denies macOS MachPortRendezvous bootstrap access; its assertions were not run.
Manual Chrome checks verified live English/Uzbek switching, reload persistence,
light/dark settings and 1024px compact list rows without horizontal overflow.
Native password submission and real package changes are not part of this verification.

The rebuilt local macOS app was also opened and switched to Uzbek through native
Settings. The selection survived reopening. Its WebKit popup appearance was adjusted
to a 44px control so the language description and selector no longer overlap.
The local app bundle passed ad-hoc signature and x86_64 architecture verification.
The beta workflow retains both app and DMG outputs and supplies lipo's input before
`-verify_arch`; this corrects the locally reproduced argument-order failure.

## Stable translation IDs

All locale entries use stable namespaced IDs, including catalog descriptions, native
authorization descriptions, operation results, accessible labels and plural variants.
English wording is a value rather than a lookup key. TypeScript's TranslationKey
rejects sentence lookups and misspelled IDs at compile time; CI validates the naming
format, React calls and native Rust lookups. External manager descriptions are data
and are never passed to the translator.

Regression tests edit English wording while retaining a key and confirm the Uzbek
translation stays attached. They also check named-ID fallback, plural interpolation,
legacy sentence-key rejection and unchanged external metadata.
