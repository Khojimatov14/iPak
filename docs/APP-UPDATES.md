# Application updates

iPak uses the official Tauri 2 updater, its mandatory signature verification and HTTPS. This signing key is separate from Apple's Developer ID and does not remove macOS Gatekeeper warnings.

The application checks once after startup without displaying a checking/status card. The native iPak menu also offers Settings and Check for Updates; manual checks give a short status notification. Only a reported new version reveals the top-right Update iPak action. No update, an unsupported installation or a failed background check leaves the header quiet; a failed check is never labeled “up to date”. The button downloads the update, then asks for explicit confirmation before installation closes the app. Later keeps the verified payload ready for this session. Installation is blocked while a package operation is active. Downloads are verified by the updater before installation. A failed user-initiated update leaves its action available to retry, and a failed restart can be retried without downloading again.

## Distribution

- macOS: signed `.app.tar.gz` per architecture, replacing the installed app bundle.
- Windows: signed current-user NSIS setup, installed in passive mode.
- Linux AppImage: signed AppImage replacement. DEB users update through their distribution package manager.
- Beta.1 users must replace their app once to obtain the updater. Installing from a DMG into Applications is required; do not run an update from a mounted read-only disk image.

App data lives outside the application bundle and is not removed by this updater. Always test migrations before release. OS file permissions, interrupted downloads, proxies and antivirus can still cause errors; a successful mocked flow does not prove real upgrades on every machine.

## Release workflow

1. Increment the version in package.json, both Rust package manifests and tauri.conf.json. Add matching release notes and update lockfiles.
2. Keep the public updater key in tauri.conf.json. The matching private key belongs only in the repository Actions secret `TAURI_SIGNING_PRIVATE_KEY`; optionally set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` for a protected key. Never commit private keys.
3. Run Desktop installers. It builds five installers, two macOS update archives and four signatures; missing files or checksums stop assembly. All files and latest.json are attached to a draft.
4. Review and publish the complete release. Publish desktop update feed then copies the public release manifest to `update-feed/stable.json` for stable releases and also to the legacy `beta.json` for beta clients. Beta prereleases update only `beta.json`. It validates the release/tag, all four platforms and their public asset URLs, and refuses a channel downgrade. The workflow can also be run manually with a published tag.
5. Stable clients read `https://raw.githubusercontent.com/Khojimatov14/iPak/update-feed/stable.json`; beta.2/beta.3 clients use the preserved `beta.json` endpoint. Before the first updater-enabled release is published, the endpoint may not exist; a manual check reports a check failure rather than claiming there are no updates.

Keep a secure independent backup of the original signing key. Losing it prevents existing app installations from trusting future updates. Rotate keys only with a planned migration while the old key is still available.

## macOS installer design

The bundle has no `licenseFile` installer prompt. MIT metadata and the bundled LICENSE remain. No claim that downloading constitutes a separate agreement is added.

The PNG background is generated from `scripts/dmg-background.swift` using AppKit. DMG icon positions and the 720×440 window are defined in tauri.conf.json. The release workflow builds the signed app and updater archive with Tauri, then creates the styled DMG separately. A layout failure should be fixed rather than silently publishing a plain DMG.

`node scripts/style-dmg.mjs <macOS-target>` creates this layout using the pinned Tauri create-dmg tool in `scripts/vendor/create-dmg` with explicit 156px icon canvases (approximately 144px visible artwork) and 13px labels. The installer workflow runs it before checksumming. For a local DMG build, run it after `pnpm tauri build --target <macOS-target> --bundles app`. The background has no white cards behind the icons. The arrow and icon positions share a centerline 240px from the top. `--preview` on the Swift generator renders a separate alignment proof with icons; those icons are never painted into the shipping background.

If macOS reports `Resource busy` while unmounting the styled installer image,
`scripts/dmg-unmount.mjs` gives create-dmg five attempts instead of three. The
first four use ordinary detach; only the final attempt uses force-detach on the
same temporary device that create-dmg mounted. Other error codes still fail
immediately, and a failed final detach still fails the build. No other mounted
volumes are enumerated or detached. An unfamiliar upstream helper is rejected
for review rather than patched silently.

Regenerate the artwork on macOS with:

```sh
swift scripts/dmg-background.swift src-tauri/assets/dmg-background.png
```

## Confirmation and installer handoff

The updater deliberately separates a verified download from application replacement:

1. Check metadata; no install or download happens automatically.
2. **Update iPak** downloads and verifies the update. Completion transitions to `ready` and asks for confirmation. The current process stays open. **Later** preserves the downloaded payload for the session. A metadata check cannot discard a ready payload.
3. **Install and restart iPak** is the only action that applies a ready update. Existing package work blocks confirmation. The app ends privileged sessions, flushes pending workspace writes and commits an `app_update_attempt` SQLite receipt before launching installation. If saving fails, the current process remains open.
4. Windows calls `Update.install({ restartAfterInstall: true })`. The Tauri updater starts NSIS and exits the current app. NSIS owns the subsequent restart. JavaScript must not independently relaunch the old Windows executable. macOS/AppImage install in place and then relaunch only after that same explicit user confirmation.
5. On the next launch, compare the actual compiled version with the receipt target using SemVer. A target/newer version clears the receipt. An older executable retains the receipt and shows a notice with its running version and a manual download option. Dismissing clears only the update receipt, not workspace data.

An installer handoff is not a successful-install result. Once Windows exits, the JavaScript caller cannot see a later installer failure. The receipt detects incomplete attempts when an older copy is reopened; it does not collect the external installer's exit code, Windows security events or file-lock diagnostics. Versions without the receipt cannot provide retrospective details about an earlier failed update. The report of beta.3 → 0.1.0 downloading, closing, and leaving beta.3 in place is consistent with a failed handoff/installation, but cannot identify the underlying installer failure without Windows evidence.

Tests cover confirmation/Later, no install before consent, package-work blocking, failed download/signature, flush failure, preserving the ready payload, Windows installer-owned restart, failed installer launch, retrying relaunch, durable failed-attempt detection, version comparison and receipt dismissal. Unit tests do not replace a real Windows upgrade test.
