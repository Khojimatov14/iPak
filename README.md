# iPak

[![CI](https://github.com/Khojimatov14/iPak/actions/workflows/ci.yml/badge.svg)](https://github.com/Khojimatov14/iPak/actions/workflows/ci.yml) [Releases](https://github.com/Khojimatov14/iPak/releases)

Intel va Apple Silicon Mac uchun paket menejeri. iPak CLI, bootstrap, paket tayyorlash, release va test vositalari **Go’da**, faqat standart kutubxona bilan yozilgan. Development preview, macOS 15+.

Tayyor paketlar: jq 1.8.2, ripgrep 16.0.0 (`rg`), tree 2.3.2. Har biri uchun native amd64 va arm64 artifact mavjud.

## Bir martalik o‘rnatish

Go 1.27+ bilan repository’dan:

```sh
git clone https://github.com/Khojimatov14/iPak.git
cd iPak
go run ./cmd/ipak-tool install-release --tag v0.3.0-dev.1 --key trust/development.pub
source ~/.zshrc
```

Keyin istalgan papkadan:

```sh
ipak install jq
jq -n '1 + 2'
ipak list
ipak doctor
ipak remove jq

ipak install jq ripgrep tree
rg --version
tree --version
ipak remove jq ripgrep tree
```

Go faqat manbadan bootstrap yoki development vositasini yig‘ish uchun kerak. O‘rnatilgan `ipak` tayyor binary bo‘lib, interpreter yoki Go SDK talab qilmaydi.

Bootstrap explicit public key bilan katalog imzosini tekshiradi. CLI `~/.local/bin/ipak`, config `~/.config/ipak/config.json`, paketlar `~/.local/share/ipak` ichida saqlanadi. Zsh uchun bitta boshqariladigan PATH bloki qo‘shiladi. Loyiha papkasini keyinchalik ko‘chirish/o‘chirish mumkin. `IPAK_CONFIG` test va alohida profillar uchun config yo‘lini almashtiradi.

Hozirgi development key production identity emas; fingerprint [trust va release yo‘riqnomasida](docs/GITHUB.md). CLI’ni yuklash HTTPS/GitHub identity va release checksumlariga tayanadi; paket katalogi alohida Ed25519 imzo bilan autentifikatsiya qilinadi.

## Development

Go 1.27+. Paket tayyorlash uchun macOS Xcode Command Line Tools (`clang`, `codesign`) kerak. jq/tree C’da, ripgrep Rust’da yozilgan tashqi paketlardir; ularni Go’da qayta yozmaymiz.

```sh
go build -o bin/ipak ./cmd/ipak
go build -o bin/ipak-sign ./cmd/ipak-sign
go build -o bin/ipak-tool ./cmd/ipak-tool
go test -race ./...
go vet ./...

./bin/ipak-tool prepare --sequence 6
./bin/ipak-tool smoke
./bin/ipak-tool smoke-release --tag v0.3.0-dev.1 --key trust/development.pub
```

`prepare` output katalogining oldingi sequence qiymatidan kattaroq raqam talab qiladi; yangi output uchun `1` ishlatish mumkin. Manbalar pinned SHA-256 bilan tekshiriladi; archive metadata normallashtiriladi. Build katalogni avtomatik imzolamaydi; smoke testi vaqtinchalik development kaliti bilan izolyatsiyalangan root’da ishlaydi.

Go vositasining buyruqlari:

| Buyruq | Vazifa |
|---|---|
| `prepare` | Oltita paketni tayyorlash va binar audit |
| `install-user` | Oldindan yig‘ilgan CLI va lokal bundle’ni user darajasida o‘rnatish |
| `install-release` | GitHub Release’dan bir martalik bootstrap |
| `release-manifest` | Artifact hashlarini tekshirib, versioned Release URL’larini katalogga bog‘lash |
| `checksums` | Faqat public release assetlari uchun SHA256SUMS |
| `github-release` | Assetlarni draft’ga yuklab, hammasi muvaffaqiyatli bo‘lgach publish qilish |
| `smoke` | Lokal paketlar bilan native va oddiy PATH buyruqlari sinovi |
| `smoke-release` | Haqiqiy release CLI/paketlarini HTTPS orqali yuklab native sinash |

Har bir buyruqning flaglari: `ipak-tool COMMAND -h`. Release imzolash uchun `ipak-sign` ishlatiladi; private key repository va tarqatiladigan bundle tashqarisida saqlanadi.

```sh
./bin/ipak-tool install-user --key dist/dev-public.key
./bin/ipak-sign keygen PRIVATE PUBLIC
./bin/ipak-sign sign PRIVATE dist/catalog.json dist/catalog.json.sig
./bin/ipak-sign verify PUBLIC dist/catalog.json dist/catalog.json.sig
```

## Chegaralar

- Production key rotation/revocation, upgrade, GUI/cask, services va source fallback hali yo‘q.
- Snapshot expiry 30 kun; expired snapshot o‘rniga yangisi imzolanadi.
- Atomik generation activation process crash’da qisman faol batch’ni oldini oladi. To‘liq power-loss sinovi va orphan GC hali alohida vazifa.
- `doctor` active link va executable arxitekturasini tekshiradi; har installed faylni qayta hash qilmaydi.
- Ad-hoc macOS code signature Developer ID/notarization emas.

[Arxitektura](docs/ARCHITECTURE.md) · [Xavfsizlik](docs/SECURITY.md) · [GitHub infratuzilmasi](docs/GITHUB.md) · [Paketlar](docs/PACKAGES.md) · [Tekshiruvlar](docs/VALIDATION.md)
