# Paketlar

| Paket | Versiya | Usul | Buyruq |
|---|---|---|---|
| jq | 1.8.2 | Upstream macOS amd64/arm64 binarlarini qayta qadoqlash | jq |
| ripgrep | 16.0.0 | Upstream macOS x86_64/aarch64 arxivlarini qayta qadoqlash | rg |
| tree | 2.3.2 | Pinned source, Clang `-arch` bilan ikkala target uchun yig‘ish | tree |

Manbalar: [jq release](https://github.com/jqlang/jq/releases/tag/jq-1.8.2), [ripgrep release](https://github.com/BurntSushi/ripgrep/releases/tag/16.0.0), [tree source](https://github.com/Old-Man-Programmer/tree/tree/2.3.2).

Input SHA-256 va URL’lar `recipes/sources.lock.json` ichida. jq/ripgrep binarlari upstream release checksum fayllari bilan solishtirildi; jq source checksum’i ham upstream checksum’dan. Tree va ripgrep source tarballlari birinchi qabulda hisoblangan SHA-256 bilan pin qilingan; alohida maintainer signature/attestation tekshiruvi da’vo qilinmaydi.

Ripgrep dependency pinlari rasmiy pinned source’dagi Cargo.lock’dan olingan. Crate arxivlari Cargo.lock checksum’i bilan tekshiriladi; ulardan license/COPYING/NOTICE fayllari (jumladan PCRE2) paketga qo‘shiladi. Bu ro‘yxat test/platform-specific dependency notice’larini ham qamraydi.

Har artifact:

- `bin/<command>` — native executable;
- `share/licenses/` — upstream license va dependency notices;
- `share/ipak/provenance.json` — input hash/URL, build usuli va system dependencies;
- tree uchun `share/sources/` — to‘liq source archive va aniq build ko‘rsatmasi;
- tree/ripgrep uchun man page.

Builder lipo bilan target’ni, otool bilan faqat `/usr/lib` yoki `/System/Library` bog‘liqliklarini va minimum macOS load command’ini tekshiradi. Har binary local ad-hoc imzolanadi va codesign verification’dan o‘tadi. Tree native ARM execution bu Intel host’da tekshirilmagan.

Tar entry metadata va gzip vaqti normallashtirilgan. Paketlarning qayta qadoqlanishi bir xil toolchain/input bilan takrorlanishi tekshiriladi; turli Xcode/Clang versiyalarida bit-for-bit bir xillik kafolati yo‘q. Katalog expiry/sequence tufayli har publication’da yangilanadi.

`catalog/index.json` birinchi public development release URL’larini ko‘rsatadi. `ipak-tool prepare` avval offline katalog chiqaradi; `ipak-tool release-manifest` exact GitHub Release URL’larini bog‘lab, sequence/expiry’ni yangilaydi, keyin katalog qayta imzolanadi. Birinchi release lokal offline signing bilan chiqarildi.
