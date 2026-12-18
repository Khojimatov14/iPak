# Milestones

1. **Desktop foundation (this change):** archive CLI, rebuild the shell, establish
   the design system, read local inventory and persist appearance preferences.
2. **Operation engine (implemented):** confirmed install/remove/update, real process
   output/state, cancellation and inventory refresh. Native OS authorization and process-bound administrator sessions are implemented.
   Next: trusted distribution signing/privilege review, durable logs/recovery and
   broader real manager integration coverage.
3. **Catalog and adapters:** live CLI catalog search and update checks are implemented
   for the supported managers. Next: broader WinGet locale support, Homebrew casks,
   DNF/Pacman and language managers (pip/npm/Cargo).
4. **Trust and distribution:** signed Windows/macOS installers, Linux packages,
   application update validation and robust three-platform integration tests.
5. **Optional later cloud:** account/synchronization requirements first, then API/database decisions.

No fake success states: unfinished operations remain explicit, unavailable features.
