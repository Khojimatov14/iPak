# Add your language

You only need a GitHub account and a browser. No Rust, React, terminal, local build,
server subscription or signing certificate is required. Translations ship in the app
and work offline. You can contribute one correction or a whole language.

## Browser-only path

1. Open [`src/locales/en.json`](../src/locales/en.json) and copy its contents.
2. In your fork, use **Add file → Create new file** in `src/locales/`. Name it using
   a language tag, for example `fr.json`, `de.json`, `pt-BR.json` or `ar.json`.
3. Paste the English template. Set `_meta.name` to the language's own name, for example
   `Français`, and `_meta.direction` to `ltr` or `rtl`.
4. Open `en.json` in one window and your language file in another. Translate the
   **values on the right**. Keep the named keys on the left unchanged. Keep JSON
   double quotes and commas. Keep placeholders such as `{{name}}` exactly as written.
5. Remove entries you have not translated if submitting a partial language. Missing
   messages fall back to English. Leave `_meta` present. For plural keys, follow the
   rules below rather than copying English plural forms unchanged.
6. Commit to a branch and open a pull request to iPak's `main` branch. Explain which
   language you added and whether you are a native speaker. GitHub Actions checks the file.

**That's it.** The app discovers the filename, native name and direction automatically;
there is no registration file or component to change. A merged translation is included
in the next app build, rather than downloaded into already installed versions.

Example (partial language):

```json
{
  "_meta": { "name": "Français", "direction": "ltr" },
  "common.actions.install": "Installer",
  "common.actions.remove": "Supprimer",
  "operations.titles.installing": "Installation de {{name}}"
}
```

Keys are stable identifiers for UI concepts, not English sentences. The same key appears
in every language file, for example:

English (`en.json`):

```json
{ "catalog.zstd.description": "Fast file compression." }
```

Uzbek (`uz.json`):

```json
{ "catalog.zstd.description": "Fayllarni tezkor siqiş." }
```

Edit only the value when improving wording. Even if the English description changes to
"Compress files efficiently.", its ID stays `catalog.zstd.description`. Existing translations
remain connected. A change in meaning may require reviewing translations, even though
their keys still match. Do not rename a key to match new wording.

Flat dotted IDs group messages by feature and purpose: `common.actions.install`,
`settings.language.label`, `native.authorization.prompt`. Keep the flat JSON structure;
dots are part of the key, not nested objects. Keys and their order match in the maintained
English and Uzbek files so side-by-side comparison is straightforward.

## Optional local path

```sh
pnpm install --frozen-lockfile
pnpm language:new fr "Français"
# For an RTL language: pnpm language:new ar "العربية" rtl
# Edit the created JSON values.
pnpm i18n:check
pnpm test:translations
pnpm dev
```

Choose the language in **Settings → Language** in the browser preview. The helper refuses
to overwrite existing files. If your translation is partial, delete untranslated entries
before sending it; copied English text counts as provided text in the coverage report.

## Translation rules

- Translate complete sentences naturally. Do not translate `{{name}}`, `{{version}}`,
  `{{count}}`, `.venv`, `pip`, package names, file paths or URLs.
- Preserve all placeholders in each message. They can move to suit grammar.
- Do not add HTML, JavaScript, Markdown markup or new keys that do not exist in the reference.
  UI messages are plain text, rendered safely by React.
- Explain new technical terms consistently; keep labels short when the meaning stays clear.
  Check compact/list layouts, dialogs and long error messages in light and dark modes.
- Update accessible labels and tooltips along with visible labels. They are in the same file.
- Do not use flags to identify languages. A language can be used in many countries.
- English and Uzbek are maintained as complete languages. Other languages can start partially
  translated with English fallback. CI reports provided keys, not a linguistic quality score.

## Plurals

Numeric messages use i18next's cardinal plural rules from `Intl.PluralRules`.
For English, `packages.count_one` is `{{count}} package` and
`packages.count_other` is `{{count}} packages`. Keep `packages.count` as the fallback ID.
Other languages may need `zero`, `one`, `two`, `few`, `many`, `other`.
If adding suffixed forms, include every category required by your language; the checker
reports missing categories. Do not assume all languages use English's two forms.
If one expression works for every number, you can provide just the unsuffixed key.

## What is translated

Navigation, settings, package actions, tooltips/accessibility labels, counts, empty states,
progress, cancellation and app-authored operation results are translated. Dates use the
selected locale. Package metadata supplied by external managers remains in its original
language. Names, versions, paths and commands remain unchanged.

Native operating-system authentication controls use the OS language. iPak's custom macOS
administrator explanation and folder-picker title use the same JSON translation files,
embedded automatically by the Rust build. Missing native descriptions fall back to English.
Adding another language file never changes permissions, password handling or package command plans.

Direction is applied to the whole document from `_meta.direction`. For new RTL languages,
include a screenshot so maintainers can verify mixed-direction paths and layout.

## Özbekça

Yangi til qöşiş uçun dasturlaşni biliş şart emas:

1. `en.json` faylidan nusxa oling va `src/locales/` içida til kodi bilan yangi fayl yarating.
2. `_meta.name` maydoniga tilning öz nomini yozing. Yozuv yönalişini `ltr` yoki `rtl` qiling.
3. Faqat öng tomondagi matnlarni tarjima qiling. Kalitlar va `{{name}}` kabi belgilar özgarmasin.
4. Tayyor bölimni pull request orqali yuboring. Tarjima töliq bölmasa, tarjima qilinmagan
   qatorlarni olib taşlang: ilova ular uçun inglizça matnni körsatadi.

`uz.json` 2026-yil 21-oktabrdagi **ÖRQ–1184** qonunida belgilangan yozuvga asoslanadi:
**Ö ö, Ğ ğ, Ş ş, Ç ç**, tutuq belgisi **ʼ** (U+02BC). Masalan: **Özbekça, örnatiş,
öçiriş, yangilaş, boğliqlik, sozlamalar**. `ng` alohida harf sifatida berilmaydi, yozuvda
esa saqlanadi. Paket nomlari va fayl yöllari bu qoidaga moslab özgartirilmaydi.

Qonun 2026-yilda qabul qilingan, **2027-yil 22-aprelda** kuchga kiradi. iPak yangi yozuvni
foydalanuvçi talabiga muvofiq oldindan qöllaydi.
[Rasmiy manba: LexUZ](https://www.lex.uz/uz/docs/8548754).
