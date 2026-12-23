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

## Future API Studio

Add an optional local API workspace after the package-management core is stable.
This is a planned feature, with no cloud account required.

1. **HTTP MVP** — Compose GET, POST, PUT, PATCH and DELETE requests with query
   parameters, headers and JSON bodies. Show response status, headers, body,
   duration and errors. Support Basic, Bearer and API key authentication.
2. **Collections and environments** — Organize requests into folders, save
   history with a configurable limit, and support variables for development,
   staging and production. Import a documented subset of Postman Collection
   v2.1 with clear warnings for unsupported fields.
3. **Testing** — Add response assertions and ordered collection runs with
   cancellation and results. Evaluate a sandbox before supporting scripts.
4. **Advanced protocols** — Evaluate GraphQL, WebSocket and OpenAPI import
   after the HTTP workflow is stable.

Use the Rust core for HTTP execution, React/TypeScript for the UI and SQLite
for local non-secret data. Store credentials in the OS credential store,
redact secrets from history and exports, and make TLS verification the default.
Keep request execution explicit, validate destinations and redirects, and test
timeouts, cancellation, secret handling and cross-platform behavior.

No fake success states: unfinished operations remain explicit, unavailable features.
