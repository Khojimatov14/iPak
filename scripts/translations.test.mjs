import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkSourceText, isStableKey, parseLanguage, validateLanguage } from './check-translations.mjs'
const metadata = { name: 'English', direction: 'ltr' }
const reference = { _meta: metadata, 'packages.actions.installLabel': 'Install {{name}}', 'common.actions.cancel': 'Cancel' }

test('rejects duplicate keys, malformed metadata and broken interpolation', () => {
  assert.throws(() => parseLanguage('{"_meta":{"name":"X","direction":"ltr"},"common.actions.cancel":"A","common.actions.cancel":"B"}', 'x.json'), /duplicate key/)
  assert.throws(() => parseLanguage('{"_meta":{"name":"","direction":"ltr"}}', 'x.json'), /_meta/)
  const result = validateLanguage({ 'packages.actions.installLabel': 'Installer {{package}}', 'common.unknown': 'X' }, reference, 'fr')
  assert.equal(result.errors.length, 2)
})
test('partial languages use fallback, while plural categories follow each language', () => {
  const result = validateLanguage({ 'common.actions.cancel': 'Annuler' }, reference, 'fr')
  assert.deepEqual(result.errors, []); assert.deepEqual(result.missing, ['packages.actions.installLabel'])
  const plural = validateLanguage({ 'packages.count_other': '{{count}} items' }, { 'packages.count': '{{count}} items' }, 'ar')
  assert(plural.errors.some(e => e.includes('packages.count_few')))
})
test('accepts named IDs and rejects English sentences as keys in every language', () => {
  for (const key of ['catalog.zstd.description', 'settings.language.label', 'packages.count_one']) assert(isStableKey(key))
  for (const key of ['Install', 'Fast file compression.', '{{count}} packages', 'catalog..description']) {
    assert(!isStableKey(key))
    assert.throws(() => parseLanguage(JSON.stringify({ _meta: metadata, [key]: 'Text' }), 'en.json'), /stable namespaced key/)
  }
})
test('editing English wording does not invalidate another language or change its ID', () => {
  const translated = { _meta: metadata, 'catalog.zstd.description': 'Fayllarni tezkor siqiş.' }
  const before = { 'catalog.zstd.description': 'Fast file compression.' }
  const after = { 'catalog.zstd.description': 'Compress your files quickly.' }
  assert.deepEqual(validateLanguage(translated, before, 'uz'), validateLanguage(translated, after, 'uz'))
  assert.deepEqual(validateLanguage(translated, after, 'uz').errors, [])
  const renamed = { 'catalog.zstd.summary': after['catalog.zstd.description'] }
  assert(validateLanguage(translated, renamed, 'uz').errors.some(e => e.includes('Unknown key')))
})
test('source validation rejects sentence lookups and missing IDs in React and Rust', () => {
  assert.deepEqual(checkSourceText("t('common.actions.cancel')", 'example.ts', reference), [])
  assert.match(checkSourceText("t('Cancel')", 'example.ts', reference)[0], /not a stable key/)
  assert.match(checkSourceText("t('common.missing')", 'example.ts', reference)[0], /unknown translation key/)
  assert.match(checkSourceText('localization::text(&language, "Choose a Python project")', 'native.rs', reference)[0], /not a stable key/)
})
