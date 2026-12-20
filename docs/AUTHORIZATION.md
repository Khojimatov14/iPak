# System authorization and application sessions

APT/MacPorts use the operating system's authentication UI. iPak has no password
field, password IPC argument, password validation, or password save/reuse API.
The UI explains the session lifetime before the user confirms an operation.

macOS calls the system's AppleScript `do shell script … with administrator
privileges` through `/usr/bin/osascript`, with the prompt:

> iPak administrator huquqlarini talab qiladigan o‘zgarishlarni kiritmoqchi.
> Bunga ruxsat berish uchun parolingizni kiriting.

The OS owns this dialog and its credential policy. Linux uses `/usr/bin/pkexec`
with a desktop polkit authentication agent; the system owns the wording there.
Windows WinGet continues to own its UAC behavior. Windows session caching is not
implemented by this Unix broker.

After approval, a narrowly scoped root broker remains connected to this exact
iPak process. Subsequent APT/MacPorts operations reuse that connection, rather
than reusing a password or extending sudo timestamps. Permission ends when:

- iPak prepares to install an application update and revokes its session;
- the iPak window/application closes;
- the owning GUI process crashes or its connection disappears.

Closing the window cancels active work, closes the broker connection and exits.
Cancellation is handled inside the root broker so it can signal the privileged
manager's process group. Partial package changes are not rolled back. A broken
session is not silently retried: the UI reports the failure so package state can
be inspected before a new authorized attempt. The OS may independently retain its
own authentication cache; iPak neither stores credentials nor changes global OS
credential-cache policy.

## Process and protocol boundary

The GUI creates a random private `/tmp/ipak-admin-*` directory (0700) and Unix
socket (0600). The OS-authorized broker connects back. The GUI requires a root
peer; the broker verifies the connecting GUI's exact UID and PID through kernel
peer credentials (`getpeereid`/`LOCAL_PEERPID` on macOS, `SO_PEERCRED` on Linux).
The broker requires effective UID 0 and checks directory ownership/permissions.
There is one connection and no reconnecting public root service. EOF on that
connection stops active work and terminates the broker.

Bounded JSON frames accept only Run(manager, action, package), Cancel and Shutdown.
There is no arbitrary executable/argument/script field. Cancellation-safe framing
retains partial control messages across concurrent log reads. The helper validates
the package/action again, chooses only `/opt/local/bin/port` or `/usr/bin/apt-get`,
and requires canonical executable paths/ancestors to be root-owned without
non-root write permissions. Manager stdin is `/dev/null` and the environment is
rebuilt from fixed values. Native authorization's launch command contains only
quoted application/socket paths and numeric process identifiers; package input
never enters AppleScript or shell source. Authentication failures/timeouts leave
no accepted session.

The GUI remains unprivileged. The helper does not install a daemon, edit sudoers,
change authentication databases, or enable blanket passwordless sudo. Trusted
signing/notarization and independent privilege review remain required before
public distribution; a compromised owning GUI could submit allowed package
operations for the lifetime of its authorized session.

## Legacy credentials

The former in-app password flow is retired. Passwords saved by older versions are
never read or used. The former credential and session controls are no longer
shown in Settings. This interface change does not delete saved credentials.
The internal cleanup API can only delete the old
`io.github.khojimatov14.ipak.administrator` entry; native
store test fixtures may write/read a unique dummy entry for cleanup verification.

## Verification

Tests cover peer PID identification, repeated operations on one connection,
nonzero exits and streamed output, privileged cancellation, owner disconnect,
bounded/cancellation-safe partial frames, disallowed managers/identifiers, quoting
of native launch paths, and UI absence of password input. The macOS prompt script
is compiled with `osacompile` without executing an elevated action.

Automated tests use isolated subprocesses, not a user's administrator password.
OS approval/denial and real package installation still require an interactive
acceptance test on the target desktop. Linux also requires a functioning polkit
agent; headless sudo access alone is not a replacement for that system UI.

Implementation references: [UniGetUI's process-bound cache management](https://github.com/Devolutions/UniGetUI/blob/main/src/UniGetUI.Core.Tools/Tools.cs),
[Apple command-line scripting](https://developer.apple.com/library/archive/documentation/LanguagesUtilities/Conceptual/MacAutomationScriptingGuide/CallCommandLineUtilities.html).
UniGetUI's Windows elevator cache inspired the lifecycle; iPak's Unix broker and
protocol are its own implementation.
