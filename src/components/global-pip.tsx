import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { ArrowRight, ArrowUpRight, Box, Check, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from './ui/button'
import { isDesktop } from '../lib/bridge'
import type { OperationRequest } from '../lib/types'
interface PipPackage { name: string; version: string; latest_version?: string }
interface GlobalPip { python: string; pythonVersion: string; version: string; packages: PipPackage[]; outdated: PipPackage[]; issue: string | null }
function useGlobalPip(revision: number) {
  const [data, setData] = useState<GlobalPip | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!isDesktop) return
    let stale = false; setLoading(true); setError('')
    void (async () => { try {
      const snapshot = await invoke<GlobalPip>('get_global_pip', { outdated: false })
      if (!snapshot?.packages || !snapshot.python) throw Error('Global pip could not be detected.')
      if (stale) return; setData(snapshot)
      const checked = await invoke<GlobalPip>('get_global_pip', { outdated: true }); if (!stale) setData(checked)
    } catch (e) { if (!stale) setError(String(e)) } finally { if (!stale) setLoading(false) } })()
    return () => { stale = true }
  }, [revision, attempt])
  return { data, loading, error, refresh: () => setAttempt(n => n + 1) }
}
export function GlobalPipCard({ revision, busy, onExplore, onUpdate }: { revision: number; busy: boolean; onExplore: () => void; onUpdate: (request: OperationRequest) => Promise<void> }) {
  const { data, loading, error } = useGlobalPip(revision)
  const [startError, setStartError] = useState('')
  const update = data?.outdated.find(p => p.name.toLowerCase() === 'pip')
  return <article className="manager-card compact-manager global-pip-card"><div className="compact-manager-header"><span className="manager-logo"><Box size={22} /></span><div><h3>pip <span className="scope-label">Global</span></h3><p>{data ? `pip ${data.version} · ${data.pythonVersion}` : loading ? 'Detecting Python…' : 'Not detected'}</p></div><span className={`status-dot ${data ? 'online' : ''}`} /></div><div className="compact-manager-meta"><span>{data ? `${data.packages.length} packages` : 'Base Python environment'}</span><span>{loading ? 'Checking version…' : update ? `New: ${update.latest_version}` : error || data?.issue ? 'Check unavailable' : data ? 'Up to date' : ''}</span></div>{(error || data?.issue || startError) && <p className="manager-error">{startError || error || data?.issue}</p>}{data && <div className="compact-manager-actions"><Button size="sm" variant="ghost" onClick={onExplore}>Manage global packages <ArrowRight size={13} /></Button>{update && !loading && !error && <Button size="sm" disabled={busy} onClick={() => { void onUpdate({ manager: 'pip', package: 'pip', action: 'managerupdate' }).catch(e => setStartError(String(e))) }}><ArrowUpRight size={13} /> Update manager</Button>}</div>}</article>
}
export function GlobalPipWorkspace({ revision, busy, onStart }: { revision: number; busy: boolean; onStart: (request: OperationRequest) => Promise<void> }) {
  const { data, loading, error, refresh } = useGlobalPip(revision)
  const [name, setName] = useState('')
  const [filter, setFilter] = useState('')
  const [pending, setPending] = useState(false)
  const [changeError, setChangeError] = useState('')
  async function change(pkg: string, action: OperationRequest['action']) { if (busy || pending) return; setPending(true); setChangeError(''); try { await onStart({ manager: 'pip', package: pkg, action }); if (action === 'install') setName('') } catch (e) { setChangeError(String(e)) } finally { setPending(false) } }
  return <section className="workspace-page"><div className="page-heading"><div><div className="eyebrow">PYTHON ON YOUR DEVICE</div><h1>Your global Python tools.</h1><p>Manage pip packages in your base Python installation.</p></div><Button variant="secondary" disabled={loading} onClick={refresh}><RefreshCw size={14} className={loading ? 'spin' : ''} /> Refresh</Button></div>{(error || changeError) && <div className="catalog-notice" role="alert">{changeError || error}</div>}{data && <><div className="environment-card"><div className="environment-heading"><span className="manager-logo"><Box size={23} /></span><div><h2>pip {data.version} <span className="scope-label">Global</span></h2><p>{data.pythonVersion} · {data.python}</p></div><span className="connection-pill connected"><Check size={12} /> Base Python</span></div><div className="environment-controls"><form onSubmit={e => { e.preventDefault(); void change(name.trim(), 'install') }}><input aria-label="Global Python package name" placeholder="Package name, e.g. requests" value={name} onChange={e => setName(e.target.value)} maxLength={128} /><Button disabled={busy || pending || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name.trim())}><Plus size={14} /> Install package</Button></form><p>Global scope is the default here. Use Environments for dependencies that belong to a project.</p></div></div><div className="environment-list-heading"><h2>Global packages <span className="count-badge">{data.packages.length}</span></h2><input aria-label="Filter global Python packages" placeholder="Filter packages…" value={filter} onChange={e => setFilter(e.target.value)} /></div>{loading && <p className="catalog-note">Checking package updates…</p>}{data.issue && <div className="catalog-notice">{data.issue}</div>}<div className="environment-packages">{data.packages.filter(p => p.name.toLowerCase().includes(filter.toLowerCase())).map(p => { const update = data.outdated.find(u => u.name.toLowerCase() === p.name.toLowerCase()); return <div className="environment-package" key={p.name}><span className="python-package-icon"><Box size={17} /></span><div><strong>{p.name}</strong><small>{p.version}{update && ` → ${update.latest_version}`}</small></div>{update && <Button size="sm" disabled={busy || pending || loading} onClick={() => void change(p.name, 'update')}><ArrowUpRight size={13} /> Update</Button>}<button className="icon-button" aria-label={`Remove global Python package ${p.name}`} disabled={busy || pending} onClick={() => void change(p.name, 'remove')}><Trash2 size={16} /></button></div> })}</div></>}</section>
}
