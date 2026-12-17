# Security boundary

The webview has no arbitrary shell, filesystem or process plugin. Native commands
accept a manager enum-equivalent identifier, a validated package identifier and
an action. Rust reconstructs executable arguments; callers cannot submit paths
or scripts. Only current-platform managers can be started. stdin is closed and
noninteractive flags prevent hidden password/confirmation prompts.

Operations run with the current user's privileges. APT/MacPorts use noninteractive
sudo and fail when administrator authorization is unavailable. No password is
collected, no sudo configuration is edited and no WinGet agreement is silently
accepted. Do not run the desktop app as root or grant it broad passwordless sudo.

The engine serializes mutations, bounds retained output and cancels process trees.
Cancellation is best effort and cannot roll back changes. Detached/elevated
installers may outlive their manager. See [operation semantics](docs/OPERATIONS.md).

Signed authorization helpers, durable recovery/audit logs, verified live metadata,
and platform signing/notarization remain distribution milestones. Report security
issues privately through GitHub security reporting when available.
