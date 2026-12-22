# Code signing policy

## Current status

Windows releases through 0.1.2 are not Authenticode signed. SignPath Foundation signing is being prepared; application acceptance, certificate access and a signed release have not yet been obtained. Tauri updater signatures already protect update artifacts and are separate from Windows publisher signatures.

## Responsibility and scope

Project: [iPak](https://github.com/ipak-dev/iPak). Maintainer, author, reviewer and proposed signing approver: [Khojimatov14](https://github.com/Khojimatov14). External contributions require maintainer review. Signing authority is limited to iPak-owned Windows binaries built from this repository on GitHub-hosted runners. Package-manager packages, third-party installers, system tools and redistributed Microsoft components must not be signed as iPak binaries.

Before enabling signing, the maintainer must enable MFA for GitHub and SignPath, configure origin verification and establish the approved release policy. A human approver reviews each production signing request. No signing token is exposed to pull requests or included in the app.

## Release process

Require successful checks on the release commit. Sign the application executable before packaging; handle the NSIS uninstaller through the approved signing configuration, then sign the completed installer. Validate Authenticode signatures and timestamps on Windows. Only after the final installer bytes are fixed, create its Tauri updater signature and SHA-256 checksums, then assemble the update manifest. Failed signing must not fall back to an unsigned production artifact.

Published release tags and assets are immutable. Signing will start in a new release; previously published 0.1.2 artifacts will not be replaced.

## Privacy and attribution

See [Privacy](../PRIVACY.md) for automatic network requests and third-party services. No usage analytics are added for signing.

If Foundation sponsorship is approved and enabled, add the required attribution to the project home page and release/download pages: “Free code signing provided by SignPath.io, certificate by SignPath Foundation.” This is planned attribution, not a claim of current sponsorship.

References: [Foundation conditions](https://signpath.org/terms), [GitHub integration](https://docs.signpath.io/trusted-build-systems/github).
