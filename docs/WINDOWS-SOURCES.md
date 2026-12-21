# Windows sources and Microsoft Store consent

Until the user decides, iPak uses only the WinGet community source. On first Windows launch, iPak asks whether to accept Microsoft Store source agreements. It explains the Terms of Transaction and the two-letter geographic-region disclosure, and opens the official terms on request. macOS, Linux and browser previews never show this prompt.

- **Continue with WinGet only:** record the choice in the `windows_store_consent` SQLite table without invoking WinGet. Inventory and package-change commands explicitly use `--source winget`. The prompt does not return on restart.
- **Accept and enable:** only this explicit action invokes `winget list --source msstore --accept-source-agreements --disable-interactivity` through the console-free process helper. No package is installed and no source is added, removed or reset. Input/output are not attached to a terminal; a 60-second timeout stops an unresponsive command.
- WinGet success, including its documented `NO_APPLICATIONS_FOUND` status, records acceptance. Network/policy/other failures do not mark the choice accepted. The dialog offers retry or continuing without Store.
- Settings → Microsoft Store source lets a user review and accept later, or choose WinGet only. Disabling Store in iPak does not revoke agreements already recorded by WinGet for that Windows user.

After acceptance, the installed-app scan can use WinGet's configured implicit sources as before. The existing discovery catalog and update queries still explicitly use the community `winget` source; accepting source terms does not introduce a separate Store discovery catalog. Normal scans and package changes never contain `--accept-source-agreements`. If terms change, iPak cannot silently accept the replacement; the user can explicitly retry in Settings.

A changed source choice invalidates action verification, preserves visible rows and starts a fresh background scan. Older in-flight scans cannot replace the new result. Preferences, connected projects, pinned packages and project files are untouched.

Tests cover opt-in/decline/retry/reopen, single-flight UI submissions, non-Windows isolation, fixed command arguments, empty-inventory status, SQL persistence, and stale-scan invalidation. Real WinGet/Store execution requires a Windows device; unit tests do not accept system agreements.
