# iPak arxitekturasi

Maqsad: macOS 15+ da Intel (`amd64`) va Apple Silicon (`arm64`) uchun native paketlar. Go faqat menejer tili; jq/ripgrep/tree o‘z upstream toolchainlariga ega. Eski macOS qo‘llovi alohida tekshiriladi.

## Modullar

- `cmd/ipak`: version/platform/search/info/install/list/remove/doctor/setup; signal orqali cancellation.
- `internal/catalog`: strict JSON schema, xavfsiz nomlar, exact versiya va dependency metadata.
- `internal/trust`: explicit Ed25519 public key, exact JSON bytes ustidan detached signature, expiry, snapshot hash va key fingerprint.
- `internal/platform`: macOS versiyasi, native ARM hardware aniqlash; Rosetta ostida ham ARM artifact tanlash.
- `internal/installer/resolve.go`: dependency DAG, cycle va command collision tekshirish, macOS/arch tanlash.
- `fetch.go`: lokal bundle yoki HTTPS; bounded download, TLS, redirect cheklovi, SHA-256 va qayta tekshiriladigan cache.
- `archive.go`: traversal/links/devices rad etish, bounded tar.gz, xavfsiz mode va fsync.
- `macho.go`: executable’ning thin Mach-O tipi/arxitekturasi.
- `store.go`: exclusive flock, dependency/ownership holati va generation activation.
- `cmd/ipak-sign`: offline keygen va sign; installer private key o‘qimaydi.

## Doimiy sozlama

`internal/config` foydalanuvchi default’larini `~/.config/ipak/config.json`dan o‘qiydi. `setup` explicit kalit bilan imzoni va lokal bundle hashlarini tekshirib, katalog/key/artifactlarni user repository’ga ko‘chiradi. Source repo’da bo‘lishga ehtiyoj yo‘q. `ipak-tool install-user` CLI’ni `~/.local/bin`ga o‘rnatib, zsh PATH’iga CLI va package bin yo‘llarini qo‘shadi. Signature tekshiruvi har install’da saqlanadi. `IPAK_CONFIG` test/alternate profillar uchun config yo‘lini almashtiradi.

## Disk va transaction

```text
ROOT/                               # default ~/.local/share/ipak
  lock
  bin -> current/bin
  current -> generations/gen-...
  generations/gen-.../
    state.json                      # installed records + trust checkpoint
    bin/jq -> ROOT/packages/...
  packages/<name>/<version>-<arch>-<sha256>/
  staging/install-.../
  cache/<sha256>
```

Barcha paketlar staging’da ochilib, commandlar tekshiriladi. Keyin immutable store manzillariga ko‘chiriladi va yangi generation tayyorlanadi. Unda barcha yangi bin linklar va state/trust checkpoint birga bo‘ladi. Faqat tayyor bo‘lgach `current` symlinki bitta atomik rename bilan almashtiriladi. Shu sabab ko‘p paketli operatsiya alohida journal orqali qisman aktivlashtirilmaydi.

Process crash commit’dan oldin bo‘lsa eski generation faol; commit’dan keyin yangi generation faol. Dangling staging/generation fayllari faol state’dan o‘qilmaydi. To‘liq power-loss kafolati uchun alohida fault-injection/hardware test hali bajarilmagan; fayl va kataloglarda fsync ishlatiladi. Unreferenced content va eski generation’lar uchun umumiy GC hali yo‘q.

Remove avval yangi generation’dan paketni chiqaradi, keyin uning package directory’sini o‘chiradi. Cache saqlanadi. Oldingi generation’lar rollback interfeysi emas va olib tashlangan paketga eski linklari dangling bo‘lishi mumkin.

MVP mavjud package metadatasi boshqacha bo‘lsa upgrade qilmaydi. Dependency va command ownership installed state bilan ham tekshiriladi. Bir root uchun bitta writer ishlaydi. Root ko‘chirilsa absolute command linklar qayta qurilishi kerak; hozir root relocation qo‘llanmaydi.

## Hosting

Git: kod, recipes, katalog metadata. Lokal `dist`: hozirgi 6 artifact va signed dev katalog. GitHub Releases’da versiyalangan artifactlar va signed katalog joylashtirilgan; alohida backend kerak emas. Online katalog exact versioned Release URL’lariga bog‘langan. Actions artifactlari faqat vaqtinchalik CI output.

## Go development tools

`cmd/ipak-tool` dispatches eight subcommands implemented in `internal/devtools`.
Build/bootstrap/release/smoke code uses standard Go HTTP, crypto, tar/gzip, JSON
and subprocess APIs. Source tarballs may contain global PAX comments; only validated
ordinary files are written through `os.Root`. Native binary inspection uses
`debug/macho`; Clang and codesign remain native macOS build tools.
