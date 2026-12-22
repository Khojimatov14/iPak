# SignPath application and setup

Status: preparation only. No SignPath account, approval, certificate or API token has been provisioned by this change. Existing release workflows are unchanged.

## Application information

- Project name: iPak
- Repository/homepage: https://github.com/ipak-dev/iPak
- Releases: https://github.com/ipak-dev/iPak/releases
- License: MIT
- Maintainer: Khojimatov14
- Signing policy: https://github.com/ipak-dev/iPak/blob/main/docs/CODE-SIGNING.md
- Privacy: https://github.com/ipak-dev/iPak/blob/main/PRIVACY.md
- Build system: GitHub Actions, GitHub-hosted Windows runner
- Application purpose: An open-source desktop workspace for managing installed package managers and Python virtual environments on Windows, macOS and Linux. Users can discover, install, remove and update packages through supported managers. Windows distribution uses a Tauri-built NSIS installer. We request signing for iPak's own Windows executable and installer, not for packages installed by third-party managers.

Publish the policy/privacy files before submitting their URLs. Submit through https://signpath.org/apply. The maintainer supplies a contact email, checks the application's factual answers, and personally accepts any service agreement. Acceptance is discretionary; a new project may need more established public reputation. Never invent downloads, team members or approvals.

## After approval

1. Enable MFA on GitHub and SignPath. Use Foundation-approved human approval and origin-verification settings.
2. Grant the SignPath GitHub App access only to this repository after reviewing its requested permissions. Configure the trusted GitHub build system in SignPath.
3. Obtain the actual organization ID, project slug, artifact configuration slugs and signing-policy slug. Store the API token in a GitHub Actions secret, never chat or source files.
4. Design artifact configurations from actual Windows samples with product/version restrictions. NSIS is not assumed to support signing nested binaries after packaging. The iPak executable must be signed before bundling; cover the project-owned uninstaller and final installer separately as needed. Do not sign third-party DLLs as iPak code.
5. Integrate the official SignPath action pinned to a reviewed commit. Signing artifacts must be uploaded to GitHub Actions first so SignPath can verify origin. Tauri's custom `signCommand` may be required for intermediate application/uninstaller signing; validate the complete sequence on Windows before enabling production signing.
6. Regenerate the Tauri updater `.sig` from the FINAL Authenticode-signed installer. Signing changes its bytes: the current unsigned installer's updater signature cannot be reused. Calculate checksums and update metadata afterwards.
7. Verify the installed executable, uninstaller and installer signatures/timestamps on Windows. Test install, uninstall and an in-app upgrade, then publish a new version. Preserve existing published assets and update keys.

No workflow should claim a signed release until signing is configured and verified. Neither signing approval nor Authenticode guarantees the absence of every SmartScreen, antivirus or enterprise-policy prompt.

References: [Foundation terms](https://signpath.org/terms), [GitHub integration](https://docs.signpath.io/trusted-build-systems/github), [artifact reference](https://docs.signpath.io/artifact-configuration/reference), [Tauri configuration](https://tauri.app/reference/config/).
