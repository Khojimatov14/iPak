// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { dashboardSnapshots, catalogSnapshots, updateSnapshots } from './lib/package-snapshots'
import type { Operation } from './lib/types'
const mocks = vi.hoisted(() => ({ start: vi.fn(), support: vi.fn(async () => {}), current: null as Operation | null, inventoryCount: 1, inventoryFails: false, searchFails: false }))
vi.mock('./lib/bridge', () => ({
  supportProject: mocks.support,
  setNativeLanguage: vi.fn(async () => {}), isDesktop: true, defaultPreferences: { theme: 'dark', compact: false, reduceMotion: false }, platformName: () => 'macOS', archName: () => 'Intel',
  getDashboard: async () => { if (mocks.inventoryFails) throw Error('offline'); return ({ platform: 'macos', arch: 'x86_64', scannedAt: 1, managers: [{ id: 'macports', name: 'MacPorts', available: true, version: '2.12', packageCount: mocks.inventoryCount, error: null }], packages: Array.from({ length: mocks.inventoryCount }, (_, i) => ({ id: i ? `macports:pkg-${i}` : 'macports:jq', name: i ? `pkg-${i}` : 'jq', manager: 'macports', version: '1.7.1' })) }) },
  getPreferences: async () => ({ theme: 'dark', compact: false, reduceMotion: false }), savePreferences: vi.fn(),
  searchPackages: async () => mocks.searchFails ? ({ packages: [], issues: [{ manager: 'macports', message: 'raw command exit 42' }], truncated: false }) : ({ packages: [{ id: 'macports:jq', package: 'jq', name: 'jq', manager: 'macports', description: 'JSON tools', category: 'sysutils', version: '1.8.2' }, { id: 'macports:ffmpeg', package: 'ffmpeg', name: 'ffmpeg', manager: 'macports', description: 'Media tools', category: 'multimedia', version: '8' }], issues: [], truncated: false }),
  getUpdates: async () => ({ packages: [{ manager: 'macports', package: 'jq', installedVersion: '1.7.1', availableVersion: '1.8.2' }], issues: [], checkedManagers: ['macports'] }),
  startOperation: mocks.start, getOperation: async () => mocks.current, cancelOperation: vi.fn(), getAdminSession: async () => false, revokeAdminSession: vi.fn(), forgetAdministratorPassword: vi.fn(),
}))
beforeEach(() => { localStorage.clear(); for (const cache of [dashboardSnapshots, catalogSnapshots, updateSnapshots]) for (const key of cache.keys()) cache.forget(key) })
it('starts real qualified actions directly and opens only the bottom progress card', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  mocks.start.mockImplementation(async request => { mocks.current = { id: 1, request, status: 'running', phase: 'downloading', message: '' }; return 1 })
  try {
    await act(async () => root.render(createElement(App))); await act(async () => { await vi.advanceTimersByTimeAsync(20) })
    expect(mocks.support).not.toHaveBeenCalled()
    expect(host.textContent).not.toContain('Personal workspace')
    expect(host.querySelector('.topbar .global-search')).toBeNull()
    expect(host.querySelector('.topbar [aria-label="Open settings"]')).toBeNull()
    expect(host.querySelector('.collection-controls .global-search + button')?.getAttribute('aria-label')).toBe('Pinned packages')
    expect(host.querySelector('.topbar .support-button')).not.toBeNull()
    const support = [...host.querySelectorAll('button')].find(button => button.textContent === 'Support iPak')!
    await act(async () => support.click())
    expect(mocks.support).toHaveBeenCalledExactlyOnceWith()
    mocks.support.mockRejectedValueOnce(new Error('Browser unavailable'))
    await act(async () => support.click())
    expect(host.textContent).toContain('Could not open your browser')
    expect(host.querySelector('[aria-label="Update jq"]')).not.toBeNull(); expect(host.querySelector('[aria-label="Remove jq"]')).not.toBeNull(); expect(host.querySelector('[aria-label="Install jq"]')).toBeNull()
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Install ffmpeg"]')!.click())
    expect(mocks.start).toHaveBeenCalledWith({ manager: 'macports', package: 'ffmpeg', action: 'install' }); expect(document.querySelector('[role=dialog]')).toBeNull(); expect(host.querySelector('pre,code')).toBeNull(); expect(host.textContent).not.toContain('Review install'); expect(host.querySelector('[aria-label="Package progress"]')?.textContent).toContain('Installing ffmpeg'); expect(host.querySelector<HTMLButtonElement>('[aria-label="Update jq"]')?.disabled).toBe(true)
  } finally { await act(async () => root.unmount()); host.remove(); mocks.current = null; vi.useRealTimers() }
})
it.each([2, 5, 12, 13, 25])('paginates %i installed packages only when the first page is full', async count => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers(); mocks.inventoryCount = count
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(App)))
    await act(async () => { await vi.advanceTimersByTimeAsync(20) })
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Installed"]')!.click())
    Object.assign(host.querySelector('.inventory-collection')!.closest('section')!, { scrollIntoView: vi.fn() })
    expect(host.querySelectorAll('.inventory-collection .package-tile')).toHaveLength(Math.min(count, 12))
    const pagination = host.querySelector<HTMLElement>('[aria-label="Installed package pages"]')
    expect(!!pagination).toBe(count > 12)
    if (pagination) {
      await act(async () => [...pagination.querySelectorAll('button')].at(-1)!.click())
      expect(host.querySelectorAll('.inventory-collection .package-tile')).toHaveLength(Math.min(count - 12, 12))
      expect(host.querySelector('.inventory-collection')?.textContent).toContain('pkg-12')
      expect(pagination.querySelector('[aria-current="page"]')?.textContent).toBe('2')
    }
    for (const label of ['Managers', 'Python environments', 'Activity']) {
      await act(async () => host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click())
      expect(host.querySelector('.global-search')).toBeNull()
    }
  } finally { await act(async () => root.unmount()); host.remove(); mocks.inventoryCount = 1; vi.useRealTimers() }
})

it('keeps installed rows on a failed refresh and does not claim the scan succeeded in Activity', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(App)))
    await act(async () => { await vi.advanceTimersByTimeAsync(20) })
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Installed"]')!.click())
    mocks.inventoryFails = true
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === 'Refresh')!.click())
    expect(host.querySelectorAll('.inventory-collection .package-tile')).toHaveLength(1)
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Activity"]')!.click())
    expect(host.querySelector('.activity-list')).toBeNull()
  } finally { mocks.inventoryFails = false; await act(async () => root.unmount()); vi.useRealTimers() }
})

it('shows a friendly incomplete search instead of no matches on manager failure', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers(); mocks.searchFails = true
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(App)))
    await act(async () => { await vi.advanceTimersByTimeAsync(20) })
    expect(host.textContent).toContain('Search could not be completed')
    expect(host.textContent).not.toContain('Nothing here just yet')
    expect(host.textContent).not.toContain('Try another package name')
    expect(host.textContent).not.toContain('raw command exit 42')
    expect(host.querySelector('pre,code')).toBeNull()
  } finally { mocks.searchFails = false; await act(async () => root.unmount()); vi.useRealTimers() }
})
