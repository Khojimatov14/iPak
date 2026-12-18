// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { OperationProgress } from './operation-progress'
import type { Operation } from '../lib/types'
it('shows elegant progress and cancellation without terminal output or invented percentages', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  const operation: Operation = { id: 1, request: { manager: 'macports', package: 'jq', action: 'install' }, status: 'running', phase: 'downloading', message: '' }
  const cancel = vi.fn().mockResolvedValue(undefined), dismiss = vi.fn()
  try {
    await act(async () => root.render(createElement(OperationProgress, { operation, onCancel: cancel, onDismiss: dismiss })))
    expect(host.textContent).toContain('Installing jq'); expect(host.textContent).toContain('Downloading package files'); expect(host.querySelector('pre,code')).toBeNull(); expect(host.querySelector('[role=progressbar]')?.hasAttribute('aria-valuenow')).toBe(false)
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Cancel'))!.click()); expect(cancel).toHaveBeenCalledOnce()
    await act(async () => root.render(createElement(OperationProgress, { operation: { ...operation, status: 'succeeded', phase: 'succeeded', message: 'Your workspace has been updated.' }, onCancel: cancel, onDismiss: dismiss })))
    expect(host.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow')).toBe('100'); expect(host.textContent).toContain('Installed jq'); await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Dismiss progress"]')!.click()); expect(dismiss).toHaveBeenCalledOnce()
  } finally { await act(async () => root.unmount()); host.remove() }
})
