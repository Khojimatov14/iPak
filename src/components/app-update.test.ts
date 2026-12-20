// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { AppUpdate } from './app-update'
import type { useAppUpdate, AppUpdatePhase } from '../hooks/use-app-update'
vi.mock('../lib/bridge', () => ({ isDesktop: true }))
it('stays silent on startup and failed checks, and offers only a reported update', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host)
  const install = vi.fn(async () => {})
  const update = { phase: 'idle', version: '0.1.0-beta.3', percent: null, installError: false, refresh: vi.fn(), install, restart: vi.fn(), active: false } as ReturnType<typeof useAppUpdate>
  try {
    for (const phase of ['idle', 'checking', 'current', 'error', 'managed'] as AppUpdatePhase[]) {
      await act(async () => root.render(createElement(AppUpdate, { update: { ...update, phase }, packageBusy: false })))
      expect(host.textContent).toBe(''); expect(host.querySelector('button')).toBeNull()
    }
    await act(async () => root.render(createElement(AppUpdate, { update: { ...update, phase: 'available' }, packageBusy: true })))
    expect(host.querySelector('button')?.disabled).toBe(true)
    await act(async () => root.render(createElement(AppUpdate, { update: { ...update, phase: 'available' }, packageBusy: false })))
    expect(host.textContent).toBe('Update iPak')
    await act(async () => host.querySelector('button')!.click()); expect(install).toHaveBeenCalledOnce()
  } finally { await act(async () => root.unmount()) }
})
