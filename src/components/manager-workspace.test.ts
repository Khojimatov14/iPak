// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ManagerWorkspace } from './manager-workspace'
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => [{ manager: 'macports', currentVersion: '2.9', availableVersion: mocks.issue ? null : '2.10', issue: mocks.issue }] }))
const mocks = vi.hoisted(() => ({ open: vi.fn(async () => {}), issue: null as string | null }))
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

it('shows a helpful safe manager-update failure without exposing raw responses or a false update action', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(ManagerWorkspace, { managers: [{ id: 'macports', name: 'MacPorts', available: true, version: 'Version: 2.12.7', packageCount: 32, error: null }], busy: false, revision: 0, onExplore: vi.fn(), onUpdate: vi.fn(), onRefresh: async () => {} })))
    mocks.issue = 'rateLimited'
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Check connections'))!.click())
    expect(host.querySelector('.manager-error')?.textContent).toContain('temporarily busy')
    expect(host.textContent).not.toContain('Update manager')
    mocks.issue = 'HTTP 403 private-response: /Users/private/project'
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Check connections'))!.click())
    expect(host.querySelector('.manager-error')?.textContent).toContain('temporarily unavailable')
    expect(host.textContent).not.toMatch(/HTTP 403|private-response|Users\/private/)
    expect(host.textContent).toContain('32 packages')
  } finally { mocks.issue = null; await act(async () => root.unmount()) }
})
