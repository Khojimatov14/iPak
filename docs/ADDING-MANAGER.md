# Add a package-manager adapter

All built-in managers implement `Adapter` in `crates/ipak-core/src/managers/`. Homebrew, MacPorts, APT, WinGet and global pip use the same registry. The system catalog, dashboard, operation engine, administrator helper and manager-update checker consume that registry; they do not maintain their own manager switches.

Start with `homebrew.rs` or `apt.rs` as a complete example, and `tests.rs` for fixture-based tests. You do not need the new manager or every target operating system installed to contribute parser and command-plan tests.

## Files to change

1. Add one adapter file under `managers/` implementing `Adapter`.
2. Declare that module and add its instance to the `ADAPTERS` array in `managers/mod.rs`.
3. Add meaningful contract/fixture tests in `managers/tests.rs`, or focused tests beside a large parser. Update supported-platform documentation.

A standard system manager requires no new Tauri command, frontend manager switch, SQLite namespace, operation runner or installer-link allowlist. Registering it supplies the dashboard name, capabilities and official installation URL. Browser-only sample data is a fixture, not the native registry; update it only if a browser demonstration of the new manager is useful.

## Adapter responsibilities

- `metadata`: stable manager ID, display name, executable name, supported OS names (`macos`, `windows`, `linux`), official HTTPS installation URL, capabilities and scope.
- `version_args`, `inventory_command`, `parse_inventory`: version detection and installed-package parsing. APT uses `dpkg-query` for inventory even though operations use `apt-get`.
- `search_commands`, `parse_search`: fixed read plans and parsers for search/popular packages. Keep package IDs and reported versions unchanged. WinGet batches featured queries with bounded parallelism; partial success is an explicit adapter policy.
- `updates_command`, `parse_updates`: only manager-reported installed and available versions. Do not invent an available version when parsing fails.
- `plan`: fixed argument vectors for install/remove/update/self-update. The registry validates identifiers and checks capabilities first; validate action-specific restrictions too. A self-update must target the manager itself, not an arbitrary package.
- `self_update`: an optional GitHub release repository, official version-file mirrors with an adapter-owned parser, or manager-package identity used by the shared version checker.
- `privileged_executable`: only for elevated adapters, a fixed root-owned absolute executable. The existing helper rechecks the platform, plan and ownership/write permissions of the path and its ancestors. Never use PATH or a renderer-provided path for elevated execution.
- `environment`: optional declarative environment values and exclusions. Global pip removes inherited Python/pip configuration using this policy. Adapters do not configure or launch mutation processes themselves.

`Capabilities` controls both native action validation and frontend buttons. Use false for unsupported operations. Old cached dashboards without these optional frontend fields retain the existing behavior until refreshed.

`Scope::System` managers contribute to the shared installed/update views. `Scope::GlobalPython` preserves pip's dedicated interpreter workspace and excludes it from the system package catalog. New language/project environments may need their own typed workspace APIs; they are not automatically provided by registering a system adapter. Keep chosen-project grants and environment paths inside `Projects`, not arbitrary operation requests.

## Shared runtime and state

Read commands are Rust-owned `ReadCommand` values, not shell scripts. The shared `ReadRunner` bounds output, deadlines, stdin and process lifetime, and retains console-free Windows execution. Declare unusual success/empty exit codes in `ReadPolicy` only when the manager documents them. All other unsuccessful exits remain errors. Prefer a stable structured output mode when the manager supplies one; reject unsupported formats rather than guessing installed state.

Only `Engine` executes mutations and owns the single-operation queue, logs, process-tree cancellation and authorization sessions. An adapter cannot bypass the queue through a new Tauri command. MS Store consent remains explicit: normal WinGet plans never accept agreements automatically.

Keep existing identities (`manager:package`), SQLite formats and stable translation IDs. Package snapshots remain visible during refresh; a failed scan must not become an authoritative empty inventory. A real empty result must clear stale entries. Do not add another cache in an adapter: the shared catalog service and SQLite snapshot layer already own caching.

## Tests and checks

The `ReadRunner` interface permits recorded responses and failures without running a manager. Existing fixtures exercise the same detector/search/update orchestration as production. Include:

- representative inventory/search/update output, version/architecture preservation and empty results;
- malformed and unsupported output, failed reads and partial searches where supported;
- exact important command boundaries, unsupported actions and invalid identifiers;
- privilege requirements, source/consent handling and environment scope;
- cancellation/output/deadline behavior through the shared runtime when changing it.

```sh
cargo test -p ipak-core --locked managers::
cargo test -p ipak-core --locked
cargo fmt --all -- --check
cargo clippy -p ipak-core --all-targets --locked -- -D warnings
pnpm check
```

Native-shell changes also require `cargo check -p ipak-desktop --locked` and the platform Tauri prerequisites. CI tests the supported OS matrix. Report which real machines you checked; a mocked command plan is not proof of a real installation. Tests must not install/remove system packages or accept OS/source agreements. Opt-in integration tests use disposable environments or read-only scans.

## Manager version checks

Self-version checks read the manager version and its declared release source directly; they do not rescan every installed package. MacPorts declares the official `config/RELEASE_URL` feed and MacPorts mirrors, matching the sources documented by MacPorts itself. Its parser accepts only a stable release URL for the expected repository. It does not use the rate-limited GitHub releases API or infer stable versions from prerelease tags.

The shared release reader bounds response size and request time, verifies HTTPS normally, and returns typed failure categories. The UI translates only allowlisted codes; HTTP responses, status numbers, URLs, system paths and exception messages are never displayed as manager-check errors. A failed check leaves update availability unknown, not falsely up to date. Successful release checks do not run selfupdate or install anything.
