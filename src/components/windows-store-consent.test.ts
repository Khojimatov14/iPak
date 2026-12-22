// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { useWindowsStore } from '../hooks/use-windows-store'
import { WindowsStorePrompt, WindowsStoreSettings } from './windows-store-consent'
const mocks = vi.hoisted(() => ({ decision: 'unknown' as 'unknown' | 'declined' | 'accepted', status: vi.fn(), choose: vi.fn(), terms: vi.fn(async () => {}), changed: vi.fn() }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, getWindowsStoreStatus: mocks.status, setWindowsStoreConsent: mocks.choose, openWindowsStoreTerms: mocks.terms }))
function Harness({ platform = 'windows', blocked = false }: { platform?: string; blocked?: boolean }) {
  const store = useWindowsStore(platform, mocks.changed)
  return createElement('main', null, createElement(WindowsStorePrompt, { store, blocked }), createElement(WindowsStoreSettings, { store, blocked }))
}
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.clearAllMocks(); mocks.decision = 'unknown'
  mocks.status.mockImplementation(async () => ({ supported: true, decision: mocks.decision }))
  mocks.choose.mockImplementation(async (accept: boolean) => { mocks.decision = accept ? 'accepted' : 'declined'; return { supported: true, decision: mocks.decision } })
})
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find(b => b.textContent === label)!
async function mount(platform = 'windows') {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  await act(async () => root.render(createElement(StrictMode, null, createElement(Harness, { platform }))))
  return async () => { await act(async () => root.unmount()); host.remove() }
}
it('asks once on Windows, discloses terms/region and never accepts before a click; declining survives reopening', async () => {
  let close = await mount()
  try {
    expect(mocks.status).toHaveBeenCalledTimes(1); expect(mocks.choose).not.toHaveBeenCalled()
    expect(document.querySelector('[role=dialog]')?.textContent).toContain('two-letter geographic region')
    await act(async () => button('Read Microsoft Store terms').click()); expect(mocks.terms).toHaveBeenCalledTimes(1)
    await act(async () => button('Continue with WinGet only').click())
    expect(mocks.choose).toHaveBeenCalledExactlyOnceWith(false)
    expect(mocks.changed).toHaveBeenCalledTimes(1); expect(document.querySelector('[role=dialog]')).toBeNull()
  } finally { await close() }
  close = await mount()
  try { expect(document.querySelector('[role=dialog]')).toBeNull(); expect(mocks.choose).toHaveBeenCalledTimes(1) }
  finally { await close() }
})
it('accepts from Settings after declining, keeps pending work single-flight and restores accepted state', async () => {
  mocks.decision = 'declined'; let finish!: (value: unknown) => void
  mocks.choose.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const close = await mount()
  try {
    expect(document.querySelector('[role=dialog]')).toBeNull()
    await act(async () => button('Review and enable Microsoft Store').click())
    await act(async () => { button('Accept and enable').click(); button('Accept and enable').click() })
    expect(mocks.choose).toHaveBeenCalledExactlyOnceWith(true)
    expect(button('Continue with WinGet only').disabled).toBe(true)
    expect(document.querySelector('[role=dialog] .dialog-close')).not.toBeNull()
    await act(async () => finish({ supported: true, decision: 'accepted' }))
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.body.textContent).toContain('Agreement accepted through iPak')
    expect(mocks.changed).toHaveBeenCalledTimes(1)
    await act(async () => button('Review source choice').click())
    await act(async () => document.querySelector<HTMLButtonElement>('[role=dialog] .dialog-close')!.click())
    expect(mocks.choose).toHaveBeenCalledTimes(1)
  } finally { await close() }
})
it('shows acceptance failures and lets the user continue without Store, rather than claiming success', async () => {
  mocks.choose.mockRejectedValueOnce(Error('offline'))
  const close = await mount()
  try {
    await act(async () => button('Accept and enable').click())
    expect(document.querySelector('[role=dialog] [role=alert]')?.textContent).toContain('Could not complete your choice')
    expect(mocks.changed).not.toHaveBeenCalled(); expect(mocks.decision).toBe('unknown')
    await act(async () => button('Continue with WinGet only').click())
    expect(mocks.choose.mock.calls.map(c => c[0])).toEqual([true, false])
    expect(document.querySelector('[role=dialog]')).toBeNull()
  } finally { await close() }
})
it('does not ask or call Store commands on macOS/Linux', async () => {
  for (const platform of ['macos', 'linux']) {
    const close = await mount(platform)
    try { expect(document.querySelector('[role=dialog]')).toBeNull(); expect(document.body.textContent).not.toContain('Microsoft Store source') }
    finally { await close() }
  }
  expect(mocks.status).not.toHaveBeenCalled(); expect(mocks.choose).not.toHaveBeenCalled()
})
it('does not prompt again for accepted consent and recovers a failed status read from Settings', async () => {
  mocks.decision = 'accepted'
  let close = await mount()
  try {
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.body.textContent).toContain('Agreement accepted through iPak')
    expect(mocks.choose).not.toHaveBeenCalled()
  } finally { await close() }
  mocks.status.mockRejectedValueOnce(Error('database busy'))
  close = await mount()
  try {
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(document.querySelector('[role=alert]')).not.toBeNull()
    await act(async () => button('Review and enable Microsoft Store').click())
    expect(document.body.textContent).toContain('Agreement accepted through iPak')
    expect(document.querySelector('[role=alert]')).toBeNull()
    expect(mocks.choose).not.toHaveBeenCalled()
  } finally { await close() }
})

it('defers the first-launch dialog while an existing package operation is active', async () => {
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(Harness, { blocked: true })))
    expect(document.querySelector('[role=dialog]')).toBeNull()
    expect(mocks.choose).not.toHaveBeenCalled()
    await act(async () => root.render(createElement(Harness, { blocked: false })))
    expect(document.querySelector('[role=dialog]')).not.toBeNull()
    expect(mocks.choose).not.toHaveBeenCalled()
  } finally { await act(async () => root.unmount()); host.remove() }
})
it('notifies Settings before opening the review prompt', async () => {
  const events: string[] = []
  const store = { windows: true, status: { supported: true, decision: 'declined' }, pending: false, error: false, review: () => events.push('review') } as unknown as Parameters<typeof WindowsStoreSettings>[0]['store']
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(WindowsStoreSettings, { store, onReview: () => events.push('close-settings') })))
    await act(async () => button('Review and enable Microsoft Store').click())
    expect(events).toEqual(['close-settings', 'review'])
  } finally { await act(async () => root.unmount()); host.remove() }
})
