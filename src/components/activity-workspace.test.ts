// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { ActivityWorkspace } from './activity-workspace'
import type { Activity } from '../lib/types'
it.each([2, 12, 13, 25, 240])('shows separate compact activity rows and pagination only above twelve (%i)', async count => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const activities: Activity[] = Array.from({ length: count }, (_, i) => ({ id: String(i), kind: 'operation', time: new Date(2026, 11, 20, 10, i), detail: 'MacPorts', operation: { action: 'remove', status: 'succeeded', name: `tool-${i}` } }))
  const host = document.createElement('div'); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(ActivityWorkspace, { activities })))
    expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(Math.min(12, count))
    const pages = host.querySelector('[aria-label="Activity pages"]')
    expect(!!pages).toBe(count > 12)
    if (pages) {
      await act(async () => [...pages.querySelectorAll('button')].at(-1)!.click())
      expect(host.textContent).toContain('tool-12'); expect(host.textContent).not.toContain('Removed tool-0')
      await act(async () => root.render(createElement(ActivityWorkspace, { activities: activities.slice(0, 2) })))
      expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(2)
      expect(host.querySelector('[aria-label="Activity pages"]')).toBeNull()
    }
  } finally { await act(async () => root.unmount()) }
})
