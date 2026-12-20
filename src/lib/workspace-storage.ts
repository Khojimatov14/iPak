import { invoke } from '@tauri-apps/api/core'
export interface StorageStatus { ready: boolean; initializing: boolean; saving: boolean; error: string; pending: number }
export interface WorkspaceStorage {
  read: (key: string) => string | null
  write: (key: string, value: string) => void
  initialize: () => Promise<void>
  flush: () => Promise<boolean>
  snapshot: () => StorageStatus
  subscribe: (listener: () => void) => () => void
}
export const workspaceKeys = ['cache:catalog', 'cache:inventory', 'cache:updates', 'cache:environments', 'cache:global-pip', 'activity', 'pins'] as const
export const previewStorageKey = (key: string) => `ipak-preview-sqlite-v1:${key}`
type Invoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>
export function createWorkspaceStorage(native: boolean, call: Invoke = invoke, browser: () => Storage = () => localStorage): WorkspaceStorage {
  let status: StorageStatus = { ready: !native, initializing: false, saving: false, error: '', pending: 0 }
  const listeners = new Set<() => void>()
  const values = new Map<string, string>()
  const pending = new Map<string, string>()
  let initialization: Promise<void> | null = null
  let flight: Promise<boolean> | null = null
  const publish = (patch: Partial<StorageStatus>) => { status = { ...status, ...patch, pending: pending.size }; listeners.forEach(fn => fn()) }
  const read = (key: string) => {
    if (native) { if (!status.ready) throw Error('Workspace storage is not loaded'); return values.get(key) ?? null }
    try { return browser().getItem(previewStorageKey(key)) } catch { return values.get(key) ?? null }
  }
  const initialize = () => {
    if (status.ready) return Promise.resolve()
    if (initialization) return initialization
    publish({ initializing: true, error: '' })
    initialization = call('load_workspace_storage').then(data => {
      if (!data || typeof data !== 'object' || Array.isArray(data) || Object.values(data).some(v => typeof v !== 'string') || !workspaceKeys.every(key => typeof (data as Record<string, unknown>)[key] === 'string')) throw Error('Invalid saved workspace response')
      values.clear()
      for (const [key, value] of Object.entries(data)) values.set(key, value as string)
      publish({ ready: true, error: '' })
    }).catch(error => { publish({ error: String(error) }); throw error }).finally(() => { initialization = null; publish({ initializing: false }) })
    return initialization
  }
  const flushPreview = () => {
    try { for (const [key, value] of pending) { browser().setItem(previewStorageKey(key), value); pending.delete(key) }; publish({ error: '', saving: false }); return true }
    catch (error) { publish({ error: String(error), saving: false }); return false }
  }
  const flush = (): Promise<boolean> => {
    if (!native) return Promise.resolve(flushPreview())
    if (!status.ready) return Promise.resolve(false)
    if (flight) return flight.then(ok => ok && pending.size ? flush() : ok)
    if (!pending.size) return Promise.resolve(!status.error)
    publish({ saving: true, error: '' })
    flight = Promise.resolve().then(async () => {
      while (pending.size) {
        // User choices/history take precedence over regenerable package snapshots.
        const key = pending.has('pins') ? 'pins' : pending.has('activity') ? 'activity' : pending.keys().next().value!
        const value = pending.get(key)!
        try { await call('save_workspace_value', { key, value }) }
        catch (error) { publish({ error: String(error) }); return false }
        if (pending.get(key) === value) pending.delete(key)
        publish({})
      }
      return true
    }).finally(() => { flight = null; publish({ saving: false }) })
    return flight.then(ok => ok && pending.size ? flush() : ok)
  }
  const write = (key: string, value: string) => {
    if (!status.ready) throw Error('Refusing to overwrite an unloaded workspace')
    if (read(key) === value && !pending.has(key)) return
    values.set(key, value); pending.set(key, value); publish({})
    if (native) void flush(); else flushPreview()
  }
  return { read, write, initialize, flush, snapshot: () => status, subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener) } } }
}
// Desktop state is exclusively in SQLite. Browser design previews use an isolated
// namespace; neither mode reads/imports the old localStorage keys.
export const workspaceStorage = createWorkspaceStorage(typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window)
