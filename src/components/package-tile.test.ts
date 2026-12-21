// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PackageTile } from './package-tile'
import type { Manager, PackageItem } from '../lib/types'
it('uses adapter-provided names and capabilities without a frontend manager registry', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const provider: Manager = { id: 'fixture-manager', name: 'Fixture Manager', available: true, version: '1', packageCount: 0, error: null, capabilities: { search: true, inventory: true, install: true, remove: false, update: false, selfUpdate: false } }
  const item: PackageItem = { id: 'fixture-manager:tool', package: 'tool', name: 'Tool', manager: 'fixture-manager', description: 'External package description', version: '1', category: 'Development', icon: 'package', color: '#fff' }
  const onAction = vi.fn(), onPin = vi.fn(); const rootHost = document.createElement('div'); const root = createRoot(rootHost)
  const props = { provider, item, currentVersion: undefined, nextVersion: undefined, pinned: false, busy: false, disabled: false, onAction, onPin }
  try {
    await act(async () => root.render(createElement(PackageTile, { ...props, action: 'install' })))
    expect(rootHost.textContent).toContain('Fixture Manager')
    await act(async () => rootHost.querySelector<HTMLButtonElement>('[aria-label="Install Tool"]')!.click())
    expect(onAction).toHaveBeenCalledExactlyOnceWith('install')
    await act(async () => root.render(createElement(PackageTile, { ...props, action: 'update' })))
    expect(rootHost.querySelector<HTMLButtonElement>('[aria-label="Update Tool"]')!.disabled).toBe(true)
    expect(rootHost.querySelector<HTMLButtonElement>('[aria-label="Remove Tool"]')!.disabled).toBe(true)
    await act(async () => rootHost.querySelector<HTMLButtonElement>('[aria-label="Pin Tool"]')!.click()); expect(onPin).toHaveBeenCalledTimes(1)
    expect(onAction).toHaveBeenCalledTimes(1)
  } finally { await act(async () => root.unmount()) }
})
