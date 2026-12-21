// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { createWorkspaceStorage, workspaceKeys, type WorkspaceStorage } from './workspace-storage'
import { snapshotCache } from './snapshot-cache'
const valid = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
let storage: WorkspaceStorage
let saved: Record<string, string>
let failWrites = false
const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
  if (command === 'load_workspace_storage') return { ...saved }
  if (failWrites) throw Error('SQLite busy')
  saved[args!.key as string] = args!.value as string
})
beforeEach(async () => {
  saved = Object.fromEntries(workspaceKeys.map(key => [key, key === 'pins' ? '{"ids":[],"items":[]}' : '[]']))
  failWrites = false; call.mockClear()
  storage = createWorkspaceStorage(true, call); await storage.initialize()
})
const cacheFor = (namespace: string) => snapshotCache(namespace, valid, 24, storage)
it('shows a persisted list immediately while a fresh session verifies it in the background', async () => {
  const cache = cacheFor('startup')
  await cache.ensure('manager-a', async () => ['one', 'two'])
  expect(await storage.flush()).toBe(true)
  storage = createWorkspaceStorage(true, call); await storage.initialize()
  const reopened = cacheFor('startup')
  expect(reopened.get('manager-a').data).toEqual(['one', 'two'])
  expect(reopened.get('manager-a').verified).toBe(false)
  const pending = deferred<string[]>()
  const refresh = reopened.ensure('manager-a', () => pending.promise)
  expect(reopened.get('manager-a').refreshing).toBe(true)
  expect(reopened.get('manager-a').data).toEqual(['one', 'two'])
  pending.resolve(['two', 'three']); await refresh
  expect(reopened.get('manager-a').data).toEqual(['two', 'three'])
  expect(reopened.get('manager-a').verified).toBe(true)
})
it('deduplicates in-flight and fresh requests independently for each manager/query', async () => {
  const cache = cacheFor('dedupe')
  const pending = deferred<string[]>(); const load = vi.fn(() => pending.promise)
  const first = cache.ensure('a', load); const second = cache.ensure('a', load)
  await Promise.resolve(); expect(load).toHaveBeenCalledOnce()
  pending.resolve(['a']); await Promise.all([first, second])
  await cache.ensure('b', async () => ['b']); await cache.ensure('a', load)
  expect(load).toHaveBeenCalledOnce(); expect(cache.get('a').data).toEqual(['a'])
})
it('keeps snapshots on failure, marks an unsuccessful verification and accepts authoritative empty results', async () => {
  const cache = cacheFor('failure')
  await cache.ensure('key', async () => ['old'])
  await cache.ensure('key', async () => { throw Error('offline') }, 0, true)
  expect(cache.get('key').data).toEqual(['old']); expect(cache.get('key').verified).toBe(false)
  await cache.ensure('key', async () => [], 0, true)
  expect(cache.get('key').data).toEqual([]); expect(cache.get('key').error).toBe('')
})
it('does not resurrect a removed row from an older slow scan or its provisional publication', async () => {
  const cache = cacheFor('race')
  await cache.ensure('key', async () => ['alpha', 'beta'])
  const pending = deferred<string[]>(); let publish!: (value: string[]) => void
  const old = cache.ensure('key', p => { publish = p; return pending.promise }, 0, true)
  await Promise.resolve()
  cache.update('key', data => data.filter(n => n !== 'alpha'))
  expect(cache.get('key').data).toEqual(['beta'])
  const fresh = cache.ensure('key', async () => ['beta', 'gamma'], 0, true)
  await fresh; publish(['alpha', 'beta']); pending.resolve(['alpha', 'beta']); await old
  expect(cache.get('key').data).toEqual(['beta', 'gamma'])
})
it('rejects malformed snapshot data without discarding valid neighboring rows', () => {
  storage.write('cache:broken', JSON.stringify([['bad', { savedAt: 1, data: { malicious: true } }], ['valid', { savedAt: 1, data: ['kept'] }]]))
  const cache = cacheFor('broken')
  expect(cache.get('bad').data).toBeNull()
  expect(cache.get('valid').data).toEqual(['kept'])
})
it('keeps visible rows during failed SQLite writes and persists the latest refresh after retry', async () => {
  const cache = cacheFor('retry')
  await cache.ensure('key', async () => ['old']); await storage.flush()
  failWrites = true
  await cache.ensure('key', async () => ['new'], 0, true)
  expect(await storage.flush()).toBe(false)
  expect(cache.get('key').data).toEqual(['new'])
  expect(storage.snapshot().pending).toBe(1)
  failWrites = false; expect(await storage.flush()).toBe(true)
  storage = createWorkspaceStorage(true, call); await storage.initialize()
  expect(cacheFor('retry').get('key').data).toEqual(['new'])
})
it('does not silently drop SQLite snapshots at the former browser storage character budget', async () => {
  const data = ['x'.repeat(1_600_000)]
  await cacheFor('large').ensure('key', async () => data)
  expect(await storage.flush()).toBe(true)
  storage = createWorkspaceStorage(true, call); await storage.initialize()
  expect(cacheFor('large').get('key').data).toEqual(data)
})
it('forgets disconnected projects persistently and ignores their late responses', async () => {
  const cache = cacheFor('forgotten')
  await cache.ensure('project', async () => ['package'])
  const pending = deferred<string[]>(); const old = cache.ensure('project', () => pending.promise, 0, true)
  cache.forget('project'); pending.resolve(['package']); await old
  expect(cacheFor('forgotten').get('project').data).toBeNull()
  expect(cache.get('project').data).toBeNull()
})

it('persists only durable data/timestamps, never transient verification or loading flags', async () => {
  const cache = cacheFor('durable-format')
  await cache.ensure('key', async () => ['package'])
  const rows = JSON.parse(storage.read('cache:durable-format')!)
  expect(Object.keys(rows[0][1]).sort()).toEqual(['data', 'savedAt'])
  expect(rows[0][1].data).toEqual(['package'])
  expect(cacheFor('durable-format').get('key').verified).toBe(false)
})
it('keeps rows but revokes action verification when the source policy changes, ignoring older scans', async () => {
  const cache = cacheFor('source-policy')
  await cache.ensure('key', async () => ['winget', 'store'])
  const pending = deferred<string[]>()
  const old = cache.ensure('key', () => pending.promise, 0, true)
  cache.invalidate('key')
  expect(cache.get('key').data).toEqual(['winget', 'store'])
  expect(cache.get('key').verified).toBe(false)
  await cache.ensure('key', async () => ['winget'], 0, true)
  pending.resolve(['winget', 'store']); await old
  expect(cache.get('key').data).toEqual(['winget'])
  expect(cache.get('key').verified).toBe(true)
})
