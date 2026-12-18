// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ManagerWorkspace } from './manager-workspace'
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => [{ manager: 'macports', currentVersion: '2.9', availableVersion: '2.10', issue: null }] }))
vi.mock('../lib/bridge', () => ({ isDesktop: true }))
it('offers a manager update only for an actual reported candidate', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host); const update = vi.fn(async () => {})
  try {
    await act(async () => root.render(createElement(ManagerWorkspace, { managers: ['macports', 'homebrew'].map(id => ({ id, name: id, available: true, version: '2.9', packageCount: 1, error: null })), busy: false, revision: 0, onExplore: vi.fn(), onUpdate: update, onRefresh: async () => {} })))
    const buttons = [...host.querySelectorAll('button')].filter(b => b.textContent?.includes('Update manager')); expect(buttons).toHaveLength(1)
    await act(async () => buttons[0].click()); expect(update).toHaveBeenCalledWith({ manager: 'macports', package: 'macports', action: 'managerupdate' })
  } finally { await act(async () => root.unmount()); host.remove() }
})
