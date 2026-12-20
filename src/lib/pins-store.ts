import type { PackageItem } from './types'
import { workspaceStorage, type WorkspaceStorage } from './workspace-storage'
export interface Pins { ids: string[]; items: PackageItem[] }
export function createPinsStore(storage: WorkspaceStorage) {
  let state: Pins | null = null
  const listeners = new Set<() => void>()
  const snapshot = (): Pins => {
    if (state) return state
    try {
      const data = JSON.parse(storage.read('pins') || '{}')
      const ids: string[] = Array.isArray(data.ids) ? [...new Set<string>(data.ids.filter((id: unknown) => typeof id === 'string'))] : []
      const items: PackageItem[] = Array.isArray(data.items) ? data.items.filter((p: PackageItem) => p && ids.includes(p.id) && ['id', 'package', 'name', 'manager', 'icon', 'color'].every(key => typeof p[key as keyof PackageItem] === 'string')) : []
      state = { ids, items }
    } catch { state = { ids: [], items: [] } }
    return state
  }
  function save(next: Pins) { storage.write('pins', JSON.stringify(next)); state = next; listeners.forEach(fn => fn()) }
  return {
    snapshot,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } },
    toggle(item: PackageItem) {
      const before = snapshot(); const remove = before.ids.includes(item.id)
      const ids = remove ? before.ids.filter(id => id !== item.id) : [...before.ids, item.id]
      const items = before.items.filter(p => p.id !== item.id)
      if (!remove) items.push(item)
      save({ ids, items })
    },
    enrich(known: PackageItem[]) {
      const before = snapshot(); const matching = known.filter(p => before.ids.includes(p.id))
      if (!matching.length) return
      const metadata = new Map(before.items.map(item => [item.id, item]))
      for (const item of matching) metadata.set(item.id, item)
      const items = before.ids.map(id => metadata.get(id)).filter((item): item is PackageItem => !!item)
      if (JSON.stringify(items) !== JSON.stringify(before.items)) save({ ids: before.ids, items })
    },
  }
}
export const pinsStore = createPinsStore(workspaceStorage)
