import { useEffect, useState } from 'react'
import { FolderOpen, Plus, RefreshCw, FileText, Box, ArrowUpRight, Trash2, Check, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from './ui/button'
import { isDesktop } from '../lib/bridge'
export interface PythonProject { id: string; name: string; path: string; environment: string | null; requirements: string[]; pythonAvailable: boolean }
interface PythonPackage { name: string; version: string; latest_version?: string }
interface Inventory { packages: PythonPackage[]; outdated: PythonPackage[]; issue: string | null }
export function PythonWorkspace({ busy, revision, onStarted }: { busy: boolean; revision: number; onStarted: () => Promise<void> }) {
  const [projects, setProjects] = useState<PythonProject[]>([])
  const [selected, setSelected] = useState('')
  const [inventory, setInventory] = useState<Inventory>({ packages: [], outdated: [], issue: null })
  const [loading, setLoading] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [filter, setFilter] = useState('')
  const [requirements, setRequirements] = useState('')
  const [marked, setMarked] = useState<string[]>([])
  const [detaching, setDetaching] = useState(false)
  const project = projects.find(p => p.id === selected)
  async function select() {
    try { const p = await invoke<PythonProject | null>('select_project'); if (!p) return; setProjects(prev => [...prev.filter(x => x.id !== p.id), p]); setSelected(p.id); setError('') } catch (e) { setError(String(e)) }
  }
  useEffect(() => {
    setMarked([]); setFilter(''); setName('')
    if (!selected) { setInventory({ packages: [], outdated: [], issue: null }); return }
    let stale = false; setLoading(true); setError(''); setInventory({ packages: [], outdated: [], issue: null })
    void (async () => { try {
      const p = await invoke<PythonProject>('get_project', { id: selected }); if (stale) return
      setProjects(prev => prev.map(x => x.id === p.id ? p : x)); setRequirements(p.requirements[0] || '')
      if (p.environment) { const list = await invoke<Inventory>('get_environment_packages', { id: selected }); if (!stale) setInventory(list) }
    } catch (e) { if (!stale) setError(String(e)) } finally { if (!stale) setLoading(false) } })()
    return () => { stale = true }
  }, [selected, revision])
  async function change(action: string, pkg?: string) {
    if (!project || busy || pending) return
    setPending(true); setError('')
    try { await invoke('start_environment_change', { change: { project: project.id, action, package: pkg || null, requirements: action === 'requirements' ? requirements : null, packages: action === 'removeMany' ? marked : [] } }); await onStarted(); if (action === 'removeMany') setMarked([]); if (action === 'install') setName('') } catch (e) { setError(String(e)) } finally { setPending(false) }
  }
  async function disconnect(id: string) {
    if (busy || pending || detaching) return
    setDetaching(true); setError('')
    try { await invoke('disconnect_project', { id }); const remaining = projects.filter(p => p.id !== id); setProjects(remaining); if (selected === id) setSelected(remaining[0]?.id || '') } catch (e) { setError(String(e)) } finally { setDetaching(false) }
  }
  const filtered = inventory.packages.filter(p => p.name.toLowerCase().includes(filter.toLowerCase()))
  const allMarked = filtered.length > 0 && filtered.every(p => marked.includes(p.name))
  function toggle(name: string) { setMarked(prev => prev.includes(name) ? prev.filter(n => n !== name) : prev.length < 100 ? [...prev, name] : prev) }
  return <section className="workspace-page python-workspace"><div className="page-heading"><div><div className="eyebrow">A SPACE FOR EACH PROJECT</div><h1>Python, in its own space.</h1><p>Choose a project. Keep its environment and dependencies together.</p></div><Button variant="secondary" disabled={!isDesktop || pending} onClick={() => void select()}><FolderOpen size={16} /> Choose folder</Button></div>
    {error && <div className="catalog-notice" role="alert">{error}</div>}
    {!project ? <div className="python-welcome"><span className="python-emblem"><Box size={34} strokeWidth={1.3} /></span><h2>Every project deserves its own space.</h2><p>Open a folder to manage an existing .venv or venv, or create a new .venv. Requirements files are discovered automatically.</p><Button disabled={!isDesktop} onClick={() => void select()}><FolderOpen size={16} /> Open a project</Button><small>Project folders are accessible only after you choose them.</small></div> : <>
      <div className="project-switcher" role="tablist" aria-label="Python projects">{projects.map(p => <div className={`project-chip ${selected === p.id ? 'selected' : ''}`} key={p.id}><button role="tab" aria-selected={selected === p.id} onClick={() => setSelected(p.id)}><FolderOpen size={15} />{p.name}</button><button className="project-disconnect" aria-label={`Disconnect project ${p.name}`} title="Disconnect from iPak. Project files stay unchanged." disabled={busy || pending || detaching} onClick={() => void disconnect(p.id)}><X size={14} /></button></div>)}</div>
      <div className="environment-card"><div className="environment-heading"><span className="manager-logo"><Box size={23} /></span><div><h2>{project.name}</h2><p title={project.path}>{project.path}</p></div><span className={`connection-pill ${project.environment ? 'connected' : ''}`}>{project.environment ? <><Check size={12} /> {project.environment}</> : 'No environment'}</span></div>
        {!project.environment && <div className="environment-create"><div><strong>A clean start for your dependencies.</strong><p>{project.pythonAvailable ? 'Create .venv in this folder with your installed Python 3.' : 'Install Python 3 on this device, then reopen the folder.'}</p></div><Button disabled={busy || pending || !project.pythonAvailable} onClick={() => void change('create')}><Plus size={15} /> Create .venv</Button></div>}
        {project.environment && <div className="environment-controls"><form onSubmit={e => { e.preventDefault(); void change('install', name.trim()) }}><input aria-label="Python package name" placeholder="Package name, e.g. requests" maxLength={128} value={name} onChange={e => setName(e.target.value)} /><Button disabled={busy || pending || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name.trim())}><Plus size={14} /> Install package</Button></form><p>Changes apply only to this project’s virtual environment.</p></div>}
      </div>
      {!!project.requirements.length && <div className="requirements-card"><span className="manager-logo"><FileText size={21} /></span><div><strong>Project requirements</strong><p>Install dependencies declared in your chosen file.</p><select aria-label="Requirements file" value={requirements} onChange={e => setRequirements(e.target.value)}>{project.requirements.map(r => <option key={r}>{r}</option>)}</select></div><Button variant="secondary" disabled={!project.environment || busy || pending || !requirements} onClick={() => void change('requirements')}><ArrowUpRight size={14} /> Install requirements</Button></div>}
      {project.environment && <><div className="environment-list-heading"><h2>Environment packages <span className="count-badge">{inventory.packages.length}</span></h2><input aria-label="Filter environment packages" placeholder="Filter packages…" value={filter} onChange={e => setFilter(e.target.value)} /></div>{!!inventory.packages.length && <div className="environment-selection-row"><label className="select-all-packages"><input type="checkbox" aria-label="Select all visible environment packages" checked={allMarked} disabled={busy || pending || loading || !filtered.length} onChange={() => setMarked(prev => allMarked ? prev.filter(n => !filtered.some(p => p.name === n)) : [...new Set([...prev, ...filtered.map(p => p.name)])].slice(0,100))} /><span>Select visible packages</span></label>{marked.length > 0 ? <div className="inline-package-selection" role="region" aria-label="Selected environment packages"><span>{marked.length} selected</span><button aria-label="Clear package selection" disabled={busy || pending} onClick={() => setMarked([])}>Clear</button><Button size="sm" disabled={busy || pending || loading} onClick={() => void change('removeMany')}><Trash2 size={14} /> Remove selected</Button></div> : <small>Up to 100 at once</small>}</div>}{loading && <p className="catalog-note"><RefreshCw size={14} className="spin" /> Reading packages and checking updates…</p>}{inventory.issue && <div className="catalog-notice">{inventory.issue} Installed packages are still shown.</div>}<div className="environment-packages">{filtered.map(p => { const update = inventory.outdated.find(u => u.name.toLowerCase() === p.name.toLowerCase()); return <div className={`environment-package ${marked.includes(p.name) ? 'is-selected' : ''}`} key={p.name}><input type="checkbox" aria-label={`Select Python package ${p.name}`} checked={marked.includes(p.name)} disabled={busy || pending || loading || (!marked.includes(p.name) && marked.length >= 100)} onChange={() => toggle(p.name)} /><span className="python-package-icon"><Box size={17} /></span><div><strong>{p.name}</strong><small>{p.version}{update && ` → ${update.latest_version}`}</small></div>{update && <Button size="sm" disabled={busy || pending} onClick={() => void change('update', p.name)}><ArrowUpRight size={13} /> Update</Button>}<button className="icon-button" aria-label={`Remove Python package ${p.name}`} title="Remove from environment" disabled={busy || pending} onClick={() => void change('remove', p.name)}><Trash2 size={16} /></button></div> })}</div>{!loading && !error && !inventory.packages.length && <p className="catalog-note">This environment has no installed packages yet.</p>}</>}
    </>}
  </section>
}
