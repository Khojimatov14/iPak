# Local package operations

In the desktop app, click Install, Remove or Update directly on a package card.
Update appears only for manager-reported update candidates. A bottom progress card
shows observed stages, elapsed time and Cancel; no review or terminal panel is shown.
Browser preview never executes operations. See [package workspace](PACKAGE-WORKSPACE.md).

Only manager, package identifier, and action cross IPC. Rust reconstructs fixed
argument arrays, validates identifiers, checks the current OS and resolves the
manager executable locally. Plans and capabilities come from the [adapter registry](ADDING-MANAGER.md);
the operation engine and authorization helper share those plans. No arbitrary shell
script/path/arguments are accepted.

| Manager | Install | Remove | Update |
| --- | --- | --- | --- |
| Homebrew | `brew install --formula -- ID` | `brew uninstall --formula -- ID` | `brew upgrade --formula -- ID` |
| MacPorts | `port -N install ID` | `port -N uninstall ID` | `port -N upgrade ID` |
| APT | `apt-get -y --no-remove install -- ID` | `apt-get -y remove -- ID` | `apt-get -y --no-remove install --only-upgrade -- ID` |
| WinGet | `winget.exe install --id ID --exact --disable-interactivity` | `winget.exe uninstall --id ID --exact --disable-interactivity` | `winget.exe upgrade --id ID --exact --disable-interactivity` |

WinGet adds `--source winget` to package changes until the user explicitly accepts
Microsoft Store source terms. A manager self-update always keeps its explicit
community-source target. Global pip uses its isolated base Python interpreter and
never falls back to sudo, `--user`, or an OS-policy override.

One mutation runs at a time, even across multiple windows/IPC requests. The UI
polls native state every 500 ms. stdout/stderr are read in bounded chunks through
a bounded channel, with the last 1,200 chunks retained in memory (at most about
4.9 MB raw output). The product-facing IPC omits terminal output and exit codes; internal bounded
output is used only to classify progress stages and friendly errors. Progress is indeterminate; package managers do not provide a
consistent machine-readable percentage. UI activity stores bounded SQLite summaries;
logs belong to the latest operation and are not a durable audit database.

Cancellation sends TERM to the Unix process group, waits up to four seconds, then
kills remaining group members; Windows uses `taskkill /T /F`. Exiting during an
operation requests cancellation before exit. Detached/elevated installers may
escape normal process-tree termination. Cancellation is best effort, not rollback.
The inventory refreshes after success, failure, or cancellation. Interrupted APT or
MacPorts transactions may require repair using that manager's own tools.

## Privileges and interaction

Homebrew runs as the current user. MacPorts/APT request native OS authorization
and reuse a process-bound privileged helper until iPak closes or the administrator
session is ended in Settings. iPak never receives or stores a password. Cancellation
is performed inside that privileged helper. See [authorization](AUTHORIZATION.md)
for the peer-checked connection, supported manager locations and lifecycle.

WinGet owns installer/UAC behavior. Package/source agreements are not silently
accepted. If an agreement or interactive installer blocks a noninteractive request,
the manager fails with its log; review the relevant agreement directly in WinGet.

APT updates only the selected installed package, not the entire system. The app
does not run repository refresh, autoremove, purge, force, dependency-ignore flags,
manager bootstrap, or an automatic all-packages update. Dependency changes are
resolved by the underlying manager and disclosed in the confirmation panel.

## Verification

Core process tests execute isolated fixture subprocesses: install/update/remove
file lifecycle, streamed stdout/stderr, nonzero exit, missing binary, concurrency
exclusion, cancellation (including descendant effects), and bounded logs. UI tests
cover confirmation, errors, busy exclusion, live output/cancel and terminal state.
No real package on the developer's computer is installed or removed by these tests.
Live manager transactions and privilege/UAC behavior need platform integration
validation; a passing fixture test is not a claim that those were exercised.

Command references: [Homebrew](https://docs.brew.sh/Manpage),
[WinGet install](https://learn.microsoft.com/windows/package-manager/winget/install),
[WinGet uninstall](https://learn.microsoft.com/windows/package-manager/winget/uninstall),
[WinGet upgrade](https://learn.microsoft.com/windows/package-manager/winget/upgrade).
