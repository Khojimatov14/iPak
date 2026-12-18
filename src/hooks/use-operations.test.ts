// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { useOperations } from './use-operations'
import type { Operation } from '../lib/types'
const mocks = vi.hoisted(() => ({ get: vi.fn(), start: vi.fn(), cancel: vi.fn() }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, getAdminSession: async () => false, revokeAdminSession: async () => {}, getOperation: mocks.get, startOperation: mocks.start, cancelOperation: mocks.cancel }))
it('reports each terminal result once, including failed and cancelled jobs', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const op: Operation = { id: 1, request: { action: 'install', package: 'jq', manager: 'homebrew' }, status: 'running', logs: [], droppedLogs: 0, exitCode: null, message: '' }
  mocks.get.mockImplementation(async () => structuredClone(op)); const finished = vi.fn()
  function Harness() { useOperations(finished); return null }
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Harness))); expect(finished).not.toHaveBeenCalled()
    op.status = 'failed'; await act(async () => { await vi.advanceTimersByTimeAsync(500) }); expect(finished).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) }); expect(finished).toHaveBeenCalledOnce()
    op.id = 2; op.status = 'cancelled'; await act(async () => { await vi.advanceTimersByTimeAsync(500) }); expect(finished).toHaveBeenCalledTimes(2)
  } finally { await act(async () => root.unmount()); host.remove(); vi.useRealTimers() }
})
