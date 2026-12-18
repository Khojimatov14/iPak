// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useCachedPip, useManagerChecks } from './use-manager-checks'
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('../lib/bridge', () => ({ isDesktop: true }))
it('starts once at app startup including StrictMode, reuses on navigation and refreshes on Check', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mocks.invoke.mockImplementation(async command => command === 'get_manager_updates' ? [] : { python: '/base/python3', packages: [], outdated: [], version: '26', pythonVersion: '3.14', issue: null })
  function Managers() { const managers = useManagerChecks(); const pip = useCachedPip(); return createElement('button', { onClick: () => { void managers.refresh(); void pip.refresh() } }, 'Check') }
  function App({ show }: { show: boolean }) { useManagerChecks(); useCachedPip(); return show ? createElement(Managers) : null }
  const host = document.createElement('div'); const root = createRoot(host)
  const render = (show: boolean) => root.render(createElement(StrictMode, null, createElement(App, { show })))
  try {
    await act(async () => render(false)); expect(mocks.invoke.mock.calls.filter(([c]) => c === 'get_manager_updates')).toHaveLength(1); expect(mocks.invoke.mock.calls.filter(([c]) => c === 'get_global_pip')).toHaveLength(2)
    await act(async () => render(true)); await act(async () => render(false)); await act(async () => render(true))
    expect(mocks.invoke).toHaveBeenCalledTimes(3)
    await act(async () => host.querySelector('button')!.click()); expect(mocks.invoke.mock.calls.filter(([c]) => c === 'get_manager_updates')).toHaveLength(2); expect(mocks.invoke.mock.calls.filter(([c]) => c === 'get_global_pip')).toHaveLength(4)
  } finally { await act(async () => root.unmount()) }
})
