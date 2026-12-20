import { useTranslation } from 'react-i18next'
import { userError, t } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { FolderOpen, Plus, RefreshCw, FileText, Box, ArrowUpRight, Trash2, Check, X } from 'lucide-react'
import { invoke } from '@tauri-apps/api/core'
import { Button } from './ui/button'
import { isDesktop } from '../lib/bridge'
export interface PythonProject { id: string; name: string; path: string; environment: string | null; requirements: string[]; pythonAvailable: boolean; available: boolean }
interface PythonPackage { name: string; version: string; latest_version?: string }
interface Inventory { packages: PythonPackage[]; outdated: PythonPackage[]; issue: string | null }
export function PythonWorkspace({ busy, revision, onStarted }: { busy: boolean; revision: number; onStarted: () => Promise<void> }) {
  useTranslation()
  const [projects, setProjects] = useState<PythonProject[]>([])
  const [selected, setSelected] = useState('')
  const [restoring, setRestoring] = useState(isDesktop)
  const [connectionRevision, setConnectionRevision] = useState(0)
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
  useEffect(() => {
    if (!isDesktop) return
    let stale = false
    void invoke<PythonProject[]>('list_projects').then(saved => {
      if (stale) return
      setProjects(saved); setSelected(saved.find(p => p.available)?.id || saved[0]?.id || '')
    }).catch(e => { if (!stale) setError(userError(e)) }).finally(() => { if (!stale) setRestoring(false) })
    return () => { stale = true }
  }, [])
  async function select() {
    try { const p = await invoke<PythonProject | null>('select_project'); if (!p) return; setProjects(prev => [...prev.filter(x => x.id !== p.id), p]); setSelected(p.id); setConnectionRevision(n => n + 1); setError('') } catch (e) { setError(userError(e)) }
  }
  useEffect(() => {
    setMarked([]); setFilter(''); setName('')
    if (!selected || !projects.find(p => p.id === selected)?.available) { setInventory({ packages: [], outdated: [], issue: null }); return }
    let stale = false; setLoading(true); setError(''); setInventory({ packages: [], outdated: [], issue: null })
    void (async () => { try {
      const p = await invoke<PythonProject>('get_project', { id: selected }); if (stale) return
      setProjects(prev => prev.map(x => x.id === p.id ? p : x)); setRequirements(p.requirements[0] || '')
      if (p.environment) { const list = await invoke<Inventory>('get_environment_packages', { id: selected }); if (!stale) setInventory(list) }
    } catch (e) { if (!stale) setError(userError(e)) } finally { if (!stale) setLoading(false) } })()
    return () => { stale = true }
  }, [selected, revision, connectionRevision])
  async function change(action: string, pkg?: string) {
    if (!project || busy || pending) return
    setPending(true); setError('')
    try { await invoke('start_environment_change', { change: { project: project.id, action, package: pkg || null, requirements: action === 'requirements' ? requirements : null, packages: action === 'removeMany' ? marked : [] } }); await onStarted(); if (action === 'removeMany') setMarked([]); if (action === 'install') setName('') } catch (e) { setError(userError(e)) } finally { setPending(false) }
  }
  async function disconnect(id: string) {
    if (busy || pending || detaching) return
    setDetaching(true); setError('')
    try { await invoke('disconnect_project', { id }); const remaining = projects.filter(p => p.id !== id); setProjects(remaining); if (selected === id) setSelected(remaining[0]?.id || '') } catch (e) { setError(userError(e)) } finally { setDetaching(false) }
  }
  const filtered = inventory.packages.filter(p => p.name.toLowerCase().includes(filter.toLowerCase()))
  const allMarked = filtered.length > 0 && filtered.every(p => marked.includes(p.name))
  function toggle(name: string) { setMarked(prev => prev.includes(name) ? prev.filter(n => n !== name) : prev.length < 100 ? [...prev, name] : prev) }
  return <section className="workspace-page python-workspace"><div className="page-heading"><div><div className="eyebrow">{t("environments.eyebrow")}</div><h1>{t("environments.title")}</h1><p>{t("environments.description")}</p></div><Button variant="secondary" disabled={!isDesktop || pending || restoring} onClick={() => void select()}><FolderOpen size={16} /> {t("environments.chooseFolder")}</Button></div>
    {error && <div className="catalog-notice" role="alert">{error}</div>}
    {project && !project.available && <div className="catalog-notice" role="alert">{t("environments.projectUnavailable")}</div>}
    {restoring && <p className="catalog-note" role="status">{t("environments.restoring")}</p>}
    {!project ? <div className="python-welcome"><span className="python-emblem"><Box size={34} strokeWidth={1.3} /></span><h2>{t("environments.welcome.title")}</h2><p>{t("environments.welcome.description")}</p><Button disabled={!isDesktop || restoring} onClick={() => void select()}><FolderOpen size={16} /> {t("environments.openProject")}</Button><small>{t("environments.accessDescription")}</small></div> : <>
      <div className="project-switcher" role="tablist" aria-label={t("environments.projectsLabel")}>{projects.map(p => <div className={`project-chip ${selected === p.id ? 'selected' : ''}`} key={p.id}><button role="tab" aria-selected={selected === p.id} onClick={() => setSelected(p.id)}><FolderOpen size={15} />{p.name}</button><button className="project-disconnect" aria-label={t("environments.disconnectLabel", { name: p.name })} title={t("environments.disconnectTooltip")} disabled={busy || pending || detaching} onClick={() => void disconnect(p.id)}><X size={14} /></button></div>)}</div>
      <div className="environment-card"><div className="environment-heading"><span className="manager-logo"><Box size={23} /></span><div><h2>{project.name}</h2><p title={project.path}>{project.path}</p></div><span className={`connection-pill ${project.environment ? 'connected' : ''}`}>{project.environment ? <><Check size={12} /> {project.environment}</> : t("environments.noEnvironment")}</span></div>
        {project.available && !project.environment && <div className="environment-create"><div><strong>{t("environments.create.title")}</strong><p>{project.pythonAvailable ? t("environments.create.description") : t("environments.create.missingPython")}</p></div><Button disabled={busy || pending || !project.pythonAvailable} onClick={() => void change('create')}><Plus size={15} /> {t("environments.create.action")}</Button></div>}
        {project.environment && <div className="environment-controls"><form onSubmit={e => { e.preventDefault(); void change('install', name.trim()) }}><input aria-label={t("environments.install.nameLabel")} placeholder={t("python.install.namePlaceholder")} maxLength={128} value={name} onChange={e => setName(e.target.value)} /><Button disabled={busy || pending || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name.trim())}><Plus size={14} /> {t("python.install.action")}</Button></form><p>{t("environments.install.scopeDescription")}</p></div>}
      </div>
      {!!project.requirements.length && <div className="requirements-card"><span className="manager-logo"><FileText size={21} /></span><div><strong>{t("environments.requirements.title")}</strong><p>{t("environments.requirements.description")}</p><select aria-label={t("environments.requirements.fileLabel")} value={requirements} onChange={e => setRequirements(e.target.value)}>{project.requirements.map(r => <option key={r}>{r}</option>)}</select></div><Button variant="secondary" disabled={!project.environment || busy || pending || !requirements} onClick={() => void change('requirements')}><ArrowUpRight size={14} /> {t("environments.requirements.install")}</Button></div>}
      {project.environment && <><div className="environment-list-heading"><h2>{t("environments.packages.title")} <span className="count-badge">{inventory.packages.length}</span></h2><input aria-label={t("environments.packages.filterLabel")} placeholder={t("python.packages.filterPlaceholder")} value={filter} onChange={e => setFilter(e.target.value)} /></div>{!!inventory.packages.length && <div className="environment-selection-row"><label className="select-all-packages"><input type="checkbox" aria-label={t("environments.selection.selectAllLabel")} checked={allMarked} disabled={busy || pending || loading || !filtered.length} onChange={() => setMarked(prev => allMarked ? prev.filter(n => !filtered.some(p => p.name === n)) : [...new Set([...prev, ...filtered.map(p => p.name)])].slice(0,100))} /><span>{t("environments.selection.selectVisible")}</span></label>{marked.length > 0 ? <div className="inline-package-selection" role="region" aria-label={t("environments.selection.regionLabel")}><span>{t("environments.selection.count", { count: marked.length })}</span><button aria-label={t("environments.selection.clearLabel")} disabled={busy || pending} onClick={() => setMarked([])}>{t("common.actions.clear")}</button><Button size="sm" disabled={busy || pending || loading} onClick={() => void change('removeMany')}><Trash2 size={14} /> {t("environments.selection.remove")}</Button></div> : <small>{t("environments.selection.limitDescription")}</small>}</div>}{loading && <p className="catalog-note"><RefreshCw size={14} className="spin" /> {t("environments.packages.loading")}</p>}{inventory.issue && <div className="catalog-notice">{userError(inventory.issue)} {t("environments.packages.partialInventory")}</div>}<div className="environment-packages">{filtered.map(p => { const update = inventory.outdated.find(u => u.name.toLowerCase() === p.name.toLowerCase()); return <div className={`environment-package ${marked.includes(p.name) ? 'is-selected' : ''}`} key={p.name}><input type="checkbox" aria-label={t("environments.selection.packageLabel", { name: p.name })} checked={marked.includes(p.name)} disabled={busy || pending || loading || (!marked.includes(p.name) && marked.length >= 100)} onChange={() => toggle(p.name)} /><span className="python-package-icon"><Box size={17} /></span><div><strong>{p.name}</strong><small>{p.version}{update && ` → ${update.latest_version}`}</small></div>{update && <Button size="sm" disabled={busy || pending} onClick={() => void change('update', p.name)}><ArrowUpRight size={13} /> {t("common.actions.update")}</Button>}<button className="icon-button" aria-label={t("environments.packages.removeLabel", { name: p.name })} title={t("environments.packages.removeTooltip")} disabled={busy || pending} onClick={() => void change('remove', p.name)}><Trash2 size={16} /></button></div> })}</div>{!loading && !error && !inventory.packages.length && <p className="catalog-note">{t("environments.packages.empty")}</p>}</>}
    </>}
  </section>
}
