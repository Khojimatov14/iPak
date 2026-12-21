// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DownloadEvent } from '@tauri-apps/plugin-updater'
import { useAppUpdate } from './use-app-update'
const mocks = vi.hoisted(() => ({ check: vi.fn(), relaunch: vi.fn(), revoke: vi.fn(), call: vi.fn(), flush: vi.fn(), platform: 'macos', supported: true, attempt: null as unknown }))
vi.mock('../lib/workspace-storage', () => ({ workspaceStorage: { flush: mocks.flush } }))
vi.mock('@tauri-apps/plugin-updater', () => ({ check: mocks.check }))
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: mocks.relaunch }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.call }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, revokeAdminSession: mocks.revoke }))
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers(); vi.resetAllMocks()
  mocks.platform = 'macos'; mocks.supported = true; mocks.attempt = null
  mocks.flush.mockResolvedValue(true); mocks.revoke.mockResolvedValue(undefined); mocks.relaunch.mockResolvedValue(undefined)
  mocks.call.mockImplementation(async command => {
    if (command === 'app_update_supported') return mocks.supported
    if (command === 'app_update_platform') return mocks.platform
    if (command === 'get_app_update_attempt') return mocks.attempt
    if (['prepare_app_update', 'clear_app_update_attempt'].includes(command)) return
    throw Error('Unexpected command: ' + command)
  })
})
afterEach(() => vi.useRealTimers())
function payload(download = vi.fn(async (_callback: (event: DownloadEvent) => void) => {}), install = vi.fn(async () => {})) {
  const value = { version: '0.1.1', download, install, close: vi.fn(async () => {}) }; mocks.check.mockResolvedValue(value); return value
}
async function mount(initialBusy = false) {
  let state!: ReturnType<typeof useAppUpdate>
  function Host({ busy }: { busy: boolean }) { state = useAppUpdate(busy); return null }
  const root = createRoot(document.createElement('div'))
  await act(async () => root.render(createElement(Host, { busy: initialBusy })))
  await act(async () => vi.advanceTimersByTimeAsync(2000))
  return { state: () => state, busy: async (value: boolean) => { await act(async () => root.render(createElement(Host, { busy: value }))) }, close: async () => { await act(async () => root.unmount()) } }
}
it('downloads only, preserves the ready payload and installs/restarts only after explicit confirmation', async () => {
  const value = payload(vi.fn(async (callback: (event: DownloadEvent) => void) => { callback({ event: 'Started', data: { contentLength: 100 } }); callback({ event: 'Progress', data: { chunkLength: 50 } }) }))
  const host = await mount(true)
  try {
    expect(host.state().phase).toBe('available')
    await act(async () => host.state().install()); expect(value.download).not.toHaveBeenCalled()
    await host.busy(false); await act(async () => host.state().install())
    expect(host.state().phase).toBe('ready'); expect(host.state().percent).toBe(100)
    expect(value.install).not.toHaveBeenCalled(); expect(mocks.relaunch).not.toHaveBeenCalled(); expect(mocks.revoke).not.toHaveBeenCalled()
    await act(async () => host.state().refresh()); expect(mocks.check).toHaveBeenCalledTimes(1)
    await host.busy(true); await act(async () => host.state().apply()); expect(value.install).not.toHaveBeenCalled()
    await host.busy(false); await act(async () => Promise.all([host.state().apply(), host.state().apply()]))
    expect(value.install).toHaveBeenCalledExactlyOnceWith({ restartAfterInstall: true })
    expect(mocks.relaunch).toHaveBeenCalledTimes(1); expect(host.state().phase).toBe('restart')
    const prepared = mocks.call.mock.calls.findIndex(c => c[0] === 'prepare_app_update')
    expect(mocks.call.mock.calls[prepared][1]).toEqual({ version: '0.1.1' })
    expect(mocks.flush.mock.invocationCallOrder[0]).toBeLessThan(mocks.call.mock.invocationCallOrder[prepared])
    expect(mocks.call.mock.invocationCallOrder[prepared]).toBeLessThan(value.install.mock.invocationCallOrder[0])
    expect(value.install.mock.invocationCallOrder[0]).toBeLessThan(mocks.relaunch.mock.invocationCallOrder[0])
  } finally { await host.close() }
})
it('leaves Windows restart to NSIS and never launches the old executable through JS', async () => {
  mocks.platform = 'windows'; const value = payload(); const host = await mount()
  try {
    await act(async () => host.state().install()); expect(value.install).not.toHaveBeenCalled()
    await act(async () => host.state().apply())
    expect(value.install).toHaveBeenCalledExactlyOnceWith({ restartAfterInstall: true })
    expect(mocks.relaunch).not.toHaveBeenCalled(); expect(host.state().phase).toBe('installing')
    expect(mocks.call.mock.calls.some(c => c[0] === 'clear_app_update_attempt')).toBe(false)
  } finally { await host.close() }
})
it('never applies a failed signature/download and can check again', async () => {
  const value = payload(vi.fn(async () => { throw Error('Invalid signature') })); const host = await mount()
  try {
    await act(async () => host.state().install())
    expect(host.state().phase).toBe('available'); expect(host.state().installError).toBe(true)
    await act(async () => host.state().apply()); expect(value.install).not.toHaveBeenCalled(); expect(mocks.relaunch).not.toHaveBeenCalled()
    mocks.check.mockResolvedValueOnce(null); await act(async () => host.state().refresh())
    expect(host.state().phase).toBe('current'); expect(value.close).toHaveBeenCalledTimes(1)
  } finally { await host.close() }
})
it('keeps distribution packages under their package manager', async () => {
  mocks.supported = false; const host = await mount()
  try { expect(host.state().phase).toBe('managed'); expect(mocks.check).not.toHaveBeenCalled() }
  finally { await host.close() }
})
it('keeps the current app and verified payload when SQLite cannot flush, then retries without downloading again', async () => {
  const value = payload(); const host = await mount()
  try {
    await act(async () => host.state().install()); mocks.flush.mockResolvedValueOnce(false)
    await act(async () => host.state().apply())
    expect(host.state().phase).toBe('ready'); expect(host.state().installError).toBe(true)
    expect(value.install).not.toHaveBeenCalled(); expect(mocks.relaunch).not.toHaveBeenCalled()
    expect(mocks.call.mock.calls.some(c => c[0] === 'prepare_app_update')).toBe(false)
    await act(async () => host.state().apply()); expect(value.download).toHaveBeenCalledTimes(1); expect(value.install).toHaveBeenCalledTimes(1)
  } finally { await host.close() }
})
it('restores an incomplete handoff on startup and only clears the receipt when dismissed', async () => {
  payload(); mocks.attempt = { currentVersion: '0.1.0-beta.3', fromVersion: '0.1.0-beta.3', targetVersion: '0.1.0', startedAt: 1 }; const host = await mount()
  try {
    expect(host.state().previousFailure).toEqual(mocks.attempt)
    expect(mocks.call.mock.calls.some(c => c[0] === 'clear_app_update_attempt')).toBe(false)
    await act(async () => host.state().dismissFailure()); expect(host.state().previousFailure).toBeNull()
    expect(mocks.call).toHaveBeenCalledWith('clear_app_update_attempt')
  } finally { await host.close() }
})
it('reports installer launch failures without claiming restart, and retries a failed relaunch without reinstalling', async () => {
  const value = payload(); value.install.mockRejectedValueOnce(Error('Installer blocked')); const host = await mount()
  try {
    await act(async () => host.state().install()); await act(async () => host.state().apply())
    expect(host.state().phase).toBe('ready'); expect(host.state().installError).toBe(true)
    expect(mocks.relaunch).not.toHaveBeenCalled(); expect(mocks.call).toHaveBeenCalledWith('clear_app_update_attempt')
    mocks.relaunch.mockRejectedValueOnce(Error('Restart failed')); await act(async () => host.state().apply())
    expect(host.state().phase).toBe('restart')
    await act(async () => host.state().restart()); expect(value.install).toHaveBeenCalledTimes(2); expect(mocks.relaunch).toHaveBeenCalledTimes(2)
  } finally { await host.close() }
})
