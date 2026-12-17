# Security boundary

The webview has no arbitrary shell, filesystem or process plugin. Native commands
accept a manager enum-equivalent identifier, a validated package identifier and
an action. Rust reconstructs executable arguments; callers cannot submit paths
or scripts. Only current-platform managers can be started. manager stdin is closed;
sudo receives authorization through a private pipe without a shell/terminal prompt.

APT/MacPorts use the administrator dialog and a fixed sudo/root-helper path.
Passwords are passed through stdin, never argv/environment/logs. Saving requires
explicit consent and uses the OS credential store only after operation success.
No sudo configuration is edited or agreement silently accepted. The privileged
branch validates fixed root-owned manager paths and never starts the GUI.
See [authorization boundaries and tests](docs/AUTHORIZATION.md).

The engine serializes mutations, bounds retained output and cancels process trees.
Cancellation is best effort and cannot roll back changes. Detached/elevated
installers may outlive their manager. See [operation semantics](docs/OPERATIONS.md).

Trusted signing/privilege review, durable recovery/audit logs, verified live metadata,
and platform signing/notarization remain distribution milestones. Report security
issues privately through GitHub security reporting when available.
