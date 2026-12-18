# Security boundary

Native operation requests contain only manager, package and action. The webview
has no generic shell/process/filesystem plugin. Rust validates identifiers and
constructs manager arguments. No password is requested by iPak, crosses its IPC,
or is stored in SQLite, files, logs, or its credential store.

macOS system authorization / Linux polkit launches an application-session root
broker. Its socket connection is bound to the GUI's kernel-verified UID/PID and
only accepts fixed package-manager actions. The GUI remains unprivileged. Window
close, application exit, owner disconnect and explicit session termination revoke
that connection and stop the broker. Cancellation runs inside the privileged
helper, is best effort for detached processes, and cannot roll back package changes.

Root-owned manager paths and bounded protocol frames are validated. Package data
does not enter shell source. No permanent service, sudoers change or OS cache
policy change is made. Legacy password storage supports deletion only.

The authorized GUI can submit supported package operations until the session ends.
Trusted signing/notarization, privilege review and durable operation recovery are
still distribution milestones. See [authorization](docs/AUTHORIZATION.md) and
[operation semantics](docs/OPERATIONS.md). Report security issues privately.
