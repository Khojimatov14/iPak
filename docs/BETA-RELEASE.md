# Desktop release procedure

The `Desktop installers` workflow builds macOS Intel DMG, Apple Silicon DMG, Windows x64 NSIS EXE, and Linux x64 DEB/AppImage. Source archives and old Go CLI releases are not desktop installers. The workflow filename retains its original `desktop-beta.yml` name for compatibility.

## Prepare a version

1. Set the same `X.Y.Z` version (or `X.Y.Z-beta.N` for a prerelease) in package.json, src-tauri/tauri.conf.json and both Cargo manifests, then update Cargo.lock.
2. Add `docs/releases/<version>.md` with changes, data compatibility, signing status and known limitations.
3. Push reviewed changes to main. Run the workflow manually, or push the matching `desktop-v<version>` tag. Use one trigger to avoid duplicate builds.
4. All four platform jobs must pass before draft assembly runs. The workflow never publishes automatically. Stable versions produce regular draft releases; beta versions produce draft prereleases.
5. Review the five installers, signed updater artifacts, SHA256SUMS.txt, latest.json, notes and exact source commit. Published releases cannot be overwritten by the build workflow.
6. Test relevant artifacts on real machines when available, then publish the draft as a separate deliberate action.

## Automatic updates

Updater artifacts are signed with the protected Tauri updater key. This is separate from OS publisher signing. Publication triggers `Publish desktop update feed`, which validates the published release and complete four-platform manifest before advancing metadata.

Stable releases update `stable.json` and the legacy `beta.json` on the `update-feed` branch. The legacy path lets beta.2/beta.3 users upgrade to stable. New stable clients read only `stable.json`. Beta releases update only `beta.json`; the version comparison rejects downgrades, including stable to an older beta of the same version. Beta.1 lacks an updater and needs a manual installation.

## Build details and boundaries

- Both macOS builds run on Intel macOS runners; Apple Silicon is cross-compiled with Rust/Clang. Architecture and ad-hoc bundle signatures are checked. This does not replace ARM hardware testing.
- macOS is not Apple Developer ID signed or notarized. Windows installers are not publisher signed. Disclose this in release notes; a stable version number does not change signing status.
- Windows uses a current-user NSIS installer; its WebView2 bootstrapper may require network access.
- Linux builds use Ubuntu 22.04. AppImage supports self-updates; DEB remains system-package-managed. Packaging does not guarantee every Linux distribution works.
- Build jobs have read-only repository access. Only draft assembly writes releases. Actions are pinned to full commit SHAs.
- Report links include version and generic OS/architecture only. Submitting a public issue is the user's choice. Project files, passwords and logs are not uploaded automatically.

iPak source, translations and documentation are MIT licensed; retain dependency notices.
