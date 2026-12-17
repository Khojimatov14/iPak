# Desktop architecture

```
React workspace → typed Tauri invoke bridge → ipak-core → manager adapter
                                             ↓
                                       local SQLite
```

- `src/`: React/TypeScript views, Tailwind theme and Radix/shadcn-style primitives.
- `src/lib/bridge.ts`: one typed boundary; browser design preview is explicit.
- `src-tauri/`: native Tauri 2 shell and a deliberately small command surface.
- `crates/ipak-core/`: platform discovery, fixed read-only subprocess arguments,
  inventory parsing, validated plans, SQLite preferences.

The webview cannot submit arbitrary executable paths or shell scripts. No shell
or general process plugin is exposed. The current only external commands are
manager version/inventory probes with fixed argument arrays, timeouts and no
privilege escalation. Install plans are data, not executable jobs.

Platform target: Windows 10/11, macOS 14+ (Intel/Apple Silicon), and modern Linux
with the Tauri GTK/WebKit requirements. Linux inventory starts with APT/dpkg;
other distributions can open the app but require future package-manager adapters.

A browser preview uses clearly labeled sample workspace data and localStorage.
The desktop uses actual scans and SQLite. Update availability is not fabricated;
that page explicitly marks the next milestone. Activity is current-session UI
history, not a durable operation/audit database yet.

No cloud API or cloud database is included. FastAPI/PostgreSQL can be reconsidered
after a useful, verified local product exists.
