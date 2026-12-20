# Milestones

1. **Desktop foundation (this change):** archive CLI, rebuild the shell, establish
   the design system, read local inventory and persist appearance preferences.
2. **Operation engine (implemented):** confirmed install/remove/update, real process
   output/state, cancellation and inventory refresh. Native OS authorization and process-bound administrator sessions are implemented.
   Next: trusted distribution signing/privilege review, durable logs/recovery and
   broader real manager integration coverage.
3. **Catalog and adapters:** live CLI catalog search and update checks are implemented
   for the supported managers. Next: broader WinGet locale support, Homebrew casks,
   DNF/Pacman and additional language managers (npm/Cargo).
4. **Trust and distribution:** signed Windows/macOS installers, Linux packages,
   application update validation and robust three-platform integration tests.
5. **Optional later cloud:** account/synchronization requirements first, then API/database decisions.

## Future project environments

Extend Environments beyond Python after the current desktop beta is stable.
These ecosystems use different models: project dependency isolation and runtime
or SDK selection should be presented accurately, rather than calling every tool
a virtual environment.

- **JavaScript / TypeScript:** detect package.json and lockfiles; support npm,
  pnpm and Yarn project packages, then Node.js selection through fnm, nvm or Volta.
- **Ruby:** Gemfile/Gemfile.lock and Bundler; Ruby versions via rbenv or RVM.
- **PHP:** composer.json/composer.lock and Composer-managed vendor dependencies.
- **Rust:** Cargo.toml/Cargo.lock, Cargo project dependencies and rustup toolchains.
- **Go:** go.mod/go.sum and Go Modules, including the project's Go toolchain.
- **Java / Kotlin:** Maven or Gradle project dependencies, JDK selection and SDKMAN!.
- **.NET / C#:** project/solution detection, NuGet dependencies and global.json SDK selection.
- **R:** renv project libraries and lockfiles.
- **Julia:** Project.toml/Manifest.toml and Pkg environments.

For each ecosystem, first provide read-only detection and clear scope; then add
explicit project-scoped operations, dependency-file support, progress and tests.
Respect each tool's own lockfiles and environment rules. Disconnecting a project
must leave its files and environments untouched. These are planned features,
not capabilities offered by the current app.

No fake success states: unfinished operations remain explicit, unavailable features.
