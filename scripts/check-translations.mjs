import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const directory = path.join(root, 'src/locales')
const slots = text => [...text.matchAll(/{{\s*([\w]+)\s*}}/g)].map(m => m[1]).sort().join(',')
const baseKey = key => key.replace(/_(zero|one|two|few|many|other)$/, '')
export const isStableKey = key => /^[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)+(?:_(?:zero|one|two|few|many|other))?$/.test(key)

export function parseLanguage(text, filename) {
  const ast = ts.parseJsonText(filename, text)
  if (ast.parseDiagnostics.length) throw Error(`${filename}: invalid JSON`)
  function duplicates(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const names = new Set()
      for (const property of node.properties) {
        const name = property.name?.text
        if (names.has(name)) throw Error(`${filename}: duplicate key ${name}`)
        names.add(name)
      }
    }
    ts.forEachChild(node, duplicates)
  }
  duplicates(ast)
  const data = JSON.parse(text)
  if (!data._meta || typeof data._meta.name !== 'string' || !data._meta.name.trim() || !['ltr', 'rtl'].includes(data._meta.direction)) throw Error(`${filename}: _meta needs a native language name and ltr/rtl direction`)
  for (const [key, value] of Object.entries(data)) {
    if (key === '_meta') continue
    if (!isStableKey(key)) throw Error(`${filename}: use a stable namespaced key, not source text: ${key}`)
    if (typeof value !== 'string' || !value.trim()) throw Error(`${filename}: ${key} must be non-empty text; omit untranslated keys`)
  }
  return data
}
export function validateLanguage(data, reference, code) {
  const errors = []
  for (const [key, value] of Object.entries(data)) {
    if (key === '_meta') continue
    if (!isStableKey(key)) { errors.push(`Invalid stable key: ${key}`); continue }
    const source = reference[key] || reference[baseKey(key)]
    if (!source) errors.push(`Unknown key: ${key}`)
    else if (slots(value) !== slots(source)) errors.push(`Placeholders differ: ${key}`)
  }
  for (const key of Object.keys(data).filter(key => /_other$/.test(key))) {
    for (const category of new Intl.PluralRules(code).resolvedOptions().pluralCategories) {
      if (!data[baseKey(key) + '_' + category]) errors.push(`Missing plural form: ${baseKey(key)}_${category}`)
    }
  }
  const missing = Object.keys(reference).filter(key => key !== '_meta' && baseKey(key) === key && !data[key])
  return { errors, missing }
}

export function checkSourceText(source, filename, reference) {
  const errors = []
  const check = key => {
    if (!isStableKey(key)) errors.push(`${filename}: source text is not a stable key: ${key}`)
    else if (!Object.hasOwn(reference, key)) errors.push(`${filename}: unknown translation key: ${key}`)
  }
  if (filename.endsWith('.rs')) {
    // Native descriptions read the exact same flat IDs as React. Do not inspect raw OS errors.
    const pattern = filename.endsWith('localization.rs') ? /\btext\(\s*[^,]+,\s*"([^"\n]+)"/g : /localization::text\(\s*[^,]+,\s*"([^"\n]+)"/g
    for (const match of source.matchAll(pattern)) check(match[1])
    return errors
  }
  const ast = ts.createSourceFile(filename, source, ts.ScriptTarget.Latest, true, filename.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  function literals(node) {
    if (ts.isStringLiteralLike(node)) check(node.text)
    else if (ts.isConditionalExpression(node)) { literals(node.whenTrue); literals(node.whenFalse) }
  }
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 't' && node.arguments[0]) literals(node.arguments[0])
    if (ts.isJsxText(node)) {
      const text = node.text.replace(/\s+/g, ' ').trim()
      if (/[A-Za-z]{2}/.test(text) && !['iPak', 'iP', 'pip'].includes(text)) errors.push(`${filename}: untranslated JSX text: ${text}`)
    }
    if (ts.isJsxAttribute(node) && ['title', 'placeholder', 'aria-label', 'description', 'eyebrow', 'message'].includes(node.name.text) && node.initializer && ts.isStringLiteral(node.initializer) && /[A-Za-z]/.test(node.initializer.text)) errors.push(`${filename}: untranslated attribute: ${node.initializer.text}`)
    ts.forEachChild(node, visit)
  }
  visit(ast)
  return errors
}
export function checkSourceMessages(reference) {
  const files = []
  function collect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const name = path.join(directory, entry.name)
      if (entry.isDirectory()) collect(name)
      else if (/\.(?:tsx?|rs)$/.test(name) && !/\.test\.ts$/.test(name)) files.push(name)
    }
  }
  for (const directory of ['src', 'src-tauri/src', 'crates/ipak-core/src']) collect(path.join(root, directory))
  return files.flatMap(file => checkSourceText(fs.readFileSync(file, 'utf8'), path.relative(root, file), reference))
}
export function checkAll() {
  const reference = parseLanguage(fs.readFileSync(path.join(directory, 'en.json'), 'utf8'), 'en.json')
  const failures = checkSourceMessages(reference)
  for (const filename of fs.readdirSync(directory).filter(f => f.endsWith('.json'))) {
    const code = filename.slice(0, -5)
    try {
      if (!/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(code)) throw Error('Use a BCP 47 language filename, for example fr.json or pt-BR.json')
      Intl.getCanonicalLocales(code)
      const data = parseLanguage(fs.readFileSync(path.join(directory, filename), 'utf8'), filename)
      const { errors, missing } = validateLanguage(data, reference, code)
      if (['en', 'uz'].includes(code) && missing.length) errors.push(`Required language has ${missing.length} missing messages`)
      for (const [key, value] of Object.entries(data)) if (key !== '_meta' && /<\/?[A-Za-z][^>]*>/.test(value)) errors.push(`HTML is not supported: ${key}`)
      if (code === 'uz') for (const [key, value] of Object.entries(data)) if (key !== '_meta' && /[og][‘’ʻ'`]|\b(?:sh|ch)/i.test(value)) errors.push(`Use the 2026 Uzbek alphabet: ${key}`)
      if (errors.length) failures.push(...errors.map(error => `${filename}: ${error}`))
      const total = Object.keys(reference).filter(key => key !== '_meta' && baseKey(key) === key).length
      console.log(`${filename}: ${total - missing.length}/${total} base messages${missing.length ? ' (English fallback for missing messages)' : ''}`)
    } catch (error) { failures.push(`${filename}: ${error.message}`) }
  }
  if (failures.length) throw Error(failures.join('\n'))
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { checkAll() } catch (error) { console.error(error.message); process.exitCode = 1 }
}
