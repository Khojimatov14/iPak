# iPak Desktop

A considered, local-first workspace for your package managers.

[Contribute](CONTRIBUTING.md) · [Add a manager](docs/ADDING-MANAGER.md) · [Add your language](docs/TRANSLATING.md) · [MIT license](LICENSE) · [Support iPak](https://github.com/sponsors/Khojimatov14)

**Tauri 2 · Rust · Tokio · React · TypeScript · Tailwind CSS · shadcn/ui · SQLite**

## Support iPak

[Sponsor iPak on GitHub](https://github.com/sponsors/Khojimatov14). Our first goal
is **$99 for the first year of Apple Developer Program membership**, so we can
sign and notarize macOS releases for Intel and Apple Silicon. Regional pricing
may vary. One-time contributions of $5, $10, $25, or a custom amount are welcome.
Funds beyond the membership cost support future renewals and project maintenance.
iPak remains free and open source; financial support is optional.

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

- In-app updates with signed downloads and progress; see [application updates](docs/APP-UPDATES.md).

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

- [Branch: archive/go-cli-2026-12-17](https://github.com/ipak-dev/iPak/tree/archive/go-cli-2026-12-17)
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
platform signing/notarization. The installer pipeline is documented below.

See [operations](docs/OPERATIONS.md), [architecture](docs/ARCHITECTURE.md), [roadmap](docs/ROADMAP.md),
and [validation](docs/VALIDATION.md).

### Pinned tools, project environments and manager updates

The star on every package, including list rows, saves it to the **Pinned** filter in Discover. The collection is independent of the current search and survives application restarts. Pin means a saved favorite; it does not freeze a package version. Inventory and available updates still determine its Install, Remove or Update action.

Use the **×** beside a project tab to disconnect it. This removes only its in-memory iPak registration, revokes future project access, and leaves every project file and environment untouched. Running operations must finish or be cancelled before disconnecting. Environment package checkboxes reveal **Remove selected**; up to 100 selected names are validated and uninstalled in one cancellable pip job. Individual Remove buttons remain available.

**Python environments** opens the operating system folder picker. iPak grants its Rust project service access to that selected canonical folder for the current application session. It detects `.venv` or `venv` using `pyvenv.cfg`; otherwise **Create .venv** uses an installed Python 3. Project selections remain available while navigating between screens, and must be selected again after restarting the app. Environment directories outside the project, including symlinked environments, are rejected.

Packages are listed and updated with that environment's Python and pip, without shell activation. Install accepts distribution names, not shell commands, URLs or pip flags. Python isolated mode and pip's virtual-environment requirement keep mutations scoped to the environment. `requirements*.txt` at the project root and `.txt` files under `requirements/` are discovered; **Install requirements** installs the chosen file. Standard pip requirements syntax, including nested includes and configured sources in the file, is processed by pip. Review the requirements of projects you choose. Existing environments need a working Python and pip; interrupted creation can leave a partial environment that must be repaired before retrying. iPak never deletes project environments or project files.

All environment mutations use the same single-operation queue, bottom progress card and process-tree cancellation as system packages. Cancelling stops future work; it does not roll back packages already changed. Python is needed only for Python environment features, not to build or launch iPak.

**Managers** checks stable official GitHub releases for MacPorts and Homebrew, and the native package catalog's update candidates for APT and WinGet (`Microsoft.AppInstaller`). **Update manager** appears only when a newer candidate is reported. MacPorts runs `selfupdate` (also refreshes its ports tree), Homebrew runs `update`, APT upgrades only `apt` and its required dependencies, and WinGet upgrades only App Installer. It never means upgrading all managed packages. APT/WinGet depend on their currently configured sources; this check does not silently refresh system repositories. Check failures are displayed rather than presented as “up to date”.

Project validation, fixed manager update arguments and frontend flows run in CI. A separate integration test creates a disposable real `.venv`, reads its pip inventory and installs an empty requirements fixture without downloading dependencies:

```sh
cargo test -p ipak-core --locked real_project_environment_round_trip -- --ignored
```

**Global pip** has its own Managers card and package workspace. It uses a detected base Python, ignoring virtual-environment interpreters in PATH. Global install/update/remove and pip self-updates share the application operation queue. Python isolated mode and `--no-user` prevent writes from silently falling back to a different scope; OS-managed Python protection is respected, without sudo or `--break-system-packages`. The global workspace displays its interpreter path and version. Project dependencies remain in Environments. Global pip packages are shown in this dedicated workspace rather than mixed into the operating-system manager inventory.

Manager release checks (including global pip) start once when iPak opens. The result, including any connection failure, remains cached for the application session. Navigating back to Managers does not repeat the request; **Check connections** explicitly refreshes it. Global pip's own Refresh action and completed global-package changes may refresh its package inventory.

Discover offers a broader selection of common tools from each supported manager's real catalog. Results, searches and pinned filters are paginated locally in groups of 12; changing a search or filter returns to the first page. Selection controls for environment package removal share the **Select visible packages** row.

### Desktop installers

**[Download the latest published iPak release](https://github.com/ipak-dev/iPak/releases)** — macOS Intel/Apple Silicon, Windows x64 and Linux x64.

Desktop release preparation is documented in [BETA-RELEASE.md](docs/BETA-RELEASE.md). Run **Actions → Desktop installers → Run workflow** to build both macOS DMGs, Windows x64 Setup, and Linux x64 DEB/AppImage. All build jobs must succeed before five verified installers and SHA-256 checksums are attached to a **draft release** (prerelease only for beta versions). Publication is a separate review step. The installers are not Apple-notarized or Windows publisher signed; see its release notes before downloading or sharing.

Use **Settings → Report a problem** (or its translated label) to open the public bug report form. Only the app version and generic platform are prefilled; logs and project data are not automatically sent.

### macOS: first launch with Open Anyway

The macOS build has an ad-hoc signature and has not been notarized by Apple. macOS may
show “Apple could not verify iPak is free of malware.” Before allowing it, confirm
you downloaded the matching Intel or Apple Silicon DMG from this repository's
[desktop release](https://github.com/ipak-dev/iPak/releases)
and compare its SHA-256 with the attached `SHA256SUMS.txt`.

1. In the DMG, copy **iPak** into **Applications**, then launch that copy.
2. If macOS blocks it, choose **Done** (`Готово`) to close the alert.
3. In **System Settings → Privacy & Security** (`Системные настройки → Конфиденциальность и безопасность`), find the iPak entry and choose **Open Anyway** (`Всё равно открыть`).
4. Authorize with your Mac's password or Touch ID if requested, then confirm **Open** (`Открыть`). This adds an exception for this app; subsequent launches normally use the usual app icon.

**Özbekça:** DMG içidagi iPakʼni **Applications** jildiga köçiring va oçing.
Ogohlantiriş çiqsa, **Done / Готово** ni bosing. **System Settings → Privacy & Security**
bölimida iPak uçun **Open Anyway / Всё равно открыть** ni tanlang. Tizim sörasa,
parol yoki Touch ID bilan tasdiqlang, söng **Open / Открыть** ni bosing.

Follow this only for a copy whose source you trust. If the message says the app
**will damage your computer**, is **damaged**, or a checksum differs, stop and
[report the problem](https://github.com/ipak-dev/iPak/issues/new?template=bug-report.yml).
On an organization-managed Mac, an administrator may restrict this option.
[Apple's opening instructions](https://support.apple.com/en-us/102445).

### Languages and contributions

Choose **Settings → Language** to switch immediately between English and **Özbekça**
(2026 alphabet: Ö, Ğ, Ş, Ç). The default follows the system language, with English fallback.
The preference stays on this device and survives restarts.

**Add a language by adding one JSON file.** No Rust/React edits, server, registration
list or local build are required. See [the browser-only translation guide](docs/TRANSLATING.md).
Translation keys are stable namespaced IDs (for example `catalog.zstd.description`);
changing English wording does not rename a key or disconnect other languages.
Translations ship offline with each app build. Package descriptions from external
manager catalogs keep their source language.

Code, translations and documentation are available under [MIT](LICENSE). Dependencies
and packages controlled by iPak retain their own licenses. See [CONTRIBUTING.md](CONTRIBUTING.md),
[community conduct](CODE_OF_CONDUCT.md) and [contributors](CONTRIBUTORS.md).

## Code signing policy

Windows publisher signing is being prepared; releases through 0.1.2 are unsigned.
See the [Code signing policy](docs/CODE-SIGNING.md), [privacy information](PRIVACY.md)
and [SignPath setup](docs/SIGNPATH-SETUP.md). Tauri updater signatures are separate
from Windows publisher signing.
