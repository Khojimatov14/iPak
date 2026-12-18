import { useCallback, useEffect, useRef, useState } from 'react'
import { getUpdates, searchPackages } from '../lib/bridge'
import type { SearchReport, UpdateReport } from '../lib/types'
const emptySearch: SearchReport = { packages: [], issues: [], truncated: false }
export function usePackageSearch(query: string, manager: string, revision: number) {
  const [report, setReport] = useState<SearchReport>(emptySearch)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    const q = query.trim()
    setError(''); setReport(emptySearch)
    if (q && q.length < 2) { setLoading(false); return }
    setLoading(true)
    const timer = setTimeout(() => { void searchPackages(q, manager).then(r => { if (alive) setReport(r) }).catch(() => { if (alive) setError('Search could not finish. Check the manager connection and try again.') }).finally(() => { if (alive) setLoading(false) }) }, q ? 280 : 0)
    return () => { alive = false; clearTimeout(timer) }
  }, [query, manager, revision])
  return { report, loading, error }
}
export function useUpdates() {
  const [report, setReport] = useState<UpdateReport>({ packages: [], issues: [], checkedManagers: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const refresh = useCallback(async () => { const id = ++sequence.current; setLoading(true); setError(''); try { const next = await getUpdates(); if (sequence.current === id) setReport(next) } catch { if (sequence.current === id) setError('Updates could not be checked. Please try again.') } finally { if (sequence.current === id) setLoading(false) } }, [])
  useEffect(() => { void refresh() }, [refresh])
  return { report, loading, error, refresh }
}
