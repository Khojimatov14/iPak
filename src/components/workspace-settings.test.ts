// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { WorkspaceSettings } from './workspace-settings'
const mocks = vi.hoisted(() => ({ report: vi.fn(async () => {}) }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, reportIssue: mocks.report, forgetAdministratorPassword: vi.fn() }))
it('opens the report form only after a user click and sends no logs or paths', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(WorkspaceSettings, { open: true, onOpenChange: vi.fn(), preferences: { theme: 'light', compact: false, reduceMotion: false }, onChange: async () => {}, onMessage: vi.fn() })))
    expect(mocks.report).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('End administrator session')
    expect(document.querySelector('.credential-settings')).toBeNull()
    const button = [...document.querySelectorAll('button')].find(b => b.textContent?.includes('Report a problem'))!
    await act(async () => button.click()); expect(mocks.report).toHaveBeenCalledWith(); expect(mocks.report).toHaveBeenCalledOnce()
    expect(document.body.textContent).toContain('Logs are not sent automatically.')
  } finally { await act(async () => root.unmount()); host.remove() }
})
