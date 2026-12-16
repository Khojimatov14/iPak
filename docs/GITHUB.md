# GitHub as iPak infrastructure

Repository: https://github.com/Khojimatov14/iPak

## What lives where

| GitHub capability | iPak use |
|---|---|
| Git commits and pull requests | Versioned CLI, source pins, recipes, catalog schema and review |
| Actions CI | Go format/vet/race tests on Linux, Intel macOS and ARM macOS |
| Native package jobs | Rebuild six packages, audit binaries and execute native install/remove smoke tests |
| Actions cache | Verified pinned upstream downloads, keyed by recipe hashes |
| Releases and tags | Permanent versioned package archives, CLI binaries, signed catalog, checksums and public key |
| Published release verification | Download actual released CLI/packages on native Intel and ARM runners |
| Artifact attestations | Provenance for artifacts published by the automated release workflow |
| CodeQL | Go code scanning on push/PR and weekly schedule |
| Dependabot | Weekly updates to pinned Actions and Go dependencies |
| Issue forms / CODEOWNERS | Package requests, reproducible bug reports and review ownership |

Workflow action references are pinned to full commit SHAs. PR jobs have read-only repository permissions and no signing secrets. Build artifacts expire and are not used as the public registry.

## First release and offline signing

The first prerelease is `v0.3.0-dev.1`. Its catalog binds each artifact hash to an exact versioned Release URL. The catalog is signed locally with the existing development identity; only the public key is committed/uploaded. The CLI uses those HTTPS URLs when the configured bundle directory is empty.

`ipak-tool github-release` uploads an explicit file allowlist to a draft, then publishes only after all assets are uploaded. It does not overwrite existing releases. `ipak-tool release-manifest` changes URLs/sequence before signing; `ipak-tool checksums` records the final asset hashes. Initial upload does not imply that GitHub Actions built those local artifacts.

## Later automated releases

Dispatch **Publish development release** on `main` with a new version tag. It builds on Intel, executes the same artifacts on Apple Silicon, then signs/publishes through the `release` environment and creates provenance attestations.

The `release` environment must contain an `IPAK_SIGNING_KEY` secret matching `trust/development.pub`. This task does not upload private keys into GitHub Secrets. Until a maintainer configures that secret, use offline signing; the publication job fails closed when no secret is present. A future production identity requires a reviewed public-key transition and client migration.

Do not reuse a tag for different binaries. Increase catalog sequence for every signed snapshot; the automated workflow uses the monotonically increasing Actions run ID. Catalog snapshots expire after 30 days.

## Client bootstrap

Clone the source and select the known development key explicitly:

```sh
git clone https://github.com/Khojimatov14/iPak.git
cd iPak
go run ./cmd/ipak-tool install-release --tag v0.3.0-dev.1 --key trust/development.pub
source ~/.zshrc
ipak install jq
jq --version
ipak remove jq
```

The bootstrap downloads only the matching CLI plus catalog/signature/checksums. Package payloads are fetched from Releases on demand and cached. It uses HTTPS/GitHub identity and release checksums to bootstrap the executable; the CLI then authenticates the catalog using the selected key. The repository checkout may be removed after installation.

If the hosted macOS 15 ARM queue is busy, manually dispatch **macOS packages**
with `arm_runner: macos-26`. Push/PR defaults and minimum-version Go/released-binary
checks remain on macOS 15; the alternate runner provides an additional native ARM
packaging/execution check without using paid larger runners.
