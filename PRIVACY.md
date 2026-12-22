# iPak privacy

The desktop app does not require an iPak account, send usage analytics, or operate an iPak cloud database. Preferences, connected-project information, cached package lists, pins and Activity history are stored locally. Disconnecting a project does not delete its files.

## Network requests

The app checks for its own updates automatically on launch using GitHub-hosted release metadata. If an update is downloaded, GitHub serves the platform-specific artifact. Package-manager connection and update checks can also make automatic requests to upstream release services and package registries, including GitHub, MacPorts and PyPI. Package searches and user-requested installations, removals and upgrades use the selected manager and its configured sources. Those services can receive the requested package names, version queries and ordinary connection metadata such as the device's public IP address. Managers may send additional metadata according to their own policies.

Microsoft Store source access is optional. Its consent screen describes Microsoft's terms and WinGet's transmission of the device's two-letter region. Declining keeps iPak on the community WinGet source.

Local project files and application logs are not automatically uploaded to iPak. Reporting an issue opens GitHub; review anything you choose to submit. Sponsor and documentation links open external services under their own privacy policies. GitHub-hosted downloads and release metadata are governed by [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

## Signing infrastructure

If SignPath signing is approved and configured, CI will send iPak build artifacts and release provenance to SignPath. This is a maintainer-side build operation, not desktop-user telemetry. It does not upload users' connected projects, package inventories or local Activity history.
