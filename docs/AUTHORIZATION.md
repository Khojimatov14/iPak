# Administrator authorization

APT and MacPorts operations open an in-app administrator section before confirmation.
The disclosure precedes the password field. It explains where a saved password lives,
that saving is optional/off by default, that OS configuration controls protection,
and that an unlocked/compromised account or app can expose credentials. This is an
iPak dialog, not an OS system-password dialog. Windows WinGet keeps its own UAC flow.

- **Use once:** enter the current user's login password; leave saving unchecked.
- **Remember:** explicitly agree to OS credential storage. Save is attempted only
  after a successful operation. Wrong-password, failed and cancelled jobs do not save.
- **Use saved:** explicitly select the saved credential for this operation. Rust
  retrieves it; the plaintext is never returned to the webview.
- **Forget:** delete iPak's administrator entry from the OS store. In-flight jobs
  already holding a credential are not revoked by deletion.

macOS uses Keychain (`apple-native`). Linux uses a running, unlocked Secret Service
(e.g. GNOME Keyring/KWallet providing that protocol), with encrypted DBus transport
(`async-secret-service`, `tokio`, `crypto-rust`). Saved credential encryption at rest
belongs to the OS store and its unlock/configuration policy; iPak does not invent a
cipher/key stored beside a password file. A missing or locked service fails visibly;
there is no plaintext-file, SQLite, localStorage or mock-store production fallback.

The credential service is `io.github.khojimatov14.ipak.administrator`, account
`local-administrator`, scoped by the current OS user's credential store. No API
returns a saved secret. Credentials are separate from OperationRequest, snapshots,
activity, copied logs, plans, argv and environment. New password input crosses local
Tauri IPC once; it is cleared on submit/close/request changes. Rust uses zeroizing
secret buffers and bounded streaming redaction (including split chunks). JavaScript,
IPC, allocator/library copies, OS internals and process memory cannot be guaranteed
free of transient plaintext; encryption does not remove the need for plaintext use.

## Privileged execution

Only APT on Linux and MacPorts on macOS accept authorization. Native code constructs
`/usr/bin/sudo -S -k -p '' -- <current executable> --ipak-privileged-operation
<manager> <action> <identifier>`. The password goes through a private stdin pipe,
then the pipe is closed. No shell is involved. The privileged branch starts before
Tauri, requires effective UID 0, validates the action/identifier again, and chooses
only `/usr/bin/apt-get` or `/opt/local/bin/port`. Canonical manager paths and all
ancestors must be root owned without group/world write permission. It clears the
manager environment and redirects manager stdin to `/dev/null`, including NOPASSWD
cases where sudo does not consume the submitted password. The entire GUI is never
started as root by this flow, and sudoers is never edited.

The full sudo process runs under the operation engine: live stderr/stdout, bounded
logs, single mutation lock and cancel controls remain available. Failed authentication
finishes with a visible manager error; the user can retry with another password.
No automatic retry or saved-password overwrite occurs on failure. PAM policies
requiring TTY, MFA or root/target passwords rather than the current login password
may reject this password flow; the app does not bypass those policies. Cancellation
remains best effort, particularly across root processes, and is not rollback.

Public distribution still needs trusted platform signing/notarization and privilege
review. Replacing a user-writable application or compromising the webview/account
is outside what password encryption alone can prevent.

## Tests

Unit/process tests use dummy credentials and fake stores, covering consent, input
validation, failed login/no-save, successful save, saved reuse/delete, unavailable
store/no fallback, cancellation before manager spawn, snapshot redaction and every
split boundary of streamed-secret redaction. UI tests cover disclosure, unchecked
saving, explicit consent, reuse, deletion, empty-input rejection and clearing input.

`cargo test -p ipak-core --locked os_credential_store_round_trip -- --ignored`
performs an actual OS-store write/read/delete using a unique test service and a
nonsecret fixture. CI runs it in a temporary macOS Keychain and a Linux Secret
Service session; it never uses the user's saved administrator entry. Ordinary unit
tests skip OS-store integration so they cannot modify real credentials. Live sudo
password/PAM behavior is separate from fake-process tests; no real user password is
requested or real host package mutation performed by the local automated tests.

References: [sudo](https://www.man7.org/linux/man-pages/man8/sudo.8.html),
[keyring backend and encryption features](https://docs.rs/keyring/3.6.3/keyring/).
