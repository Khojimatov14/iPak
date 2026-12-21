import { t } from './i18n'
import { invoke } from '@tauri-apps/api/core'
import { catalog, previewDashboard, previewManagerLinks } from '../data/catalog'
import type { Dashboard, Operation, OperationRequest, Preferences, SearchReport, UpdateReport } from './types'
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export const defaultPreferences: Preferences = { theme: 'dark', compact: false, reduceMotion: false, language: 'system' }
export async function getDashboard(): Promise<Dashboard> { return isDesktop ? invoke('get_dashboard') : { ...previewDashboard, scannedAt: Date.now() / 1000 } }
export async function getPreferences(): Promise<Preferences> { if (isDesktop) return invoke('get_preferences'); try { return { ...defaultPreferences, ...JSON.parse(localStorage.getItem('ipak-preferences') || '{}') } } catch { return defaultPreferences } }
export async function savePreferences(preferences: Preferences): Promise<void> { if (isDesktop) return invoke('save_preferences', { preferences }); localStorage.setItem('ipak-preferences', JSON.stringify(preferences)) }
export function platformName(platform: string) { return ({ macos: 'macOS', windows: 'Windows', linux: 'Linux' } as Record<string, string>)[platform] || t("platform.localSystem") }
export function archName(platform: string, arch: string) { if (arch === 'aarch64') return platform === 'macos' ? 'Apple Silicon' : 'ARM64'; if (arch === 'x86_64') return platform === 'macos' ? 'Intel' : 'x64'; return arch }
export async function searchPackages(query: string, manager: string): Promise<SearchReport> {
  if (isDesktop) return invoke('search_packages', { query, manager: manager === 'all' ? null : manager })
  const q = query.toLowerCase().trim()
  return { packages: catalog.filter(p => !q || `${p.name} ${t(p.descriptionKey)}`.toLowerCase().includes(q)).map(p => ({ id: `homebrew:${p.command}`, package: p.command, name: p.name, manager: 'homebrew', description: t(p.descriptionKey), descriptionKey: p.descriptionKey, version: null, category: p.category })), issues: [], truncated: false }
}
export async function getUpdates(): Promise<UpdateReport> { return isDesktop ? invoke('get_updates') : { packages: [], issues: [], checkedManagers: ['homebrew'] } }
export async function startOperation(request: OperationRequest): Promise<number> { if (!isDesktop) throw Error(t("errors.desktopPackagesRequired")); return invoke('start_operation', { request }) }
export async function getOperation(): Promise<Operation | null> { return isDesktop ? invoke('get_operation') : null }
export async function cancelOperation(id: number): Promise<void> { if (!isDesktop) throw Error(t("errors.desktopOnly")); return invoke('cancel_operation', { id }) }
export async function forgetAdministratorPassword(): Promise<void> { if (!isDesktop) throw Error(t("errors.desktopCredentialsRequired")); return invoke('forget_administrator_password') }
export async function getAdminSession(): Promise<boolean> { return isDesktop ? invoke('get_admin_session') : false }
export async function revokeAdminSession(): Promise<void> { if (isDesktop) return invoke('revoke_admin_session') }

export async function supportProject(): Promise<void> {
  if (isDesktop) return invoke('open_sponsor_page')
  window.open('https://github.com/sponsors/Khojimatov14', '_blank', 'noopener,noreferrer')
}

export async function openManagerInstall(manager: string): Promise<void> {
  if (isDesktop) return invoke('open_manager_install', { manager })
  const url = previewManagerLinks[manager]
  if (!url) throw Error('Unknown preview package manager')
  window.open(url, '_blank', 'noopener,noreferrer')
}

export async function reportIssue(): Promise<void> {
  if (isDesktop) return invoke('open_issue_report')
  window.open('https://github.com/Khojimatov14/iPak/issues/new?template=bug-report.yml', '_blank', 'noopener,noreferrer')
}

export async function setNativeLanguage(language: string): Promise<void> { if (isDesktop) await invoke('set_ui_language', { language }) }

export async function openTranslationGuide(): Promise<void> {
  if (isDesktop) return invoke('open_translation_guide')
  window.open('https://github.com/Khojimatov14/iPak/blob/main/docs/TRANSLATING.md', '_blank', 'noopener,noreferrer')
}

export interface WindowsStoreStatus { supported: boolean; decision: 'unknown' | 'declined' | 'accepted' }
export async function getWindowsStoreStatus(): Promise<WindowsStoreStatus> {
  return isDesktop ? invoke('get_windows_store_status') : { supported: false, decision: 'unknown' }
}
export async function setWindowsStoreConsent(accept: boolean): Promise<WindowsStoreStatus> {
  if (!isDesktop) throw Error('Microsoft Store consent requires the Windows app')
  return invoke('set_windows_store_consent', { accept })
}
export async function openWindowsStoreTerms(): Promise<void> {
  if (isDesktop) return invoke('open_windows_store_terms')
  window.open('https://aka.ms/microsoft-store-terms-of-transaction', '_blank', 'noopener,noreferrer')
}

export async function openAppReleases(): Promise<void> {
  if (isDesktop) return invoke('open_app_releases')
  window.open('https://github.com/Khojimatov14/iPak/releases/latest', '_blank', 'noopener,noreferrer')
}
