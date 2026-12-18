// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OperationPanel } from './operation-panel'
import type { Operation, OperationRequest } from '../lib/types'
const mocks = vi.hoisted(() => ({ plan: vi.fn(), forget: vi.fn() }))
vi.mock('../lib/bridge', () => ({ isDesktop: true, getOperationPlan: mocks.plan, forgetAdministratorPassword: mocks.forget }))
const request: OperationRequest = { manager: 'homebrew', package: 'jq', action: 'remove' }
let host: HTMLDivElement, root: Root
beforeEach(() => { Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); HTMLElement.prototype.scrollIntoView = vi.fn(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); mocks.plan.mockResolvedValue({ executable: 'brew', args: ['uninstall', '--formula', '--', 'jq'], requiresElevation: false, executableEnabled: true }); })
afterEach(async () => { await act(async () => root.unmount()); host.remove(); document.body.innerHTML = ''; vi.clearAllMocks() })
function props() { return { open: true, onOpenChange: vi.fn(), request: request as OperationRequest | null, operation: null as Operation | null, busy: false, onStart: vi.fn().mockResolvedValue(undefined), onCancel: vi.fn().mockResolvedValue(undefined), connectionError: null as string | null } }
async function render(p: ReturnType<typeof props>) { await act(async () => { root.render(createElement(OperationPanel, p)) }) }
function button(text: string) { const b = [...document.querySelectorAll('button')].find(b => b.textContent?.includes(text)); if (!b) throw Error(`Missing ${text}`); return b }
describe('operation review and live panel', () => {
  it('does not mutate until explicit confirmation and shows failures', async () => { const p = props(); p.onStart.mockRejectedValue(Error('Permission denied')); await render(p); expect(p.onStart).not.toHaveBeenCalled(); expect(document.body.textContent).toContain('brew uninstall --formula -- jq'); await act(async () => button('Confirm remove').click()); expect(p.onStart).toHaveBeenCalledWith(request); expect(document.querySelector('[role=alert]')?.textContent).toContain('Permission denied') })
  it('blocks another operation', async () => { const p = props(); p.busy = true; await render(p); expect(button('Confirm remove').disabled).toBe(true); expect(document.body.textContent).toContain('Another operation is running') })
  it('renders real logs and cancels active work', async () => { const p = props(); p.request = null; p.operation = { id: 2, request, status: 'running', logs: [{ sequence: 1, stream: 'stdout', text: 'downloading…' }, { sequence: 2, stream: 'stderr', text: 'network retry' }], droppedLogs: 0, exitCode: null, message: 'Running manager' }; await render(p); expect(document.querySelector('[role=progressbar]')).not.toBeNull(); expect(document.querySelector('[aria-label="Operation logs"]')?.textContent).toContain('network retry'); await act(async () => button('Cancel operation').click()); expect(p.onCancel).toHaveBeenCalledOnce(); p.operation.status = 'cancelled'; p.operation.message = 'Partial changes may remain'; await render(p); expect(document.querySelector('[role=progressbar]')).toBeNull(); expect(document.body.textContent).toContain('Partial changes may remain') })
  it('shows successful exit without an invented progress percentage', async () => { const p = props(); p.request = null; p.operation = { id: 2, request, status: 'succeeded', logs: [], droppedLogs: 2, exitCode: 0, message: 'Completed' }; await render(p); expect(document.body.textContent).toContain('Exit 0'); expect(document.body.textContent).toContain('2 older log chunks omitted'); expect(document.querySelector('[role=progressbar]')).toBeNull() })
})

it('uses system authorization without collecting or saving a password', async () => {
  const p = props(); p.request = { manager:'macports', package:'jq', action:'install' }; mocks.plan.mockResolvedValue({ executable:'port',args:['-N','install','jq'],requiresElevation:true,executableEnabled:true });
  await render(p); expect(document.body.textContent).toContain('own system authorization dialog'); expect(document.querySelector('input[type=password]')).toBeNull();
  await act(async () => button('Confirm install').click()); expect(p.onStart).toHaveBeenCalledWith(p.request); expect(localStorage.length).toBe(0);
})
it('explains the lifetime of an already-authorized administrator session', async () => {
  const p = { ...props(), adminSessionActive:true }; mocks.plan.mockResolvedValue({ executable:'port',args:[],requiresElevation:true,executableEnabled:true }); await render(p); expect(document.body.textContent).toContain('Administrator access is active for this iPak session'); expect(document.body.textContent).toContain('until iPak closes'); expect(document.querySelector('input[type=password]')).toBeNull();
})
