// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { useTranslation } from 'react-i18next'
import { applyLanguage, i18n, languages, managerUpdateMessage, operationMessage, operationTitle, resolveLanguage, t } from './i18n'
afterEach(() => applyLanguage('en'))
it('discovers bundled language files and resolves exact, regional and unsupported preferences', () => {
  expect(languages.map(l => l.code)).toEqual(expect.arrayContaining(['en', 'uz']))
  expect(languages.find(l => l.code === 'uz')?.name).toBe('Özbekça')
  expect(resolveLanguage('system', ['fr-CA', 'uz-UZ', 'en'])).toBe('uz')
  expect(resolveLanguage('uz_UZ')).toBe('uz')
  expect(resolveLanguage('missing')).toBe('en')
})
it('renders the requested alphabet, preserves values and handles English singular/plural', () => {
  applyLanguage('uz')
  expect(t("common.actions.install")).toBe('Örnatiş'); expect(t("common.actions.remove")).toBe('Öçiriş')
  expect(operationTitle('install', 'running', 'jq')).toBe('jq örnatilmoqda')
  expect(operationTitle('managerupdate', 'failed', 'MacPorts')).toBe('MacPortsʼni yangilab bölmadi')
  expect(t("packages.installedVersion", { version: '2.0.1' })).toContain('2.0.1')
  expect(document.documentElement.lang).toBe('uz'); expect(document.documentElement.dir).toBe('ltr')
  applyLanguage('en')
  expect(t("packages.count", { count: 1 })).toBe('1 package')
  expect(t("packages.count", { count: 2 })).toBe('2 packages')
})
it('falls back to English for a partial language and uses structured operation results', () => {
  i18n.addResourceBundle('fr', 'translation', { 'common.actions.install': 'Installer' })
  void i18n.changeLanguage('fr')
  expect(t("common.actions.install")).toBe('Installer'); expect(t("common.actions.cancel")).toBe('Cancel')
  applyLanguage('uz')
  const message = operationMessage({ messageKey: 'operation.network', message: 'raw stderr and private path' })
  expect(message).toContain('Internet'); expect(message).not.toContain('stderr')
  expect(operationMessage({ messageKey: 'unknown.code', message: '/private/project-secret' })).not.toContain('project-secret')
})
it('updates mounted components immediately when language changes', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host)
  function Label() { useTranslation(); return createElement('button', null, t("common.actions.install")) }
  try {
    await act(async () => root.render(createElement(Label)))
    expect(host.textContent).toBe('Install')
    await act(async () => applyLanguage('uz'))
    expect(host.textContent).toBe('Örnatiş')
    await act(async () => applyLanguage('en'))
    expect(host.textContent).toBe('Install')
  } finally { await act(async () => root.unmount()) }
})

it('keeps translations and package descriptions attached to stable IDs after English copy edits', () => {
  const key = 'catalog.zstd.description'
  const original = i18n.getResource('en', 'translation', key) as string
  try {
    i18n.addResource('en', 'translation', key, 'Compress files efficiently.')
    applyLanguage('en')
    expect(t(key)).toBe('Compress files efficiently.')
    applyLanguage('uz')
    expect(t(key)).toBe('Fayllarni tezkor siqiş.')
  } finally { i18n.addResource('en', 'translation', key, original) }
})

it('treats external manager descriptions as data and translates only explicit app description IDs', async () => {
  const { packageDescription } = await import('./packages')
  const { isTranslationKey } = await import('./i18n')
  applyLanguage('uz')
  expect(packageDescription({ description: 'Fast file compression.' })).toBe('Fast file compression.')
  expect(packageDescription({ description: 'catalog.zstd.description' })).toBe('catalog.zstd.description')
  expect(packageDescription({ description: 'Manager text', descriptionKey: 'catalog.zstd.description' })).toBe('Fayllarni tezkor siqiş.')
  expect(isTranslationKey('Fast file compression.')).toBe(false)
  expect(isTranslationKey('catalog.zstd.description')).toBe(true)
  expect(isTranslationKey('_meta')).toBe(false)
})

// These are compile-time API checks, verified by pnpm build.
if (false) {
  // @ts-expect-error Display wording is not a TranslationKey.
  t('Fast file compression.')
  // @ts-expect-error Misspelled named keys must fail the build.
  t('catalog.zstd.descripton')
}

it('shows only translated manager-check messages, never HTTP output, paths, or unknown error text', () => {
  for (const language of ['en', 'uz']) {
    applyLanguage(language)
    const busy = managerUpdateMessage('rateLimited')
    expect(busy).toBe(t('managers.errors.busy'))
    for (const raw of ['HTTP 403 API rate limit exceeded for 192.0.2.1', '/Users/private/project stderr stack trace', { message: 'raw exception' }, 'constructor', '__proto__']) {
      expect(managerUpdateMessage(raw)).toBe(t('managers.errors.unavailable'))
      expect(managerUpdateMessage(raw)).not.toMatch(/403|192\.0|stderr|stack trace|private|exception/)
    }
    for (const code of ['network','timedOut','serviceUnavailable','invalidRelease','installedVersion','packageCheck']) expect(managerUpdateMessage(code)).not.toBe(code)
  }
})
