import { GlobalPipCard } from './global-pip'
import { useState } from 'react'
import { useManagerChecks, useCachedPip } from '../hooks/use-manager-checks'
import { ArrowRight, ArrowUpRight, Blocks, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from './ui/button'
import type { Manager, OperationRequest } from '../lib/types'
export function ManagerWorkspace({ managers, busy, revision, onExplore, onUpdate, onRefresh }: { managers: Manager[]; busy: boolean; revision: number; onExplore: (id: string) => void; onUpdate: (request: OperationRequest) => Promise<void>; onRefresh: () => Promise<void> }) {
  const checks = useManagerChecks()
  const pip = useCachedPip()
  const { updates, loading } = checks
  const [startError, setError] = useState('')
  const error = startError || checks.error
  return <section className="workspace-page"><div className="page-heading"><div><div className="eyebrow">CONNECTED TO YOUR TOOLS</div><h1>Different managers. One home.</h1><p>Your package managers, with a little more clarity.</p></div><Button variant="secondary" disabled={loading || pip.loading} onClick={() => { void onRefresh(); void checks.refresh(); void pip.refresh() }}><RefreshCw size={14} className={loading ? 'spin' : ''} /> Check connections</Button></div>{error && <div className="catalog-notice" role="alert">{error}</div>}
    <div className="manager-cards compact-manager-cards">{managers.filter(m => m.id !== 'pip').map(m => { const update = updates.find(u => u.manager === m.id); return <article className="manager-card compact-manager" key={m.id}><div className="compact-manager-header"><span className="manager-logo"><Blocks size={22} /></span><div><h3>{m.name}</h3><p title={m.version || ''}>{m.version || 'Not installed'}</p></div><span className={`status-dot ${m.available ? 'online' : ''}`} title={m.available ? 'Connected' : 'Not detected'} /></div><div className="compact-manager-meta"><span>{m.available ? `${m.packageCount} packages` : 'Not detected'}</span><span>{loading && m.available ? 'Checking version…' : update?.availableVersion ? `New: ${update.availableVersion}` : update?.issue ? 'Check unavailable' : m.available && update ? 'Up to date' : ''}</span></div>{(m.error || update?.issue) && <p className="manager-error">{m.error ? 'Package inventory is unavailable.' : update?.issue}</p>}{m.available && <div className="compact-manager-actions"><Button variant="ghost" size="sm" onClick={() => onExplore(m.id)}>Explore <ArrowRight size={13} /></Button>{update?.availableVersion && <Button size="sm" disabled={busy || loading} onClick={() => { setError(''); void onUpdate({ manager: m.id, package: m.id, action: 'managerupdate' }).catch(e => setError(String(e))) }}><ArrowUpRight size={13} /> Update manager</Button>}</div>}</article> })}<GlobalPipCard revision={revision} busy={busy} onExplore={() => onExplore('pip')} onUpdate={onUpdate} /></div><div className="info-callout"><ShieldCheck size={20} /><div><strong>Your tools stay in your control.</strong><p>Manager updates upgrade the manager itself. Your operating system asks when administrator permission is needed.</p></div></div>
  </section>
}
