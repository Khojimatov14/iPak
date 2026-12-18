// One request per app session; errors are cached until an explicit refresh as well.
export function sessionResource<T>(loader: (publish: (data: T) => void) => Promise<T>) {
  let state: { data: T | null; loading: boolean; error: string; started: boolean } = { data: null, loading: false, error: '', started: false }
  let flight: Promise<void> | null = null
  const listeners = new Set<() => void>()
  function publish(patch: Partial<typeof state>) { state = { ...state, ...patch }; listeners.forEach(fn => fn()) }
  function refresh() {
    if (flight) return flight
    publish({ loading: true, error: '', started: true })
    flight = Promise.resolve().then(() => loader(data => publish({ data }))).then(data => { publish({ data }) }).catch(e => { publish({ error: String(e) }) }).finally(() => { flight = null; publish({ loading: false }) })
    return flight
  }
  return { snapshot: () => state, subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }, ensure: () => state.started ? flight || Promise.resolve() : refresh(), refresh }
}
