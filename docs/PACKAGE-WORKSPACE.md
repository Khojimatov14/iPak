# Direct package workspace

Package cards use **Install** for an available package, **Remove** for an installed
package, and **Update** only when that manager reports an available update. An
updatable package also has a compact Remove icon. All actions are qualified by
manager and exact package identifier. APT architecture suffixes are preserved;
versioned Homebrew formulae are not confused with unversioned names.

There is no operation-review dialog, command display, copied command, terminal,
exit-code view, or log drawer in the product. One click submits the selected
operation. Native OS permission prompts remain owned by macOS/polkit when needed.
The bottom progress card shows the package/action, observed stage, elapsed time,
cancellation, success or a friendly error. The progress is indeterminate while
working; it reaches 100% only on confirmed success. No global percentage is made
up from individual download percentages. The native IPC response omits logs and
exit codes. Bounded output remains internal for phase/error classification.

## Real catalog search

Typing at least two characters searches connected managers after a 280ms debounce.
Stale results are discarded. Results are capped, cached for 60 seconds, and include
native package identifiers and available metadata. Empty search loads a small list
of actual manager catalog entries, not invented versions. Search errors/partial
manager coverage are visible and retryable. No manager bootstrap, source agreement
acceptance, repository refresh or package mutation is performed by a search.

- MacPorts: native `search --name --line` TSV, with fixed glob/exact arguments.
- Homebrew: formula name/description search; featured formula info uses JSON.
- APT: `apt-cache search --names-only` with escaped literal search terms.
- WinGet: read-only source search with exact IDs from validated English table
  columns, including optional Match/Source boundaries. Search ranking considers display
  names and complete native IDs; separately installable version IDs remain distinct.
  Unreadable nonempty tables are errors. Unsupported locales or truncated IDs are not guessed. Source agreements
  must already have been accepted outside this read-only search flow.

Catalog freshness follows the manager's current indexes. MacPorts selfupdate and
APT repository refresh are not silently executed. Homebrew casks, non-APT Linux
adapters remain outside the shared system catalog. Global pip has a registered adapter
and a dedicated interpreter workspace; project `.venv` packages remain scoped to
the selected project. See [adding a manager](ADDING-MANAGER.md).

## Real update checks

MacPorts `outdated`, Homebrew JSON outdated formulae, APT upgradable lists, and
WinGet upgrade-available inventory provide authoritative update candidates. The
Updates screen contains only those records, never all installed packages as
suggested updates. Failed checks show incomplete coverage rather than declaring
everything current. Inventory and updates refresh after every terminal operation.
WinGet table parsing requires recognizable headers, preserves display-column
alignment, and skips invalid/truncated package identifiers.

## Validation

Unit tests cover qualified action selection, architecture/version distinctions,
manager output parsers, stale/debounced searches, direct native IPC submission with
no review, and progress/cancel without terminal data or an invented percentage.
A read-only MacPorts integration test searches `ffmpeg` outside the former starter
catalog and reads actual featured entries/update state. E2E checks cover compact
list rows at 1440/1024px, disabled browser mutations, preview filters/settings, and
absence of review/terminal views. Browser previews use labeled sample data; real
catalogs and changes are available in the desktop app.

On Windows, the ignored read-only integration test
`live_windows_winget_searches_preserve_names_and_versioned_ids` exercises the
native catalog service with Python, versioned Python, Node.js, 7-Zip and C++
queries. Run it explicitly with an existing WinGet source; it never accepts
source agreements or installs/removes packages. Recorded WinGet output also
covers these queries in the ordinary adapter test suite.
