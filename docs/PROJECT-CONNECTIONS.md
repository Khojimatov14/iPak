# Saved project connections

Project folders chosen through iPak's native folder picker are remembered across
section changes, app restarts and app updates. The registry is the
`connected_projects` table in the existing app-data `ipak.sqlite` database; it is
separate from project folders. No file is written into a connected project when
connecting, restoring or disconnecting it. Existing appearance/language settings
remain in their separate preferences table.

Only the canonical path and a stable, database-generated ID are saved. Selecting
the same folder again reuses its connection. On startup, the backend restores the
saved grants; the frontend requests the list when Environments mounts. Restoring
a connection does not install dependencies, create a virtual environment, or run
an environment change. Those remain explicit user actions.

Unavailable folders and invalid environments remain visible instead of being
silently removed. Operations revalidate the canonical root and environment scope;
a path redirected to another folder through a symbolic link is rejected. A
missing disk can be reconnected, a moved folder selected again, or a stale entry
disconnected. Disconnect deletes only the registry row and is blocked during
package work. A failed database write leaves the current connection unchanged.

Tests cover restart/deduplication, settings migration, persistence of disconnect,
unchanged source/requirements/.venv files, unavailable and redirected paths,
failed writes, UI restoration and disconnecting an unavailable project. Local UI
verification uses a disposable project; existing user projects need not be edited.
