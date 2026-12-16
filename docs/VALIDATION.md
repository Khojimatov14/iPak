# iPak development preview: tekshiruv hisoboti

Sana: 2026-12-16. Muhit: Intel x86_64, macOS 15.8.3, Go 1.27.5, Apple Command Line Tools.

## O‘tgan tekshiruvlar

- gofmt, `go vet ./...`, `go test -race ./...`.
- jq, ripgrep va tree uchun jami 6 ta native artifact: lipo architecture, otool dylib/minimum macOS va codesign tekshiruvi.
- Pinned input SHA-256; crate arxivlari pinned Cargo.lock checksumlari bilan tekshirildi.
- Alohida qayta build: barcha 6 artifact SHA-256 qiymati birinchi build bilan bit-for-bit bir xil.
- `ipak-tool smoke`: imzolangan katalog, dry-run, install, jq hisob-kitobi, rg real fayl qidiruvi, tree real katalog ko‘rsatishi, list, doctor va remove.
- `IPAK_TEST_BUNDLE=... go test -race ./...`: haqiqiy Intel va ARM payloadlari uchun resolve/install/Mach-O check/remove. ARM kodini bajarish bu testga kirmaydi.
- Signature tampering/expiry, rollback/key-change/equivocation, hash/cache corruption, traversal/links/devices, duplicate path, dependency cycle/ownership, writer lock va cancellation testlari.
- Jarayon commit oldidan uzilgandek incomplete generation fixture: faol holat o‘zgarmadi.
- CLI ikkala arxitektura uchun build qilindi; macOS 15+ chegarasi qo‘llanadi.

## Hali tasdiqlanmagan

- Apple Silicon’da native execution va toza hosted Intel/ARM runner natijalari. Workflow tayyor, GitHub’da hali ishga tushirilmagan.
- Public HTTPS registry orqali end-to-end install. Downloader bor; tayyor paketlar hozir offline bundle.
- To‘liq power-loss fault-injection, umumiy GC va production key rotation/revocation.

## Development trust

Bu production signing identity emas. Ochiq key bilan birga kelgan katalogni avtomatik ishonchli deb hisoblamang; explicit `--key` ishlatiladi. Shu lokal preview uchun raw public-key SHA-256 fingerprint:

`2a0ec2e9435c120ae32f53c7d3388de09debffd627484d9d74918b27a8db42a2`

Katalog sequence: 4. Expiry: 2027-01-15T11:45:28.320299Z. Private key distributivga qo‘shilmagan.

## Artifactlar

| Paket | Versiya | Arxitektura | SHA-256 |
|---|---|---|---|
| jq | 1.8.2 | amd64 | `3836d2be8d455a051375d48ee555c053221b9f40bd010921514a37e0f7c8820a` |
| jq | 1.8.2 | arm64 | `8141022d385e62b25c7b1373349587f720dca0ba901334d47b34e38c0c97cddf` |
| ripgrep | 16.0.0 | amd64 | `1292c5b9f6dd5908c23169ecc40961e4ce68511a15ae2a2ed9f163eb0b0d9e43` |
| ripgrep | 16.0.0 | arm64 | `5c8e7be7735d3538b292555bcc1dbb74e24ea386795fab15821f7ddae291338e` |
| tree | 2.3.2 | amd64 | `26170c90af9675e74bd7688e4a4b45eeaae744ffd999f4cf84ac9e912d47ae98` |
| tree | 2.3.2 | arm64 | `14481aeef680256cadb5eb0e224a6a933e385fe939597b0189ada1bb4fafc12c` |

Lokal sinov root: `build/pilot-root`. Unda yakuniy Intel paketlari qayta o‘rnatilgan va `doctor` tekshiruvidan o‘tgan. Foydalanuvchining default PATH yoki shell sozlamalari o‘zgartirilmadi.

## 0.3.0-dev: oddiy buyruqlar

- Permanent config, authenticated user bundle copy va `setup` qo‘shildi.
- Unit test: source papkasi o‘chirilgandan keyin copied catalog imzosi tekshirildi; noto‘g‘ri imzo config’ga yozilmadi; relative config paths rad etildi.
- `go test -race ./...` va `go vet ./...` o‘tdi.
- Izolyatsiyalangan smoke’da unrelated working directory’dan `ipak install jq ripgrep tree`, oddiy jq/rg/tree buyruqlari va `ipak remove` o‘tdi.
- User-level CLI `~/.local/bin/ipak`ga o‘rnatildi. Yangi zsh login/interactive shell’da `/private/tmp`dan haqiqiy install/execute/doctor/remove tekshirildi.
- Default root sinovdan keyin bo‘sh qoldirildi; oldingi `build/pilot-root` alohida turadi. Mavjud terminal bir marta `source ~/.zshrc` qilishi yoki qayta ochilishi kerak.

## GitHub distribution: 2026-12-16

- Repository: https://github.com/Khojimatov14/iPak .
- Public development release: https://github.com/Khojimatov14/iPak/releases/tag/v0.3.0-dev.1 ; 13 assets, catalog sequence 5, offline development signature.
- Initial release source commit: aa6f994ca76eaf6a60744504e97128c8391ef297. Initial release artifacts were built locally, not attested as GitHub-built.
- GitHub CI passed: Linux, macOS Intel, macOS ARM Go format/vet/race/build; native Intel/ARM package build/install/execute/remove; CodeQL.
- Fresh-cache Intel pilot downloaded the actual released packages over HTTPS, verified signatures/hashes, executed jq/rg/tree and removed them.
- User-level config now uses signed GitHub Release URLs with no offline bundle dependency.
- Published release verification workflow is added for exact released CLI/package checks on Intel and ARM.
- No private signing key was committed or uploaded to GitHub Secrets. Automated publishing requires the release environment signing secret; current offline signing remains usable.

## Go tooling migration

The eight interpreter-based development utilities were removed and replaced by
`cmd/ipak-tool` / `internal/devtools`, using only the Go standard library.

Local checks:

- `go test -race ./...`, `go vet ./...`, and workflow actionlint validation passed.
- All six jq/ripgrep/tree artifacts were rebuilt with the Go packager. A second
  independent preparation produced identical archive SHA-256 values.
- Native local bundle smoke: explicit flags, authenticated persistent setup,
  plain PATH commands, execution, list/doctor and removal passed.
- Go release bootstrap installed the actual published CLI into isolated user paths.
- Go published-release smoke downloaded the actual release CLI/catalog/payloads,
  authenticated metadata and executed/removed the three packages over HTTPS.
- TLS mock tests cover bad source pins, cache reuse, limits/cancellation, and
  draft publication only after every upload succeeds. Bootstrap tests cover
  signature failure, unmanaged CLI refusal and idempotent PATH edits.
- A regression guard rejects interpreter files or legacy tooling in workflows.

Native Intel/ARM GitHub Actions results for this migration are recorded in the
repository's Actions tab after push. Historical release tags are not rewritten.
