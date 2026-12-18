import { expect, it, vi } from 'vitest'
import { sessionResource } from './session-resource'
it('deduplicates startup and caches success across remounts until explicit refresh', async () => {
  let release!: (value: number) => void
  const loader = vi.fn(() => new Promise<number>(resolve => { release = resolve }))
  const cache = sessionResource(loader)
  const first = cache.ensure(); const second = cache.ensure()
  await Promise.resolve(); expect(loader).toHaveBeenCalledOnce(); expect(first).toBe(second)
  release(3); await first; expect(cache.snapshot().data).toBe(3)
  await cache.ensure(); expect(loader).toHaveBeenCalledOnce()
  const refresh = cache.refresh(); await Promise.resolve(); release(4); await refresh
  expect(loader).toHaveBeenCalledTimes(2); expect(cache.snapshot().data).toBe(4)
})
it('caches failure too so navigation does not repeatedly retry a failing service', async () => {
  const loader = vi.fn(async () => { throw Error('offline') }); const cache = sessionResource(loader)
  await cache.ensure(); await cache.ensure(); expect(loader).toHaveBeenCalledOnce(); expect(cache.snapshot().error).toContain('offline')
  await cache.refresh(); expect(loader).toHaveBeenCalledTimes(2)
})
