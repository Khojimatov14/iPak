// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from './App'
import type { Operation } from './lib/types'
const mocks = vi.hoisted(() => ({ start: vi.fn(), support: vi.fn(async () => {}), current: null as Operation | null }))
vi.mock('./lib/bridge', () => ({
  supportProject: mocks.support,
  setNativeLanguage: vi.fn(async () => {}), isDesktop: true, defaultPreferences: { theme: 'dark', compact: false, reduceMotion: false }, platformName: () => 'macOS', archName: () => 'Intel',
  getDashboard: async () => ({ platform: 'macos', arch: 'x86_64', scannedAt: 1, managers: [{ id: 'macports', name: 'MacPorts', available: true, version: '2.12', packageCount: 1, error: null }], packages: [{ id: 'macports:jq', name: 'jq', manager: 'macports', version: '1.7.1' }] }),
  getPreferences: async () => ({ theme: 'dark', compact: false, reduceMotion: false }), savePreferences: vi.fn(),
  searchPackages: async () => ({ packages: [{ id: 'macports:jq', package: 'jq', name: 'jq', manager: 'macports', description: 'JSON tools', category: 'sysutils', version: '1.8.2' }, { id: 'macports:ffmpeg', package: 'ffmpeg', name: 'ffmpeg', manager: 'macports', description: 'Media tools', category: 'multimedia', version: '8' }], issues: [], truncated: false }),
  getUpdates: async () => ({ packages: [{ manager: 'macports', package: 'jq', installedVersion: '1.7.1', availableVersion: '1.8.2' }], issues: [], checkedManagers: ['macports'] }),
  startOperation: mocks.start, getOperation: async () => mocks.current, cancelOperation: vi.fn(), getAdminSession: async () => false, revokeAdminSession: vi.fn(), forgetAdministratorPassword: vi.fn(),
}))
it('starts real qualified actions directly and opens only the bottom progress card', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  mocks.start.mockImplementation(async request => { mocks.current = { id: 1, request, status: 'running', phase: 'downloading', message: '' }; return 1 })
  try {
    await act(async () => root.render(createElement(App))); await act(async () => { await vi.advanceTimersByTimeAsync(20) })
    expect(mocks.support).not.toHaveBeenCalled()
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
