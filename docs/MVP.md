# MVP holati

## Tayyor

- Go CLI va strict catalog parser.
- jq 1.8.2, ripgrep 16.0.0, tree 2.3.2 uchun 6 ta macOS artifact va pinned recipes.
- Dependency DAG, cycle/command ownership va platform mosligi tekshiruvi.
- Explicit Ed25519 trust, snapshot expiry va persisted rollback checkpoint.
- Offline bundle / HTTPS download, bounded extraction, hash-verified cache.
- Atomik generation activation, writer lock, cancellation.
- install --dry-run, install, list, remove, doctor.
- Bir martalik setup/user bootstrap va istalgan papkadan oddiy ipak buyruqlari.
- Parser/trust/platform/installer xavfli holat testlari.
- Intel real install/execute/remove pilot.
- Intel/ARM native package smoke testi uchun GitHub Actions workflow yozildi.

## Birinchi public release’dan oldin

1. ARM runner yoki fizik Apple Silicon’da native smoke natijasini olish.
2. Toza Intel va ARM CI natijalarini tasdiqlash; hosted workflow hali bu chatdan ishga tushirilmagan.
3. GitHub namespace/repository va artifact hostingni yaratish.
4. Production signing identity, root-key pinning va kalit rotation/revocation tartibi.
5. Public HTTPS artifact orqali end-to-end install sinovi.
6. To‘liq power-loss/fault injection va orphan GC’ni yakunlash.

Upgrade/rollback, brew migration, GUI/cask, services, source fallback va murakkab version-range resolver keyingi relizlar uchun. Hozir minimum qo‘llov macOS 15+; eski Intel macOS qo‘llovi avtomatik va’da qilinmaydi.
