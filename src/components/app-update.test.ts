// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { AppUpdate, AppUpdateNotice } from './app-update'
import type { useAppUpdate, AppUpdatePhase } from '../hooks/use-app-update'
const mocks = vi.hoisted(() => ({ releases: vi.fn(async () => {}) }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, openAppReleases: mocks.releases }))
it('stays silent on startup and failed checks, and offers only a reported update', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host)
  const install = vi.fn(async () => {})
  const update = { phase: 'idle', version: '0.1.0-beta.3', percent: null, installError: false, refresh: vi.fn(), install, apply: vi.fn(), restart: vi.fn(), previousFailure: null, dismissFailure: vi.fn(), active: false } as ReturnType<typeof useAppUpdate>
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

it('asks before closing, supports Later, and only the confirmation button applies the downloaded update', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const apply = vi.fn(async () => {})
  const update = { phase: 'ready', version: '0.1.1', percent: 100, installError: false, previousFailure: null, dismissFailure: vi.fn(), refresh: vi.fn(), install: vi.fn(), apply, restart: vi.fn(), active: false } as ReturnType<typeof useAppUpdate>
  try {
    await act(async () => root.render(createElement(AppUpdate, { update, packageBusy: false })))
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('iPak will close')
    expect(apply).not.toHaveBeenCalled()
    await act(async () => document.querySelector<HTMLButtonElement>('[role=dialog] .button-secondary')!.click())
    expect(document.querySelector('[role=dialog]')).toBeNull(); expect(apply).not.toHaveBeenCalled()
    await act(async () => host.querySelector<HTMLButtonElement>('.app-update-button')!.click())
    await act(async () => root.render(createElement(AppUpdate, { update, packageBusy: true })))
    expect(document.querySelector<HTMLButtonElement>('[role=dialog] .button-primary')!.disabled).toBe(true)
    await act(async () => root.render(createElement(AppUpdate, { update, packageBusy: false })))
    await act(async () => document.querySelector<HTMLButtonElement>('[role=dialog] .button-primary')!.click())
    expect(apply).toHaveBeenCalledTimes(1); expect(update.install).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()); host.remove() }
})
it('shows the running/target versions for an incomplete handoff and opens downloads only on request', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); const root = createRoot(host); const dismiss = vi.fn(async () => {})
  const update = { previousFailure: { currentVersion: '0.1.0-beta.3', fromVersion: '0.1.0-beta.3', targetVersion: '0.1.0', startedAt: 1 }, dismissFailure: dismiss }
  try {
    await act(async () => root.render(createElement(AppUpdateNotice, { update })))
    expect(host.textContent).toContain('still 0.1.0-beta.3'); expect(mocks.releases).not.toHaveBeenCalled()
    await act(async () => host.querySelector('button')!.click()); expect(mocks.releases).toHaveBeenCalledTimes(1)
    await act(async () => host.querySelectorAll('button')[1].click()); expect(dismiss).toHaveBeenCalledTimes(1)
  } finally { await act(async () => root.unmount()) }
})
