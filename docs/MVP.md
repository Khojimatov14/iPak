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
- Intel/ARM GitHub Actions native package smoke sinovlari o‘tdi.
- Public development release, signed HTTPS katalog va bo‘sh cache bilan remote install sinovi o‘tdi.

## Birinchi public release’dan oldin

1. Production signing identity, root-key pinning va kalit rotation/revocation tartibi.
2. Release environment signing secret’ini maintainer tomonidan sozlash yoki offline signing’dan foydalanish.
3. To‘liq power-loss/fault injection va orphan GC’ni yakunlash.

Upgrade/rollback, brew migration, GUI/cask, services, source fallback va murakkab version-range resolver keyingi relizlar uchun. Hozir minimum qo‘llov macOS 15+; eski Intel macOS qo‘llovi avtomatik va’da qilinmaydi.

Development tooling is now Go-only: package preparation, user/release bootstrap,
manifest/checksum generation, GitHub publishing and local/remote native smoke
checks share the `ipak-tool` binary. Interpreter-script regressions are tested.
