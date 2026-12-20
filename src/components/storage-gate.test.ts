// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { StorageGate, StorageNotice } from './storage-gate'
import { workspaceKeys, workspaceStorage } from '../lib/workspace-storage'
const mocks = vi.hoisted(() => ({ call: vi.fn() }))
vi.mock('../lib/workspace-storage', async original => {
  const actual = await original<typeof import('../lib/workspace-storage')>()
  return { ...actual, workspaceStorage: actual.createWorkspaceStorage(true, mocks.call) }
})
it('does not mount an empty app on database failure, and retries loading/saving without losing the UI', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  mocks.call.mockRejectedValueOnce(Error('database busy'))
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(StrictMode, null, createElement(StorageGate, null, createElement('div', null, createElement('p', { id: 'workspace' }, 'My workspace'), createElement(StorageNotice))))))
    expect(host.querySelector('#workspace')).toBeNull()
    expect(host.textContent).toContain('could not be opened')
    expect(mocks.call).toHaveBeenCalledOnce()
    const data = Object.fromEntries(workspaceKeys.map(key => [key, key === 'pins' ? '{"ids":[],"items":[]}' : '[]']))
    mocks.call.mockResolvedValueOnce(data)
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
    expect(host.querySelector('#workspace')?.textContent).toBe('My workspace')
    mocks.call.mockRejectedValueOnce(Error('disk full'))
    await act(async () => { workspaceStorage.write('activity','[]'); workspaceStorage.write('pins','{"ids":["a"],"items":[]}'); await workspaceStorage.flush() })
    expect(host.querySelector('#workspace')).not.toBeNull()
    expect(host.textContent).toContain('have not been saved')
    mocks.call.mockResolvedValueOnce(undefined)
    await act(async () => host.querySelector<HTMLButtonElement>('button')!.click())
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(workspaceStorage.snapshot().pending).toBe(0)
  } finally { await act(async () => root.unmount()) }
})
