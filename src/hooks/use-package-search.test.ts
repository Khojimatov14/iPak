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

it('keeps a manager list while revalidating it and reuses it when returning from another manager', async () => {
  const { catalogSnapshots } = await import('../lib/package-snapshots')
  for (const key of catalogSnapshots.keys()) catalogSnapshots.forget(key)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const item = (manager: string) => ({ id: `${manager}:jq`, package: 'jq', name: 'jq', manager, description: 'JSON', category: 'Development', version: '1' })
  mocks.search.mockReset().mockImplementation(async (_query, manager) => ({ packages: [item(manager)], issues: [], truncated: false }))
  let latest!: ReturnType<typeof usePackageSearch>
  function Harness({ manager, revision }: { manager: string; revision: number }) { latest = usePackageSearch('', manager, revision); return null }
  const host = document.createElement('div'); const root = createRoot(host)
  const render = async (manager: string, revision = 0) => { await act(async () => root.render(createElement(Harness, { manager, revision }))); await act(async () => { await vi.advanceTimersByTimeAsync(1) }) }
  try {
    await render('macports'); await render('homebrew'); await render('macports')
    expect(latest.report.packages[0].manager).toBe('macports'); expect(latest.loading).toBe(false)
    expect(mocks.search).toHaveBeenCalledTimes(2)
    let resolve!: (value: SearchReport) => void
    mocks.search.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    await render('macports', 1)
    expect(latest.report.packages[0].manager).toBe('macports'); expect(latest.loading).toBe(false)
    await act(async () => resolve({ packages: [{ ...item('macports'), version: '2' }], issues: [], truncated: false }))
    expect(latest.report.packages[0].version).toBe('2')
  } finally { await act(async () => root.unmount()); vi.useRealTimers() }
})

it('uses already checked All-manager results immediately on the first manager filter', async () => {
  const { catalogSnapshots } = await import('../lib/package-snapshots')
  for (const key of catalogSnapshots.keys()) catalogSnapshots.forget(key)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const allKey = JSON.stringify(['all', ''])
  await catalogSnapshots.ensure(allKey, async () => ({ packages: [{ id: 'macports:jq', package: 'jq', name: 'jq', manager: 'macports', description: 'JSON', category: 'Development', version: '1' }], issues: [], truncated: false }))
  mocks.search.mockReset()
  let latest!: ReturnType<typeof usePackageSearch>
  function Harness() { latest = usePackageSearch('', 'macports', 0); return null }
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Harness)))
    expect(latest.loading).toBe(false); expect(latest.report.packages[0].manager).toBe('macports')
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(mocks.search).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()); vi.useRealTimers() }
})

it('shares an in-progress All-manager scan with a newly selected manager', async () => {
  const { catalogSnapshots } = await import('../lib/package-snapshots')
  for (const key of catalogSnapshots.keys()) catalogSnapshots.forget(key)
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); vi.useFakeTimers()
  const key = JSON.stringify(['all', ''])
  const report: SearchReport = { packages: [{ id: 'macports:jq', package: 'jq', name: 'jq', manager: 'macports', description: 'JSON', category: 'Development', version: '1' }], issues: [], truncated: false }
  await catalogSnapshots.ensure(key, async () => report)
  let resolve!: (value: SearchReport) => void
  const shared = catalogSnapshots.ensure(key, () => new Promise(r => { resolve = r }), 0, true)
  mocks.search.mockReset()
  let latest!: ReturnType<typeof usePackageSearch>
  function Harness() { latest = usePackageSearch('', 'macports', 0); return null }
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Harness)))
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(latest.report.packages[0].version).toBe('1'); expect(mocks.search).not.toHaveBeenCalled()
    await act(async () => { resolve({ ...report, packages: [{ ...report.packages[0], version: '2' }] }); await shared })
    expect(latest.report.packages[0].version).toBe('2'); expect(mocks.search).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()); vi.useRealTimers() }
})
