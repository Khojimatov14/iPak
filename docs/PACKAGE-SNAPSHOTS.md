# Package snapshots and background refresh

The desktop stores package snapshots, Activity summaries and pinned packages in
its existing app-data `ipak.sqlite` database through the Rust/Tauri bridge:

| Table | Contents |
| --- | --- |
| `package_cache` | namespace + query/project key, timestamp and package JSON |
| `activity_history` | ordered summaries with stable IDs, timestamps and translation keys |
| `pinned_packages` | ordered favorite IDs and their package metadata |

Preferences and connected-project grants remain in their separate existing tables.
No project files, virtual environments, passwords or terminal logs are stored or
modified by this layer. Nothing is sent to a cloud service.

## Fresh start, no legacy migration

This change intentionally does **not** import any previous `localStorage` cache,
Activity or pinned data. The three new SQLite tables start empty and are populated
by fresh scans/new actions. Legacy WebView keys are not read or used as a fallback.
The browser-only design preview uses its own isolated storage namespace; it does
not represent native desktop persistence.

The frontend loads saved SQLite state before mounting the workspace, then retains
synchronous in-memory snapshots for immediate rendering. Startup read failure
shows a retry screen rather than mounting empty state that could overwrite saved
data. A new session still treats package snapshots as display-only until a live
inventory verifies them.

## Background reconciliation

Existing rows stay visible while checking. Catalog keys include manager and
normalized query; project keys include saved ID, canonical path and environment
name. Returning to a fresh key reuses it. Concurrent requests share their result,
including a manager filter waiting on an All-managers scan. A matching aggregate
snapshot supplies the first manager-filter display without an empty placeholder.

Catalog freshness is ten minutes (two for typed searches); inventory/update checks
use a two-minute window. Startup, visible-page timers, focus and explicit Refresh
trigger reads. Hidden Environments/Discover pages do not start scans. Manager
version checks remain session-cached and explicitly refreshable.

Refresh failure retains prior rows. A successful empty scan is authoritative.
Successful removals update only the affected rows immediately and invalidate slow
older requests; failed/cancelled operations retain rows until a fresh scan reports
actual partial changes. Virtual environments publish local inventory before
checking the update index. Disconnecting clears the connection's snapshot, not
project files. Manual Refresh records success in Activity only if both inventory
and update checks finish successfully.

## Writes and failure handling

Pinned IDs and metadata are one atomic logical update. Activity is bounded to 240
summaries; each cache has a namespace-specific count bound. The native SQLite
boundary validates keys and payloads and enforces an 8 MiB write limit. There is
no browser-quota character filter silently dropping cached rows. Snapshot and
Activity writers use the shared persistence queue instead of swallowing storage
errors; that queue retains failed writes and reports them for retry.
Each replacement runs in a SQLite transaction. Duplicate/malformed input or a
failed SQL insert rolls back instead of leaving an empty/partial table.

Frontend writes are serialized and coalesced per key; a late completion cannot
replace a newer queued value. Failed writes stay pending in memory, surface a
localized retry notice, and never switch native persistence back to localStorage.
Keep the app open and retry if this notice appears. Before installing an in-app update or using its Restart action, pending writes
must flush successfully.

Tests cover SQLite round trips, authoritative clears, transaction rollback,
unchanged preferences/project grants/files, fresh startup without migration,
write ordering/retry, pinned metadata/order, background refresh races, Activity
paging, and startup failure without mounting an empty app.
