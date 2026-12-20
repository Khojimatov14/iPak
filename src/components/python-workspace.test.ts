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
  const project = { id: 'project-1', name: 'Demo', path: '/chosen/Demo', environment: null as string | null, requirements: ['requirements.txt', 'requirements-dev.txt'], pythonAvailable: true, available: true }
  mocks.invoke.mockImplementation(async command => { if (command === 'list_projects') return []; if (command === 'select_project' || command === 'get_project') return { ...project }; if (command === 'get_environment_packages') return { packages: [{ name: 'requests', version: '2.0' }], outdated: [{ name: 'requests', version: '2.0', latest_version: '3.0' }], issue: null }; return 1 })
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
  const project = { id: 'project-2', name: 'Safe files', path: '/chosen/Safe files', environment: '.venv', requirements: [], pythonAvailable: true, available: true }
  mocks.invoke.mockReset().mockImplementation(async command => { if (command === 'list_projects') return []; if (command === 'select_project' || command === 'get_project') return project; if (command === 'get_environment_packages') return { packages: [{ name: 'alpha', version: '1' }, { name: 'beta', version: '2' }], outdated: [], issue: null }; return 1 })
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

it('restores saved projects on mount and after revisiting the section', async () => {
  const saved = { id: 'project-9', name: 'Remember me', path: '/chosen/Remember me', environment: null, requirements: ['requirements.txt'], pythonAvailable: true, available: true }
  mocks.invoke.mockReset().mockImplementation(async command => { if (command === 'list_projects') return [saved]; if (command === 'get_project') return saved })
  const host = document.createElement('div'); document.body.append(host)
  let root = createRoot(host)
  const render = () => root.render(createElement(PythonWorkspace, { busy: false, revision: 0, onStarted: async () => {} }))
  try {
    await act(async () => render())
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Remember me')
    expect(host.textContent).toContain('requirements.txt')
    await act(async () => root.unmount()); root = createRoot(host)
    await act(async () => render())
    expect(host.querySelector('[aria-label="Disconnect project Remember me"]')).not.toBeNull()
    expect(mocks.invoke.mock.calls.filter(([c]) => c === 'list_projects')).toHaveLength(2)
    expect(mocks.invoke.mock.calls.some(([c]) => c === 'select_project' || c === 'start_environment_change')).toBe(false)
  } finally { await act(async () => root.unmount()); host.remove() }
})

it('keeps missing saved projects visible and disconnectable without attempting environment work', async () => {
  const saved = { id: 'project-10', name: 'Offline drive', path: '/offline/project', environment: null, requirements: [], pythonAvailable: false, available: false }
  mocks.invoke.mockReset().mockImplementation(async command => command === 'list_projects' ? [saved] : undefined)
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host)
  try {
    await act(async () => root.render(createElement(PythonWorkspace, { busy: false, revision: 0, onStarted: async () => {} })))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('This project is unavailable')
    expect(host.textContent).not.toContain('Create .venv')
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Disconnect project Offline drive"]')!.click())
    expect(mocks.invoke).toHaveBeenCalledWith('disconnect_project', { id: saved.id })
    expect(mocks.invoke.mock.calls.some(([c]) => ['get_project', 'get_environment_packages', 'start_environment_change'].includes(c))).toBe(false)
  } finally { await act(async () => root.unmount()); host.remove() }
})
