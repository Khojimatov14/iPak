// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
const mocks = vi.hoisted(() => {
  Object.assign(window, { __TAURI_INTERNALS__: {} })
  return { invoke: vi.fn(async () => {}) }
})
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
import { openManagerInstall } from './bridge'
it('delegates native installation links to the Rust registry, including newly registered manager IDs', async () => {
  await openManagerInstall('future-manager')
  expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('open_manager_install', { manager: 'future-manager' })
  mocks.invoke.mockRejectedValueOnce(Error('Unknown package manager'))
  await expect(openManagerInstall('unregistered')).rejects.toThrow('Unknown package manager')
})
