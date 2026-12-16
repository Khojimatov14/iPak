# iPak

[![CI](https://github.com/Khojimatov14/iPak/actions/workflows/ci.yml/badge.svg)](https://github.com/Khojimatov14/iPak/actions/workflows/ci.yml) [Releases](https://github.com/Khojimatov14/iPak/releases)


Intel va Apple Silicon Mac uchun binar paket menejeri. **Development preview**, macOS 15+.

Tayyor paketlar: **jq 1.8.2**, **ripgrep 16.0.0** (`rg`), **tree 2.3.2**. Har biri uchun `darwin/amd64` va `darwin/arm64` arxiv mavjud. jq va ripgrep rasmiy upstream binarlardan qayta qadoqlanadi; tree pinned manbadan Clang bilan cross-compile qilinadi.

## Oddiy foydalanish

GitHub Release’dan bir martalik o‘rnatish (Python 3 va macOS 15+):

```sh
git clone https://github.com/Khojimatov14/iPak.git
cd iPak
python3 scripts/install_release.py --tag v0.3.0-dev.1 --key trust/development.pub
```

Keyin yangi terminal oching yoki mavjud terminalda bir marta:

```sh
source ~/.zshrc
```

Keyin istalgan papkadan:

```sh
ipak search jq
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

Lokal `dist` oldindan yig‘ilgan bo‘lsa, repo ildizidan offline bootstrap:

```sh
python3 scripts/install_user.py --key dist/dev-public.key
```

Bu oldindan yig‘ilgan `bin/ipak`ni `~/.local/bin/ipak`ga o‘rnatadi; imzolangan katalog, explicit public key va hash-tekshirilgan paketlarni `~/.config/ipak/repositories/` ichiga nusxalaydi; `~/.config/ipak/config.json`ga absolute defaults yozadi; `.zshrc`ga bitta iPak PATH bloki qo‘shadi. Mavjud begona `ipak` fayli yoki symlinkini almashtirish rad etiladi. Qayta ishga tushirilganda PATH bloki takrorlanmaydi.

Paketlar `~/.local/share/ipak`da, buyruqlar uning `bin` katalogida turadi. Loyiha papkasini ko‘chirish/o‘chirish o‘rnatilgan CLI yoki nusxalangan bundle’ga ta’sir qilmaydi. CLI config yo‘lini `IPAK_CONFIG` bilan override qilish mumkin; testlar shu orqali izolyatsiya qilinadi.

`ipak setup --catalog PATH --key PATH --bundle DIR` — bir martalik source sozlash buyrug‘i. `--root` ixtiyoriy. Keyingi `install`, `remove`, `list`, `doctor` rootni config’dan oladi. Zarur bo‘lsa avvalgi uzun flaglar ham ishlaydi; flaglar paket nomlaridan oldin yoziladi.

`--key` foydalanuvchi ongli ravishda ishonadigan ochiq kalit. Key avtomatik ravishda ishonchli deb olinmaydi. Hozirgi key faqat development uchun; production identity/notarization da’vosi yo‘q. Fingerprint [sinov hisobotida](docs/VALIDATION.md).

## Manbadan yig‘ish

Go 1.27+, Python 3.9+, macOS Xcode Command Line Tools kerak. Loyiha alohida Go toolchain o‘rnatmaydi.

```sh
go build -o bin/ipak ./cmd/ipak
go build -o bin/ipak-sign ./cmd/ipak-sign
go test -race ./...
go vet ./...
python3 scripts/prepare_packages.py --sequence 5
```

Har yangi katalog uchun sequence avvalgisidan katta bo‘lishi kerak. Build tarmoqdan pinned manbalarni oladi va SHA-256’larini tekshiradi. Build katalogni imzolamaydi. Private key repository va tarqatiladigan bundle tashqarisida saqlanadi:

```sh
# Bir marta: PRIVATE va PUBLIC o‘rniga aniq fayl yo‘llarini yozing.
./bin/ipak-sign keygen PRIVATE PUBLIC
./bin/ipak-sign sign PRIVATE dist/catalog.json dist/catalog.json.sig
```

Yangi build eski katalog imzosini olib tashlaydi; qayta imzolash zarur. Katalogning amal qilish muddati build vaqtidan 30 kun. `catalog/index.json` display uchun nusxa; installer default `dist/catalog.json` va uning imzosini ishlatadi.

Native install/run/remove smoke testi vaqtinchalik kalit va root bilan ishlaydi:

```sh
python3 scripts/smoke.py
IPAK_TEST_BUNDLE="$PWD/dist" go test -race ./...
```

Ikkinchi buyruq signed dev katalog va `dist/dev-public.key` talab qiladi. U ikkala arxitekturaning haqiqiy arxivlarini o‘rnatib tekshiradi, **ARM kodini Intel’da ishga tushirmaydi**.

## Chegaralar

- Yangilash, versiyalarni birga saqlab tanlash va key rotation hali yo‘q; boshqa versiya/metadataga ega paket avval olib tashlanadi.
- GUI/cask, xizmatlar, post-install script va source fallback yo‘q.
- Development paketlari [GitHub Releases](https://github.com/Khojimatov14/iPak/releases/tag/v0.3.0-dev.1)da. Imzolangan katalogdan HTTPS orqali bo‘sh cache bilan install/execute/remove tekshirildi. Offline bundle ham qo‘llanadi.
- Ochiq katalogdagi `search/info` ma’lumotni ko‘rsatadi; faqat `install` imzoni tekshiradi.
- Cache fayllari har foydalanishda hash bilan tekshiriladi. `doctor` active link va executable arxitekturasini tekshiradi, o‘rnatilgan har bir faylning hashini qayta audit qilmaydi.
- Process crash paytida active generation o‘zgarmaydi yoki butunlay yangisiga o‘tadi. Tugallanmagan staging va eski generation’lar diskda qolishi mumkin; avtomatik GC keyingi bosqich.

## Hujjatlar

- [Arxitektura](docs/ARCHITECTURE.md)
- [MVP holati](docs/MVP.md)
- [Xavfsizlik modeli](docs/SECURITY.md)
- [Paket manbalari va hosting](docs/PACKAGES.md)
- [Tekshiruv hisoboti](docs/VALIDATION.md)

Go module: `github.com/Khojimatov14/iPak`. GitHub infratuzilmasi va release yo‘riqnomasi: [docs/GITHUB.md](docs/GITHUB.md).
