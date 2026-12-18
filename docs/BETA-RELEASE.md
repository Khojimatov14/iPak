# Desktop beta release procedure

The `Desktop beta installers` workflow builds macOS Intel DMG, Apple Silicon DMG, Windows x64 NSIS EXE, and Linux x64 DEB/AppImage. Source archives and old Go CLI releases are not desktop installers.

## Prepare a version

1. Set the same `X.Y.Z-beta.N` version in package.json, src-tauri/tauri.conf.json and both Cargo package manifests, then update Cargo.lock.
2. Add `docs/releases/X.Y.Z-beta.N.md` with supported targets, signing status and known limitations.
3. Push reviewed changes to main. Run the workflow manually in Actions, or push its matching `desktop-vX.Y.Z-beta.N` tag.
4. All four platform jobs must pass before the draft assembly job runs. The workflow never publishes automatically.
5. Inspect the five installers, combined SHA256SUMS.txt, release notes and the exact source commit in the draft release. Published versions cannot be overwritten by the workflow.
6. Install and launch the relevant artifacts on real machines when available. Publish the draft prerelease as a separate deliberate action after review.

## Build details and boundaries

- Both macOS builds run on Intel macOS runners; Apple Silicon is cross-compiled with Rust/Clang. `lipo` verifies the target architecture and `codesign --verify --deep --strict` checks the ad-hoc bundle signature. This avoids relying on scarce hosted ARM runners for DMG assembly; it does not replace ARM hardware testing.
- Windows uses an unsigned, current-user NSIS installer; its WebView2 bootstrapper may require a network connection.
- Linux is built on Ubuntu 22.04 to keep the glibc baseline lower. Packaging does not guarantee every Linux distribution works.
- Build jobs receive read-only repository access. Only the final assembly job can write releases. Third-party actions are pinned to full commit SHAs.
- No Apple Developer certificate, notarization credential or Windows publisher certificate is configured for the first beta. The release body discloses this. Do not claim that the installers are Apple-notarized or publisher-verified.
- The first beta does not configure a self-updater. Future automatic updates require a separately protected signing key and a verified update flow.
- Report links contain the version and generic OS/architecture only. They open a public GitHub issue form; submitting it is the user's choice. No logs, passwords, usernames or project files are uploaded.

The workflow stores individual platform artifacts for 30 days. Release assets remain associated with the draft/published release separately. Signing identities, public release approval and the project's source license are separate owner decisions; this preparation does not select a new source license.
