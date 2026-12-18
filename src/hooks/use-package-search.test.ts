// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { usePackageSearch } from './use-package-search'
import type { SearchReport } from '../lib/types'
const mocks = vi.hoisted(() => ({ search: vi.fn() }))
vi.mock('../lib/bridge', () => ({ searchPackages: mocks.search, getUpdates: vi.fn() }))
it('debounces real catalog requests and ignores stale search responses', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const pending: ((report: SearchReport) => void)[] = []; mocks.search.mockImplementation(() => new Promise(resolve => pending.push(resolve)))
  let latest: ReturnType<typeof usePackageSearch>
  function Harness({ query }: { query: string }) { latest = usePackageSearch(query, 'macports', 0); return null }
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Harness, { query: 'ff' }))); await act(async () => { await vi.advanceTimersByTimeAsync(279) }); expect(mocks.search).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1) }); expect(mocks.search).toHaveBeenCalledWith('ff', 'macports')
    await act(async () => root.render(createElement(Harness, { query: 'ffmpeg' }))); await act(async () => { await vi.advanceTimersByTimeAsync(280) }); expect(mocks.search).toHaveBeenCalledTimes(2)
    const item = { id: 'macports:ffmpeg', package: 'ffmpeg', name: 'ffmpeg', manager: 'macports', description: 'Media tools', category: 'multimedia', version: '8' }
    await act(async () => pending[1]({ packages: [item], issues: [], truncated: false })); await act(async () => pending[0]({ packages: [], issues: [], truncated: false })); expect(latest!.report.packages[0].package).toBe('ffmpeg')
    await act(async () => root.render(createElement(Harness, { query: 'f' }))); await act(async () => { await vi.advanceTimersByTimeAsync(1000) }); expect(mocks.search).toHaveBeenCalledTimes(2); expect(latest!.report.packages).toEqual([])
  } finally { await act(async () => root.unmount()); vi.useRealTimers() }
})
