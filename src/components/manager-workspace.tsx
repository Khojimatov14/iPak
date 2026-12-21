import { supportsAction } from '../lib/packages'
import { useTranslation } from 'react-i18next'
import { managerUpdateMessage, userError, t } from '../lib/i18n'
import { ManagerInstallButton } from './manager-install-button'
import { GlobalPipCard } from './global-pip'
import { useState } from 'react'
import { useManagerChecks, useCachedPip } from '../hooks/use-manager-checks'
import { ArrowRight, ArrowUpRight, Blocks, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from './ui/button'
import type { Manager, OperationRequest } from '../lib/types'
export function ManagerWorkspace({ managers, busy, revision, onExplore, onUpdate, onRefresh }: { managers: Manager[]; busy: boolean; revision: number; onExplore: (id: string) => void; onUpdate: (request: OperationRequest) => Promise<void>; onRefresh: () => Promise<void> }) {
  useTranslation()
  const checks = useManagerChecks()
  const pip = useCachedPip()
  const { updates, loading } = checks
  const [startError, setError] = useState('')
  const error = startError || (checks.error ? userError(checks.error) : null)
  return <section className="workspace-page"><div className="page-heading"><div><div className="eyebrow">{t("managers.eyebrow")}</div><h1>{t("managers.title")}</h1><p>{t("managers.description")}</p></div><Button variant="secondary" disabled={loading || pip.loading} onClick={() => { void onRefresh(); void checks.refresh(); void pip.refresh() }}><RefreshCw size={14} className={loading ? 'spin' : ''} /> {t("managers.actions.check")}</Button></div>{error && <div className="catalog-notice" role="alert">{error}</div>}
    <div className="manager-cards compact-manager-cards">{managers.filter(m => m.id !== 'pip').map(m => { const update = updates.find(u => u.manager === m.id); return <article className="manager-card compact-manager" key={m.id}><div className="compact-manager-header"><span className="manager-logo"><Blocks size={22} /></span><div><h3>{m.name}</h3><p title={m.version || ''}>{m.version || t("managers.status.notInstalled")}</p></div><span className={`status-dot ${m.available ? 'online' : ''}`} title={m.available ? t("managers.status.connected") : t("managers.status.notDetected")} /></div><div className="compact-manager-meta"><span>{m.available ? t("packages.count", { count: m.packageCount }) : t("managers.status.notDetected")}</span><span>{loading && m.available ? t("managers.version.checking") : update?.availableVersion ? t("managers.version.available", { version: update.availableVersion }) : update?.issue ? t("managers.version.unavailable") : m.available && update ? t("managers.version.current") : ''}</span></div>{(m.error || update?.issue) && <p className="manager-error">{m.error ? t("errors.managerInventory") : managerUpdateMessage(update?.issue)}</p>}{!m.available && <div className="compact-manager-actions"><ManagerInstallButton manager={m.id} name={m.name} onError={setError} /></div>}{m.available && <div className="compact-manager-actions"><Button variant="ghost" size="sm" disabled={m.capabilities?.search === false} onClick={() => onExplore(m.id)}>{t("managers.actions.explore")} <ArrowRight size={13} /></Button>{update?.availableVersion && supportsAction(m, 'managerupdate') && <Button size="sm" disabled={busy || loading} onClick={() => { setError(''); void onUpdate({ manager: m.id, package: m.id, action: 'managerupdate' }).catch(e => setError(userError(e))) }}><ArrowUpRight size={13} /> {t("managers.actions.update")}</Button>}</div>}</article> })}<GlobalPipCard revision={revision} busy={busy} onExplore={() => onExplore('pip')} onUpdate={onUpdate} /></div><div className="info-callout"><ShieldCheck size={20} /><div><strong>{t("managers.info.title")}</strong><p>{t("managers.info.description")}</p></div></div>
  </section>
}
