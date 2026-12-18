// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { GlobalPipCard, GlobalPipWorkspace } from './global-pip'
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('../lib/bridge', () => ({ isDesktop: true }))
it('shows global scope and sends pip updates/removals independently of project IDs', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mocks.invoke.mockImplementation(async () => ({ python: '/base/python3', pythonVersion: 'Python 3.14', version: '25.0', packages: [{ name: 'pip', version: '25.0' }, { name: 'requests', version: '2.0' }], outdated: [{ name: 'pip', version: '25.0', latest_version: '26.0' }], issue: null }))
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host); const start = vi.fn(async () => {}); const explore = vi.fn()
  try {
    await act(async () => root.render(createElement(GlobalPipCard, { busy: false, revision: 0, onExplore: explore, onUpdate: start })))
    expect(host.textContent).toContain('Global'); expect(host.textContent).toContain('New: 26.0')
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Update manager'))!.click())
    expect(start).toHaveBeenCalledWith({ manager: 'pip', package: 'pip', action: 'managerupdate' })
    await act(async () => root.render(createElement(GlobalPipWorkspace, { busy: false, revision: 0, onStart: start })))
    expect(host.textContent).toContain('/base/python3')
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Remove global Python package requests"]')!.click())
    expect(start).toHaveBeenCalledWith({ manager: 'pip', package: 'requests', action: 'remove' })
    expect(mocks.invoke).toHaveBeenCalledWith('get_global_pip', { outdated: false })
    expect(mocks.invoke).toHaveBeenCalledWith('get_global_pip', { outdated: true })
  } finally { await act(async () => root.unmount()); host.remove() }
})
