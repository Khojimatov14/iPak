import { useCallback, useEffect, useRef } from 'react'
import { getUpdates, searchPackages } from '../lib/bridge'
import { catalogSnapshots, updateSnapshots } from '../lib/package-snapshots'
import { useSnapshot } from './use-snapshot'
import type { SearchReport, UpdateReport } from '../lib/types'
const emptySearch: SearchReport = { packages: [], issues: [], truncated: false }
const emptyUpdates: UpdateReport = { packages: [], issues: [], checkedManagers: [] }
export function usePackageSearch(query: string, manager: string, revision: number, enabled = true) {
  const q = query.trim().toLowerCase()
  const key = JSON.stringify([manager, q])
  const state = useSnapshot(catalogSnapshots, key)
  const allKey = JSON.stringify(['all', q])
  const aggregate = useSnapshot(catalogSnapshots, allKey)
  const subset = (value: SearchReport | null): SearchReport | null => manager !== 'all' && value && !value.issues.some(i => i.manager === manager) && value.packages.some(p => p.manager === manager) ? { ...value, packages: value.packages.filter(p => p.manager === manager), issues: [] } : null
  const derived = state.data ? null : subset(aggregate.data)
  useEffect(() => { const data = subset(catalogSnapshots.get(allKey).data); if (data) catalogSnapshots.seed(key, data, allKey) }, [key, allKey, manager, aggregate.savedAt])
  const previousRevision = useRef(revision)
  const valid = !q || q.length >= 2
  useEffect(() => {
    if (!enabled || !valid) return
    const force = previousRevision.current !== revision; previousRevision.current = revision
    const run = (forceRequest = false) => catalogSnapshots.ensure(key, async () => {
      const shared = manager !== 'all' && !forceRequest ? catalogSnapshots.pending(allKey) : undefined
      if (shared) {
        await shared
        const source = catalogSnapshots.get(allKey)
        const data = subset(source.data)
        if (source.verified && !source.refreshing && data) return data
      }
      const next = await searchPackages(q, manager)
      const previous = catalogSnapshots.get(key).data
      if (previous && next.issues.length) {
        const failed = new Set(next.issues.map(i => i.manager))
        return { ...next, packages: [...next.packages.filter(p => !failed.has(p.manager)), ...previous.packages.filter(p => failed.has(p.manager))] }
      }
      return next
    }, q ? 120_000 : 600_000, forceRequest)
    const timer = setTimeout(() => { void run(force) }, q && !state.data ? 280 : 0)
    const focus = () => { void run() }
    window.addEventListener('focus', focus)
    const interval = setInterval(() => { if (document.visibilityState === 'visible') focus() }, 120_000)
    return () => { clearTimeout(timer); clearInterval(interval); window.removeEventListener('focus', focus) }
  }, [q, key, manager, revision, enabled, valid])
  return { report: valid ? state.data || derived || emptySearch : emptySearch, loading: valid && !state.data && !derived && enabled && !state.error, refreshing: state.refreshing, error: state.error }
}
export function useUpdates() {
  const state = useSnapshot(updateSnapshots, 'current')
  const load = useCallback(async () => {
    const next = await getUpdates()
    const failed = new Set(next.issues.map(i => i.manager))
    return { ...next, packages: [...next.packages.filter(p => !failed.has(p.manager)), ...(updateSnapshots.get('current').data?.packages.filter(p => failed.has(p.manager)) || [])] }
  }, [])
  const refresh = useCallback(() => updateSnapshots.ensure('current', load, 120_000, true), [load])
  useEffect(() => {
    const run = () => { void updateSnapshots.ensure('current', load, 120_000) }
    run(); window.addEventListener('focus', run)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') run() }, 120_000)
    return () => { window.removeEventListener('focus', run); clearInterval(timer) }
  }, [load])
  return { report: state.data || emptyUpdates, loading: !state.data && !state.error, refreshing: state.refreshing, verified: state.verified, error: state.error, refresh }
}
