import { workspaceStorage, type WorkspaceStorage } from './workspace-storage'
// Persistent display snapshots. Cached data is never considered verified after restart.
export interface Snapshot<T> { data: T | null; refreshing: boolean; verified: boolean; error: string; savedAt: number }
type Loader<T> = (publish: (value: T) => void) => Promise<T>
export function snapshotCache<T>(namespace: string, valid: (value: unknown) => value is T, maxEntries = 24, storage: Pick<WorkspaceStorage, 'read' | 'write'> = workspaceStorage) {
  const entries = new Map<string, Snapshot<T>>()
  const listeners = new Map<string, Set<() => void>>()
  const flights = new Map<string, Promise<boolean>>()
  const generations = new Map<string, number>()
  const attempted = new Map<string, number>()
  let hydrated = false
  const storageKey = `cache:${namespace}`
  function hydrate() {
    if (hydrated) return
    hydrated = true
    try {
      const rows: unknown = JSON.parse(storage.read(storageKey) || '[]')
      if (!Array.isArray(rows)) return
      for (const row of rows.slice(0, maxEntries)) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0].length > 2048 || !row[1] || !Number.isFinite(row[1].savedAt) || !valid(row[1].data)) continue
        entries.set(row[0], { data: row[1].data, savedAt: row[1].savedAt, verified: false, refreshing: false, error: '' })
      }
    } catch { /* Ignore malformed records; database loading/retry is handled before mounting. */ }
  }
  function get(key: string): Snapshot<T> {
    hydrate()
    if (!entries.has(key)) entries.set(key, { data: null, refreshing: false, verified: false, error: '', savedAt: 0 })
    return entries.get(key)!
  }
  function persist() {
    const rows = [...entries].filter(([key, value]) => key.length <= 2048 && value.data !== null).sort((a, b) => b[1].savedAt - a[1].savedAt).slice(0, maxEntries).map(([key, value]) => [key, { data: value.data, savedAt: value.savedAt }] as const)
    // SQLite validates payload size; the shared write queue reports failures and retries.
    storage.write(storageKey, JSON.stringify(rows))
  }
  function publish(key: string, patch: Partial<Snapshot<T>>, save = false) {
    entries.set(key, { ...get(key), ...patch })
    if (save) persist()
    listeners.get(key)?.forEach(fn => fn())
    // Bound abandoned searches in memory as well as on disk, without evicting visible/in-flight entries.
    if (entries.size > maxEntries * 2) {
      for (const candidate of entries.keys()) {
        if (entries.size <= maxEntries * 2) break
        if (candidate !== key && !listeners.get(candidate)?.size && !flights.has(candidate)) {
          entries.delete(candidate); attempted.delete(candidate)
        }
      }
    }
  }
  function ensure(key: string, loader: Loader<T>, maxAge = 60_000, force = false): Promise<boolean> {
    get(key)
    if (!force && flights.has(key)) return flights.get(key)!
    if (!force && attempted.has(key) && Date.now() - attempted.get(key)! < maxAge) return Promise.resolve(!get(key).error)
    const generation = (generations.get(key) || 0) + 1
    generations.set(key, generation); attempted.set(key, Date.now())
    publish(key, { refreshing: true, error: '' })
    let received = false
    const current = () => generations.get(key) === generation
    const accept = (data: T) => { if (!valid(data)) throw Error('Invalid package snapshot'); if (current()) { received = true; publish(key, { data, verified: true, savedAt: Date.now() }, true) } }
    const flight = Promise.resolve().then(() => loader(accept)).then(data => { accept(data); return true }).catch(error => { if (current()) publish(key, { error: String(error), verified: received && get(key).verified }); return false }).finally(() => {
      if (current()) { flights.delete(key); publish(key, { refreshing: false }) }
    })
    flights.set(key, flight)
    return flight
  }
  function update(key: string, transform: (data: T) => T) {
    const state = get(key)
    // Supersede older scans so a late response cannot restore a successfully removed package.
    generations.set(key, (generations.get(key) || 0) + 1); flights.delete(key); attempted.delete(key)
    publish(key, { data: state.data ? transform(state.data) : null, refreshing: false, savedAt: Date.now() }, true)
  }
  return {
    get, ensure, update,
    invalidate(key: string) {
      generations.set(key, (generations.get(key) || 0) + 1); flights.delete(key); attempted.delete(key)
      publish(key, { verified: false, refreshing: false })
    },
    pending(key: string) { return flights.get(key) },
    seed(key: string, data: T, sourceKey: string) {
      if (get(key).data || !valid(data)) return
      const source = get(sourceKey)
      publish(key, { data, savedAt: source.savedAt, verified: source.verified }, true)
      if (source.verified && !source.refreshing && !source.error && attempted.has(sourceKey)) attempted.set(key, attempted.get(sourceKey)!)
    },
    subscribe(key: string, fn: () => void) { const group = listeners.get(key) || new Set(); group.add(fn); listeners.set(key, group); return () => { group.delete(fn) } },
    forget(key: string) { generations.set(key, (generations.get(key) || 0) + 1); flights.delete(key); attempted.delete(key); entries.delete(key); persist(); listeners.get(key)?.forEach(fn => fn()) },
    keys() { hydrate(); return [...entries.keys()] },
  }
}
