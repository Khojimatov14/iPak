// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { useAppUpdate } from './use-app-update'
const mocks = vi.hoisted(() => ({ check: vi.fn(), relaunch: vi.fn(), revoke: vi.fn(), supported: vi.fn(async () => true), flush: vi.fn(async () => true) }))
vi.mock('../lib/workspace-storage', () => ({ workspaceStorage: { flush: mocks.flush } }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.supported }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, revokeAdminSession: mocks.revoke }))
afterEach(() => { vi.clearAllMocks(); vi.useRealTimers() })
it('checks without installing, waits for package work, then downloads before installing and restarting', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const download = vi.fn(async callback => { callback({ event: 'Started', data: { contentLength: 100 } }); callback({ event: 'Progress', data: { chunkLength: 50 } }) })
  const install = vi.fn(async () => {}); const close = vi.fn(async () => {})
  mocks.check.mockResolvedValue({ version: '0.1.0-beta.3', download, install, close })
  let state!: ReturnType<typeof useAppUpdate>
  function Host({ busy }: { busy: boolean }) { state = useAppUpdate(busy); return null }
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Host, { busy: true })))
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(state.phase).toBe('available'); expect(download).not.toHaveBeenCalled()
    await act(async () => state.install()); expect(download).not.toHaveBeenCalled()
    await act(async () => root.render(createElement(Host, { busy: false })))
    await act(async () => state.install())
    expect(download).toHaveBeenCalledOnce(); expect(state.percent).toBe(50)
    expect(mocks.revoke.mock.invocationCallOrder[0]).toBeLessThan(download.mock.invocationCallOrder[0])
    expect(download.mock.invocationCallOrder[0]).toBeLessThan(install.mock.invocationCallOrder[0])
    expect(install.mock.invocationCallOrder[0]).toBeLessThan(mocks.relaunch.mock.invocationCallOrder[0])
    expect(state.phase).toBe('restart')
  } finally { await act(async () => root.unmount()) }
})
it('does not install or restart when the verified download fails and allows checking again', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const install = vi.fn(); const close = vi.fn(async () => {})
  mocks.check.mockResolvedValueOnce({ version: '2.0.0', download: vi.fn(async () => { throw Error('Invalid signature') }), install, close }).mockResolvedValueOnce(null)
  let state!: ReturnType<typeof useAppUpdate>
  function Host() { state = useAppUpdate(false); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(createElement(Host)))
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    await act(async () => state.install())
    expect(state.phase).toBe('available'); expect(state.installError).toBe(true); expect(install).not.toHaveBeenCalled(); expect(mocks.relaunch).not.toHaveBeenCalled()
    await act(async () => state.refresh()); expect(state.phase).toBe('current'); expect(close).toHaveBeenCalledOnce()
  } finally { await act(async () => root.unmount()) }
})
it('leaves distribution packages under their package manager instead of offering an AppImage replacement', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  mocks.supported.mockResolvedValueOnce(false)
  let state!: ReturnType<typeof useAppUpdate>
  function Host() { state = useAppUpdate(false); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(createElement(Host)))
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    expect(state.phase).toBe('managed'); expect(mocks.check).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()) }
})
it('keeps the current app running if pending SQLite writes cannot be saved before installation', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const install = vi.fn(async () => {}); const close = vi.fn(async () => {})
  mocks.check.mockResolvedValue({ version: '0.1.0-beta.4', download: vi.fn(async () => {}), install, close })
  mocks.flush.mockResolvedValueOnce(false)
  let state!: ReturnType<typeof useAppUpdate>
  function Host() { state = useAppUpdate(false); return null }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () => root.render(createElement(Host)))
    await act(async () => vi.advanceTimersByTimeAsync(2000))
    await act(async () => state.install())
    expect(state.phase).toBe('available'); expect(state.installError).toBe(true)
    expect(install).not.toHaveBeenCalled(); expect(mocks.relaunch).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()) }
})
