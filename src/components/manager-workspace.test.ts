// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ManagerWorkspace } from './manager-workspace'
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => [{ manager: 'macports', currentVersion: '2.9', availableVersion: '2.10', issue: null }] }))
const mocks = vi.hoisted(() => ({ open: vi.fn(async () => {}) }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, openManagerInstall: mocks.open }))
it('offers a manager update only for an actual reported candidate', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host); const update = vi.fn(async () => {})
  try {
    await act(async () => root.render(createElement(ManagerWorkspace, { managers: ['macports', 'homebrew'].map(id => ({ id, name: id, available: true, version: '2.9', packageCount: 1, error: null })), busy: false, revision: 0, onExplore: vi.fn(), onUpdate: update, onRefresh: async () => {} })))
    const buttons = [...host.querySelectorAll('button')].filter(b => b.textContent?.includes('Update manager')); expect(buttons).toHaveLength(1)
    await act(async () => buttons[0].click()); expect(update).toHaveBeenCalledWith({ manager: 'macports', package: 'macports', action: 'managerupdate' })
  } finally { await act(async () => root.unmount()); host.remove() }
})
it('opens official installation instructions for a missing manager without starting an install operation', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host); const operation = vi.fn()
  try {
    await act(async () => root.render(createElement(ManagerWorkspace, { managers: [{ id: 'homebrew', name: 'Homebrew', available: false, version: null, packageCount: 0, error: null }], busy: false, revision: 0, onExplore: vi.fn(), onUpdate: operation, onRefresh: async () => {} })))
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Install Homebrew"]')!.click())
    expect(mocks.open).toHaveBeenCalledExactlyOnceWith('homebrew'); expect(operation).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()) }
})
