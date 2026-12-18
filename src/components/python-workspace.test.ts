// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PythonWorkspace } from './python-workspace'
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('../lib/bridge', () => ({ isDesktop: true }))
it('selects a native project, creates its environment and installs only the selected requirements', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const project = { id: 'project-1', name: 'Demo', path: '/chosen/Demo', environment: null as string | null, requirements: ['requirements.txt', 'requirements-dev.txt'], pythonAvailable: true }
  mocks.invoke.mockImplementation(async command => { if (command === 'select_project' || command === 'get_project') return { ...project }; if (command === 'get_environment_packages') return { packages: [{ name: 'requests', version: '2.0' }], outdated: [{ name: 'requests', version: '2.0', latest_version: '3.0' }], issue: null }; return 1 })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host); const started = vi.fn(async () => {})
  const render = (revision: number, busy = false) => root.render(createElement(PythonWorkspace, { busy, revision, onStarted: started }))
  try {
    await act(async () => render(0))
    await act(async () => host.querySelector<HTMLButtonElement>('.python-welcome button')!.click())
    expect(host.textContent).toContain('Create .venv')
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Create .venv'))!.click())
    expect(mocks.invoke).toHaveBeenCalledWith('start_environment_change', { change: { project: 'project-1', action: 'create', package: null, requirements: null, packages: [] } }); expect(started).toHaveBeenCalledOnce()
    project.environment = '.venv'; await act(async () => render(1))
    expect(host.textContent).toContain('2.0 → 3.0')
    await act(async () => { const select = host.querySelector<HTMLSelectElement>('[aria-label="Requirements file"]')!; select.value = 'requirements-dev.txt'; select.dispatchEvent(new Event('change', { bubbles: true })) })
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Install requirements'))!.click())
    expect(mocks.invoke).toHaveBeenCalledWith('start_environment_change', { change: { project: 'project-1', action: 'requirements', package: null, requirements: 'requirements-dev.txt', packages: [] } })
    await act(async () => render(1, true))
    expect(host.querySelector<HTMLButtonElement>('[aria-label="Remove Python package requests"]')?.disabled).toBe(true)
  } finally { await act(async () => root.unmount()); host.remove() }
})

it('removes selected packages in one request and disconnects a project without deletion', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const project = { id: 'project-2', name: 'Safe files', path: '/chosen/Safe files', environment: '.venv', requirements: [], pythonAvailable: true }
  mocks.invoke.mockReset().mockImplementation(async command => { if (command === 'select_project' || command === 'get_project') return project; if (command === 'get_environment_packages') return { packages: [{ name: 'alpha', version: '1' }, { name: 'beta', version: '2' }], outdated: [], issue: null }; return 1 })
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(PythonWorkspace, { busy: false, revision: 0, onStarted: async () => {} })))
    await act(async () => host.querySelector<HTMLButtonElement>('.python-welcome button')!.click())
    expect(host.querySelector('[aria-label="Selected environment packages"]')).toBeNull()
    await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Select Python package alpha"]')!.click())
    await act(async () => host.querySelector<HTMLInputElement>('[aria-label="Select Python package beta"]')!.click())
    expect(host.querySelector('[aria-label="Selected environment packages"]')?.textContent).toContain('2 selected')
    expect(host.querySelector('[aria-label="Remove Python package alpha"]')).not.toBeNull()
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Remove selected'))!.click())
    expect(mocks.invoke).toHaveBeenCalledWith('start_environment_change', { change: { project: 'project-2', action: 'removeMany', package: null, requirements: null, packages: ['alpha', 'beta'] } })
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Disconnect project Safe files"]')!.click())
    expect(mocks.invoke).toHaveBeenCalledWith('disconnect_project', { id: 'project-2' })
    expect(host.querySelector('[aria-label="Disconnect project Safe files"]')).toBeNull()
    expect(host.textContent).toContain('Every project deserves its own space.')
    expect(mocks.invoke.mock.calls.every(([command]) => !/delete|remove_project/.test(command))).toBe(true)
  } finally { await act(async () => root.unmount()); host.remove() }
})
