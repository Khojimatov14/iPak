# Application updates

iPak uses the official Tauri 2 updater, its mandatory signature verification and HTTPS. This signing key is separate from Apple's Developer ID and does not remove macOS Gatekeeper warnings.

The application checks once after startup without displaying a checking/status card. The native iPak menu also offers Settings and Check for Updates; manual checks give a short status notification. Only a reported new version reveals the top-right Update iPak action. No update, an unsupported installation or a failed background check leaves the header quiet; a failed check is never labeled “up to date”. The button shows download progress and restart when needed. Installation is blocked while a package operation is active. Downloads are verified by the updater before installation. A failed user-initiated update leaves its action available to retry, and a failed restart can be retried without downloading again.

## Distribution

- macOS: signed `.app.tar.gz` per architecture, replacing the installed app bundle.
- Windows: signed current-user NSIS setup, installed in passive mode.
- Linux AppImage: signed AppImage replacement. DEB users update through their distribution package manager.
- Beta.1 users must replace their app once to obtain the updater. Installing from a DMG into Applications is required; do not run an update from a mounted read-only disk image.

App data lives outside the application bundle and is not removed by this updater. Always test migrations before release. OS file permissions, interrupted downloads, proxies and antivirus can still cause errors; a successful mocked flow does not prove real upgrades on every machine.

## Release workflow

1. Increment the version in package.json, both Rust package manifests and tauri.conf.json. Add matching release notes and update lockfiles.
2. Keep the public updater key in tauri.conf.json. The matching private key belongs only in the repository Actions secret `TAURI_SIGNING_PRIVATE_KEY`; optionally set `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` for a protected key. Never commit private keys.
3. Run Desktop beta installers. It builds five installers, two macOS update archives and four signatures; missing files or checksums stop assembly. All files and latest.json are attached to a draft.
4. Review and publish the complete beta. Publish desktop update feed then copies the public release manifest to `update-feed/beta.json`. It validates the release/tag, all four platforms and their public asset URLs, and refuses a channel downgrade. The workflow can also be run manually with a published tag.
5. The app reads `https://raw.githubusercontent.com/Khojimatov14/iPak/update-feed/beta.json`. Before the first updater-enabled release is published, the endpoint may not exist; a manual check reports a check failure rather than claiming there are no updates.

Keep a secure independent backup of the original signing key. Losing it prevents existing app installations from trusting future updates. Rotate keys only with a planned migration while the old key is still available.

## macOS installer design

The bundle has no `licenseFile` installer prompt. MIT metadata and the bundled LICENSE remain. No claim that downloading constitutes a separate agreement is added.

The PNG background is generated from `scripts/dmg-background.swift` using AppKit. DMG icon positions and the 720×440 window are defined in tauri.conf.json. `TAURI_BUNDLER_DMG_IGNORE_CI=true` is required in macOS release builds because normal CI mode skips the Finder layout and background. A layout failure should be fixed rather than silently publishing a plain DMG.

`node scripts/style-dmg.mjs <macOS-target>` reapplies this layout using Tauri's generated create-dmg tool with explicit 156px icon canvases (approximately 144px visible artwork) and 13px labels. The beta workflow runs it before checksumming. For a local DMG build, run it after `pnpm tauri build --target <macOS-target> --bundles app,dmg`. The background has no white cards behind the icons. The arrow and icon positions share a centerline 240px from the top. `--preview` on the Swift generator renders a separate alignment proof with icons; those icons are never painted into the shipping background.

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
