import { invoke } from '@tauri-apps/api/core'
import { previewDashboard } from '../data/catalog'
import type { Dashboard, InstallPlan, Preferences } from './types'
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export const defaultPreferences: Preferences = { theme: 'dark', compact: false, reduceMotion: false }
export async function getDashboard(): Promise<Dashboard> { return isDesktop ? invoke('get_dashboard') : { ...previewDashboard, scannedAt: Date.now() / 1000 } }
export async function getPreferences(): Promise<Preferences> { if (isDesktop) return invoke('get_preferences'); try { return { ...defaultPreferences, ...JSON.parse(localStorage.getItem('ipak-preferences') || '{}') } } catch { return defaultPreferences } }
export async function savePreferences(preferences: Preferences): Promise<void> { if (isDesktop) return invoke('save_preferences', { preferences }); localStorage.setItem('ipak-preferences', JSON.stringify(preferences)) }
export async function getInstallPlan(manager: string, packageId: string): Promise<InstallPlan> { return getOperationPlan({ manager, package: packageId, action: 'install' }) }
export function platformName(platform: string) { return ({ macos: 'macOS', windows: 'Windows', linux: 'Linux' } as Record<string, string>)[platform] || 'Local system' }
export function archName(platform: string, arch: string) { if (arch === 'aarch64') return platform === 'macos' ? 'Apple Silicon' : 'ARM64'; if (arch === 'x86_64') return platform === 'macos' ? 'Intel' : 'x64'; return arch }
export async function getOperationPlan(request: import('./types').OperationRequest): Promise<InstallPlan> {
  if (isDesktop) return invoke('get_operation_plan', { request })
  const { manager, package: id, action } = request
  let executable: string, args: string[]
  switch (manager) {
    case 'homebrew': executable = 'brew'; args = [action === 'remove' ? 'uninstall' : action === 'update' ? 'upgrade' : 'install', '--formula', '--', id]; break
    case 'macports': executable = 'port'; args = ['-N', action === 'remove' ? 'uninstall' : action === 'update' ? 'upgrade' : 'install', id]; break
    case 'apt': executable = 'apt-get'; args = action === 'remove' ? ['-y', 'remove', '--', id] : ['-y', '--no-remove', 'install', ...(action === 'update' ? ['--only-upgrade'] : []), '--', id]; break
    case 'winget': executable = 'winget.exe'; args = [action === 'remove' ? 'uninstall' : action === 'update' ? 'upgrade' : 'install', '--id', id, '--exact', '--disable-interactivity']; break
    default: throw Error('Unsupported manager')
  }
  return { manager, executable, args, requiresElevation: ['apt','macports'].includes(manager), executableEnabled: false }
}
export async function startOperation(request: import('./types').OperationRequest): Promise<number> { if (!isDesktop) throw Error('Open the desktop app to change packages. Browser preview never executes commands.'); return invoke('start_operation', { request }) }
export async function getOperation(): Promise<import('./types').Operation | null> { return isDesktop ? invoke('get_operation') : null }
export async function cancelOperation(id: number): Promise<void> { if (!isDesktop) throw Error('Desktop only'); return invoke('cancel_operation', { id }) }

export async function forgetAdministratorPassword(): Promise<void> { if (!isDesktop) throw Error('Saved passwords are managed only in the desktop app.'); return invoke('forget_administrator_password') }

export async function getAdminSession(): Promise<boolean> { return isDesktop ? invoke('get_admin_session') : false }
export async function revokeAdminSession(): Promise<void> { if (isDesktop) return invoke('revoke_admin_session') }
