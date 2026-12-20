// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'
import { createPinsStore } from './pins-store'
import { createWorkspaceStorage, workspaceKeys } from './workspace-storage'
import type { PackageItem } from './types'
const item = (id: string, version = '1'): PackageItem => ({ id, package: id, name: id, manager: 'macports', icon: 'box', color: '#aaa', description: 'Tool', category: 'Development', version })
it('stores IDs and metadata atomically, restores ordering and keeps an unpin through restart', async () => {
  const saved: Record<string,string> = Object.fromEntries(workspaceKeys.map(key => [key, key === 'pins' ? '{"ids":[],"items":[]}' : '[]']))
  const call = vi.fn(async (command: string, args?: Record<string, unknown>) => {
    if (command === 'load_workspace_storage') return { ...saved }
    saved[args!.key as string] = args!.value as string
  })
  const storage = createWorkspaceStorage(true, call); await storage.initialize()
  const pins = createPinsStore(storage)
  pins.toggle(item('a')); pins.toggle(item('b')); pins.enrich([item('a', '2')]); await storage.flush()
  const next = createWorkspaceStorage(true, call); await next.initialize()
  const restored = createPinsStore(next)
  expect(restored.snapshot().ids).toEqual(['a','b'])
  expect(restored.snapshot().items.map(p => [p.id,p.version])).toEqual([['a','2'],['b','1']])
  restored.toggle(item('a')); restored.enrich([item('a','3')]); await next.flush()
  const last = createWorkspaceStorage(true, call); await last.initialize()
  expect(createPinsStore(last).snapshot().ids).toEqual(['b'])
  expect(JSON.parse(saved.pins).items.map((p: PackageItem) => p.id)).toEqual(['b'])
})
