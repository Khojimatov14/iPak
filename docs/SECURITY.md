# Xavfsizlik modeli

## Amalga oshirilgan

- Install exact katalog bytes’ini foydalanuvchi bergan Ed25519 public key bilan tekshiradi. Imzosiz install flagi yo‘q.
- Musbat sequence va kelajakdagi expiry zarur. Muvaffaqiyatli install’da key fingerprint, sequence va katalog hash active state bilan birga saqlanadi. Key almashishi, eski sequence va bir sequence ostidagi boshqa katalog rad etiladi.
- Birinchi kalit foydalanuvchi tomonidan ongli tanlanadi. Bundle ichidan avtomatik trust bootstrap qilinmaydi.
- HTTPS, 2 daqiqalik request timeout, ko‘pi bilan 5 redirect; HTTPS’dan boshqa redirect rad etiladi. Download/cache 128 MiB, expanded payload 512 MiB, 10 000 arxiv entry va umumiy stream limiti.
- SHA-256 har cache foydalanishida tekshiriladi. Hash publisher identity’ni tasdiqlamaydi; bunga katalog imzosi xizmat qiladi.
- Archive yozuvlari `filepath.IsLocal`/`Localize` va `os.Root` orqali staging katalogi chegarasida yoziladi; oldindan mavjud tashqi symlink orqali chiqish ham rad etiladi.
- Absolute/../ va noodatiy yo‘llar, duplicate file, symlink/hardlink/device/FIFO rad etiladi. Setuid/setgid saqlanmaydi; executable fayllar 0755, boshqalari 0644.
- Thin Mach-O executable va tanlangan arxitektura tekshiriladi. Universal/fat executable hozir qabul qilinmaydi: har paketning o‘z native buildi bor.
- Root ichidagi asosiy storage directory’lari oddiy directory bo‘lishi kerak; mavjud begona `bin` almashtirilmaydi. Paketlar boshqa paket buyruqlarini egallay olmaydi.
- sudo, arbitrary install script va installer tomonidan shell konfiguratsiyasini yozish yo‘q. Alohida explicit user bootstrap `.zshrc`dagi belgilangan iPak PATH blokini boshqaradi.
- flock va atomik generation switch qisman faol batch’ni oldini oladi. Cancellation va xato holatlarida staging tozalanadi; process crash’dan qolgan staging active hisoblanmaydi.

## Hozirgi ishonch chegarasi

Bu development preview. Production root key hali CLI ichiga pin qilinmagan. `--key` explicit trust anchor; birinchi install uchun ishonchli kanal orqali fingerprint tasdiqlanishi kerak. Hozirgi preview dev key production uchun ishlatilmaydi. Private dev key source tree va distributiv tashqarisida 0600 mode’da saqlanadi.

Kalit rotation/revocation va production release signing pipeline hali yo‘q. Expired katalogni aylanib o‘tadigan flag yo‘q: maintainer kattaroq sequence va yangi expiry bilan katalog chiqaradi. Local state’ni o‘chirish rollback checkpoint’ini ham o‘chiradi; birinchi install/reinstall uchun tashqi eng yangi checkpoint hali mavjud emas.

Bir xil user yoki root tomonidan storage/trust fayllarini ataylab o‘zgartirishdan himoya da’vo qilinmaydi. `doctor` link va executable arxitekturasini tekshiradi, har bir installed faylni archive manifesti bilan solishtirmaydi. Preview’dagi ad-hoc Apple code signature notarization yoki Developer ID emas.

## Release’dan oldin

- Native Intel/ARM package CI sinovlari o‘tdi; har public release’ning aynan e’lon qilingan fayllari ham `verify-release.yml` orqali tekshiriladi.
- Maintainer identity, embedded/pinned production key va ishonchli fingerprint kanali.
- Kalit backup/rotation/revocation jarayoni.
- Public development release va bo‘sh cache bilan HTTPS install sinovi bajarildi; production trust identity hali alohida vazifa.
- Power-loss va commit failure fault-injection tekshiruvini kengaytirish; GC.

`setup` explicit trusted key bilan source’ni tekshiradi va nusxalangan katalogni ham qayta autentifikatsiya qiladi. Config doim absolute yo‘llarni saqlaydi. Default key’dan foydalanish signature/expiry/rollback tekshiruvlarini o‘chirmaydi.
