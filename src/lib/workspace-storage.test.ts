// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createWorkspaceStorage, workspaceKeys } from './workspace-storage'
const initial = () => Object.fromEntries(workspaceKeys.map(key => [key, key === 'pins' ? '{"ids":[],"items":[]}' : '[]']))
it('loads SQLite before permitting writes and never imports legacy localStorage data', async () => {
  localStorage.setItem('ipak-pinned', '["legacy"]'); localStorage.setItem('ipak-activity-v1', '[{"id":"old"}]')
  const call = vi.fn(async () => initial()); const store = createWorkspaceStorage(true, call)
  expect(() => store.write('pins', '{}')).toThrow(/unloaded/)
  const a = store.initialize(); const b = store.initialize(); await Promise.all([a,b])
  expect(call).toHaveBeenCalledExactlyOnceWith('load_workspace_storage')
  expect(store.read('pins')).toBe('{"ids":[],"items":[]}')
  expect(localStorage.getItem('ipak-pinned')).toBe('["legacy"]')
})
it('serializes overlapping writes, keeps the newest value and restores it on the next launch', async () => {
  const saved = initial(); let finish!: () => void; let first = true
  const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === 'load_workspace_storage') return { ...saved }
    if (first) { first = false; await new Promise<void>(resolve => { finish = resolve }) }
    saved[args!.key as string] = args!.value as string
  })
  const store = createWorkspaceStorage(true, call); await store.initialize()
  store.write('cache:catalog', '["old"]'); await Promise.resolve()
  store.write('cache:catalog', '["new"]'); store.write('activity', '["event"]')
  expect(store.read('cache:catalog')).toBe('["new"]')
  finish(); expect(await store.flush()).toBe(true)
  const reopened = createWorkspaceStorage(true, call); await reopened.initialize()
  expect(reopened.read('cache:catalog')).toBe('["new"]'); expect(reopened.read('activity')).toBe('["event"]')
  expect(store.snapshot().pending).toBe(0)
})
it('retains failed writes for an explicit retry without falling back to localStorage', async () => {
  const saved = initial(); let fail = true
  const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === 'load_workspace_storage') return { ...saved }
    if (fail) throw Error('disk full')
    saved[args!.key as string] = args!.value as string
  })
  const browser = vi.fn(() => localStorage); const store = createWorkspaceStorage(true, call, browser); await store.initialize()
  store.write('pins', '{"ids":["a"],"items":[]}')
  expect(await store.flush()).toBe(false); expect(store.snapshot().pending).toBe(1)
  expect(store.read('pins')).toContain('a'); expect(browser).not.toHaveBeenCalled()
  fail = false; expect(await store.flush()).toBe(true)
  expect(store.snapshot().error).toBe(''); expect(saved.pins).toContain('a')
})
it('blocks empty startup after a failed or malformed database load and permits retry', async () => {
  const call = vi.fn().mockRejectedValueOnce(Error('busy')).mockResolvedValueOnce({}).mockResolvedValueOnce(initial())
  const store = createWorkspaceStorage(true, call)
  await expect(store.initialize()).rejects.toThrow('busy')
  expect(store.snapshot().ready).toBe(false); expect(() => store.write('activity', '[]')).toThrow()
  await expect(store.initialize()).rejects.toThrow('Invalid saved workspace')
  await store.initialize(); expect(store.snapshot().ready).toBe(true)
})
