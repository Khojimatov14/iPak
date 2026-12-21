import i18n from 'i18next'
import english from '../locales/en.json'
import type { TranslationKey } from './translation-types'
export type { TranslationKey } from './translation-types'
import { initReactI18next } from 'react-i18next'

type LanguageFile = { _meta: { name: string; direction: 'ltr' | 'rtl' }; [key: string]: unknown }
const files = import.meta.glob<LanguageFile>('../locales/*.json', { eager: true, import: 'default' })
export const languages = Object.entries(files).map(([path, file]) => ({ code: path.split('/').pop()!.replace('.json', ''), name: file._meta.name, direction: file._meta.direction, messages: Object.fromEntries(Object.entries(file).filter(([key]) => key !== '_meta')) }))
export function resolveLanguage(preference = 'system', systemLanguages: readonly string[] = typeof navigator === 'undefined' ? ['en'] : navigator.languages): string {
  const codes = languages.map(l => l.code)
  const candidates = preference === 'system' ? systemLanguages : [preference]
  for (const candidate of candidates) { const normalized = candidate.replaceAll('_', '-').toLowerCase(); const exact = codes.find(code => code.toLowerCase() === normalized); if (exact) return exact; const base = codes.find(code => code.toLowerCase() === normalized.split('-')[0]); if (base) return base }
  return 'en'
}
void i18n.use(initReactI18next).init({ resources: Object.fromEntries(languages.map(l => [l.code, { translation: l.messages }])), lng: 'en', fallbackLng: 'en', keySeparator: false, nsSeparator: false, initAsync: false, interpolation: { escapeValue: false }, react: { useSuspense: false } })
export function applyLanguage(preference: string) { const language = resolveLanguage(preference); void i18n.changeLanguage(language); if (typeof document !== 'undefined') { document.title = 'iPak — ' + t("app.documentTitle"); document.documentElement.lang = language; document.documentElement.dir = languages.find(l => l.code === language)?.direction || 'ltr' } }
export function t(key: TranslationKey, values?: Record<string, unknown>): string { return String(i18n.t(key, values || {})) }
export function operationTitle(action: string, status: string, name: string) {
  const kind = action === 'remove' ? 'remove' : action === 'install' ? 'install' : 'update'
  const keys = { install: ["operations.titles.installing", "operations.titles.installed", "operations.titles.installFailed"], remove: ["operations.titles.removing", "operations.titles.removed", "operations.titles.removeFailed"], update: ["operations.titles.updating", "operations.titles.updated", "operations.titles.updateFailed"] } as const
  return t(status === 'cancelled' ? "operations.titles.stopped" : keys[kind][status === 'succeeded' ? 1 : status === 'failed' ? 2 : 0], { name })
}
export function userError(_error?: unknown): string { return t("errors.requestFailed") }
export { i18n }

const operationMessages: Record<string, TranslationKey> = {
  'operation.succeeded': "operations.messages.succeeded",
  'operation.cancelled': "operations.messages.cancelled",
  'operation.pythonManaged': "operations.messages.pythonManaged",
  'operation.pythonReadOnly': "operations.messages.pythonReadOnly",
  'operation.authorization': "operations.messages.authorization",
  'operation.network': "operations.messages.network",
  'operation.dependencies': "operations.messages.dependencies",
  'operation.failed': "operations.messages.failed"
}
export function operationMessage(operation: { messageKey?: string; message?: string; status?: string }): string {
  const code = operation.messageKey || (operation.status ? 'operation.' + operation.status : '')
  const key = operationMessages[code]
  return key ? t(key) : userError()
}
export function isTranslationKey(key: unknown): key is TranslationKey {
  return typeof key === 'string' && key !== '_meta' && Object.hasOwn(english, key)
}

const managerUpdateMessages: Record<string, TranslationKey> = {
  network: 'managers.errors.network', timedOut: 'managers.errors.timedOut', rateLimited: 'managers.errors.busy',
  serviceUnavailable: 'managers.errors.unavailable', invalidRelease: 'managers.errors.information',
  installedVersion: 'managers.errors.installedVersion', packageCheck: 'managers.errors.packages',
}
export function managerUpdateMessage(issue: unknown): string {
  const key = typeof issue === 'string' && Object.hasOwn(managerUpdateMessages, issue) ? managerUpdateMessages[issue] : 'managers.errors.unavailable'
  return t(key)
}
