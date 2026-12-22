# Pinned Tauri DMG helper

Source: tauri-apps/tauri, tag `tauri-cli-v2.13.1`, commit `e8a798648533627cda58889c09ec970a47e56dc8`.

Files copied unchanged from `crates/tauri-bundler/src/bundle/macos/dmg/`:
- `bundle_dmg` → `bundle_dmg.sh`
- `template.applescript` → `support/template.applescript`

The upstream MIT license is retained. EULA resources are intentionally not included because iPak does not display an EULA during mounting.

Tauri builds only the app/updater archive. `style-dmg.mjs` creates the DMG once using this pinned helper, applying `resilientDmgScript` before any mounting. The final DMG is verified with `hdiutil verify`. This avoids an initial unpatched DMG build that could fail before the resilient step ran. The helper retries only its own mounted device, and force-detaches only on its final busy-device attempt.

On upstream updates, review both source files and rerun the helper tests. Never silently patch an unrecognized helper.
