# Local package operations

In the desktop app, select a package, review **Install**, **Update**, or **Remove**,
and confirm. Installed inventory has direct Update/Remove review buttons. The
catalog also exposes these actions when inventory is unavailable (including
WinGet); the manager reports if a target is not installed. Browser preview never
executes operations.

Only manager, package identifier, and action cross IPC. Rust reconstructs fixed
argument arrays, validates identifiers, checks the current OS and resolves the
manager executable locally. No arbitrary shell script/path/arguments are accepted.

| Manager | Install | Remove | Update |
| --- | --- | --- | --- |
| Homebrew | `brew install --formula -- ID` | `brew uninstall --formula -- ID` | `brew upgrade --formula -- ID` |
| MacPorts | `port -N install ID` | `port -N uninstall ID` | `port -N upgrade ID` |
| APT | `apt-get -y --no-remove install -- ID` | `apt-get -y remove -- ID` | `apt-get -y --no-remove install --only-upgrade -- ID` |
| WinGet | `winget.exe install --id ID --exact --disable-interactivity` | `winget.exe uninstall --id ID --exact --disable-interactivity` | `winget.exe upgrade --id ID --exact --disable-interactivity` |

One mutation runs at a time, even across multiple windows/IPC requests. The UI
polls native state every 500 ms. stdout/stderr are read in bounded chunks through
a bounded channel, with the last 1,200 chunks retained in memory (at most about
4.9 MB raw output). The panel includes copy logs, follow output, exit code, and
terminal status. Progress is indeterminate; package managers do not provide a
consistent machine-readable percentage. UI activity stores session summaries;
logs belong to the latest operation and are not a durable audit database.

Cancellation sends TERM to the Unix process group, waits up to four seconds, then
kills remaining group members; Windows uses `taskkill /T /F`. Exiting during an
operation requests cancellation before exit. Detached/elevated installers may
escape normal process-tree termination. Cancellation is best effort, not rollback.
The inventory refreshes after success, failure, or cancellation. Interrupted APT or
MacPorts transactions may require repair using that manager's own tools.

## Privileges and interaction

Homebrew runs as the current user. MacPorts/APT are wrapped with `sudo -n --`.
This deliberately does not prompt for or store passwords, edit sudoers, or run the
whole application as root. An already authorized administrator environment is
required; ordinary desktop sessions without such authorization fail promptly and
show the sudo error. A signed, narrowly scoped GUI authorization helper is still a
separate distribution milestone. Do not grant broad passwordless sudo to iPak.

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
