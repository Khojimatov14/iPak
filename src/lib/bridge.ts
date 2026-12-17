import { invoke } from '@tauri-apps/api/core'
import { previewDashboard } from '../data/catalog'
import type { Dashboard, InstallPlan, Preferences } from './types'
export const isDesktop = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window
export const defaultPreferences: Preferences = { theme: 'dark', compact: false, reduceMotion: false }
export async function getDashboard(): Promise<Dashboard> { return isDesktop ? invoke('get_dashboard') : { ...previewDashboard, scannedAt: Date.now() / 1000 } }
export async function getPreferences(): Promise<Preferences> { if (isDesktop) return invoke('get_preferences'); try { return { ...defaultPreferences, ...JSON.parse(localStorage.getItem('ipak-preferences') || '{}') } } catch { return defaultPreferences } }
export async function savePreferences(preferences: Preferences): Promise<void> { if (isDesktop) return invoke('save_preferences', { preferences }); localStorage.setItem('ipak-preferences', JSON.stringify(preferences)) }
export async function getInstallPlan(manager: string, packageId: string): Promise<InstallPlan> { if (isDesktop) return invoke('get_install_plan', { manager, package: packageId }); const definitions: Record<string, [string, string[], boolean]> = { homebrew: ['brew', ['install', '--formula', packageId], false], macports: ['port', ['install', packageId], true], apt: ['apt-get', ['install', '--', packageId], true], winget: ['winget', ['install', '--id', packageId, '--exact'], false] }; const entry = definitions[manager]; if (!entry) throw Error('Unsupported manager'); return { manager, executable: entry[0], args: entry[1], requiresElevation: entry[2], executableEnabled: false } }
export function platformName(platform: string) { return ({ macos: 'macOS', windows: 'Windows', linux: 'Linux' } as Record<string, string>)[platform] || 'Local system' }
export function archName(platform: string, arch: string) { if (arch === 'aarch64') return platform === 'macos' ? 'Apple Silicon' : 'ARM64'; if (arch === 'x86_64') return platform === 'macos' ? 'Intel' : 'x64'; return arch }
