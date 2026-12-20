// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { workspaceStorage } from './workspace-storage'
import { snapshotCache } from './snapshot-cache'
const valid = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')
const deferred = <T>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r }); return { promise, resolve } }
beforeEach(() => localStorage.clear())
it('shows a persisted list immediately while a fresh session verifies it in the background', async () => {
  const cache = snapshotCache('startup', valid)
  await cache.ensure('manager-a', async () => ['one', 'two'])
  const reopened = snapshotCache('startup', valid)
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
  const cache = snapshotCache('dedupe', valid)
  const pending = deferred<string[]>(); const load = vi.fn(() => pending.promise)
  const first = cache.ensure('a', load); const second = cache.ensure('a', load)
  await Promise.resolve(); expect(load).toHaveBeenCalledOnce()
  pending.resolve(['a']); await Promise.all([first, second])
  await cache.ensure('b', async () => ['b']); await cache.ensure('a', load)
  expect(load).toHaveBeenCalledOnce(); expect(cache.get('a').data).toEqual(['a'])
})
it('keeps snapshots on failure, marks an unsuccessful verification and accepts authoritative empty results', async () => {
  const cache = snapshotCache('failure', valid)
  await cache.ensure('key', async () => ['old'])
  await cache.ensure('key', async () => { throw Error('offline') }, 0, true)
  expect(cache.get('key').data).toEqual(['old']); expect(cache.get('key').verified).toBe(false)
  await cache.ensure('key', async () => [], 0, true)
  expect(cache.get('key').data).toEqual([]); expect(cache.get('key').error).toBe('')
})
it('does not resurrect a removed row from an older slow scan or its provisional publication', async () => {
  const cache = snapshotCache('race', valid)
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
it('rejects broken persisted data and treats blocked/quota storage as optional', async () => {
  workspaceStorage.write('cache:broken', JSON.stringify([['bad', { savedAt: 1, data: { malicious: true } }]]))
  expect(snapshotCache('broken', valid).get('bad').data).toBeNull()
  const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('quota') })
  try {
    const cache = snapshotCache('quota', valid); await cache.ensure('key', async () => ['live'])
    expect(cache.get('key').data).toEqual(['live'])
  } finally { spy.mockRestore() }
})
it('forgets disconnected projects persistently and ignores their late responses', async () => {
  const cache = snapshotCache('forgotten', valid)
  await cache.ensure('project', async () => ['package'])
  const pending = deferred<string[]>(); const old = cache.ensure('project', () => pending.promise, 0, true)
  cache.forget('project'); pending.resolve(['package']); await old
  expect(snapshotCache('forgotten', valid).get('project').data).toBeNull()
  expect(cache.get('project').data).toBeNull()
})

it('persists only durable data/timestamps, never transient verification or loading flags', async () => {
  const cache = snapshotCache('durable-format', valid)
  await cache.ensure('key', async () => ['package'])
  const rows = JSON.parse(workspaceStorage.read('cache:durable-format')!)
  expect(Object.keys(rows[0][1]).sort()).toEqual(['data', 'savedAt'])
  expect(rows[0][1].data).toEqual(['package'])
  expect(snapshotCache('durable-format', valid).get('key').verified).toBe(false)
})
