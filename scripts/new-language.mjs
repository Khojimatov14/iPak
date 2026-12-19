import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const [code, name, direction = 'ltr'] = process.argv.slice(2)
if (!code || !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code) || !name?.trim() || !['ltr', 'rtl'].includes(direction)) {
  console.error('Usage: pnpm language:new fr "Français" [ltr|rtl]'); process.exit(1)
}
Intl.getCanonicalLocales(code)
const directory = fileURLToPath(new URL('../src/locales/', import.meta.url))
const template = JSON.parse(fs.readFileSync(path.join(directory, 'en.json'), 'utf8'))
template._meta = { name, direction }
// Do not copy English-only plural forms into languages with different plural rules.
for (const key of Object.keys(template)) if (/_(zero|one|two|few|many|other)$/.test(key)) delete template[key]
const filename = path.join(directory, `${code}.json`)
fs.writeFileSync(filename, JSON.stringify(template, null, 2) + '\n', { flag: 'wx' })
console.log(`Created src/locales/${code}.json. Compare with en.json side by side. Translate values; keep stable IDs and {{placeholders}} unchanged. No registration file to edit.`)
