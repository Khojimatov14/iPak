# Desktop architecture

```
React workspace → typed Tauri invoke bridge → ipak-core → manager adapter
                                             ↓
                                       local SQLite
```

- `src/`: React/TypeScript views, Tailwind theme and Radix/shadcn-style primitives.
- `src/lib/bridge.ts`: one typed boundary; browser design preview is explicit.
- `src-tauri/`: native Tauri 2 shell and a deliberately small command surface.
- `crates/ipak-core/`: platform discovery, inventory parsing, fixed argument plans,
  serialized native operation execution, streamed logs and local SQLite state.
- `crates/ipak-core/src/managers/`: one adapter registry for Homebrew, MacPorts,
  WinGet, APT and global pip. Adapters own fixed plans, parsers and metadata;
  shared services own execution, caching and authorization. See [adding a manager](ADDING-MANAGER.md).

The webview cannot submit arbitrary executable paths or shell scripts. Mutation
requests contain only manager, package, action. Native state owns concurrency,
process lifetime, cancellation and bounded output. See [operations](OPERATIONS.md)
for privileges, exact commands, cancellation limits and verification.

Platform target: Windows 10/11, macOS 14+ (Intel/Apple Silicon), and modern Linux
with the Tauri GTK/WebKit requirements. Linux inventory starts with APT/dpkg;
other distributions can open the app but require future package-manager adapters.

A browser preview uses clearly labeled sample workspace data and localStorage.
The desktop uses actual scans and SQLite. Update availability is not fabricated;
the update page uses live verification alongside cached display snapshots.
Package cache, Activity summaries and pinned metadata use SQLite, alongside
preferences and connected-project grants. Activity is a bounded convenience history,
not an audit log. See [package snapshots](PACKAGE-SNAPSHOTS.md).

No cloud API or cloud database is included. FastAPI/PostgreSQL can be reconsidered
after a useful, verified local product exists.
