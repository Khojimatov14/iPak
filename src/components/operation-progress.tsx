import { useTranslation } from 'react-i18next'
import { operationTitle, operationMessage, t } from '../lib/i18n'
import { useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpRight, Check, Package, Square, Trash2, X } from 'lucide-react'
import { Button } from './ui/button'
import { managerName } from '../lib/packages'
import { isActive } from '../hooks/use-operations'
import type { TranslationKey } from '../lib/translation-types'
import type { Operation } from '../lib/types'
const phaseLabels: Record<string, TranslationKey> = { authorizing: "operations.phases.authorizing", downloading: "operations.phases.downloading", preparing: "operations.phases.preparing", applying: "operations.phases.applying", removing: "operations.phases.removing", finishing: "operations.phases.finishing", working: "operations.phases.working", stopping: "operations.phases.stopping" }
export function OperationProgress({ operation, onCancel, onDismiss, managerLabel }: { managerLabel?: string; operation: Operation; onCancel: () => Promise<void>; onDismiss: () => void }) {
  useTranslation()
  const active = isActive(operation)
  const [elapsed, setElapsed] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (!active) return; setElapsed(0); setError(''); const start = Date.now(); const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000); return () => clearInterval(timer) }, [operation.id, active])
  const action = operation.request.action
  const title = operationTitle(action, operation.status, operation.request.package)
  const Icon = operation.status === 'succeeded' ? Check : action === 'install' ? ArrowDownToLine : action === 'remove' ? Trash2 : ArrowUpRight
  return <section className={`workspace-progress ${operation.status}`} aria-label={t("operations.progressLabel")}>
    <div className="progress-orbit"><span /><Icon size={22} /></div><div className="progress-body"><div className="progress-heading"><strong>{title}</strong><span>{active ? `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : (managerLabel || managerName(operation.request.manager))}</span></div><p role="status">{error || (active ? t(phaseLabels[operation.phase] || phaseLabels.working) : operationMessage(operation))}</p><div className={`premium-progress-track ${active ? 'is-active' : ''}`} role="progressbar" aria-label={title} aria-valuetext={active ? t(phaseLabels[operation.phase] || phaseLabels.working) : title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={operation.status === 'succeeded' ? 100 : undefined}><span /></div><div className="progress-caption"><Package size={11} /><span>{(managerLabel || managerName(operation.request.manager))}</span><span>·</span><span>{active ? t("operations.caption.exploring") : operation.status === 'succeeded' ? t("operations.caption.ready") : t("operations.caption.refreshed")}</span></div></div>
    {active ? <Button variant="ghost" size="sm" disabled={pending || operation.status === 'cancelling'} onClick={() => { setPending(true); void onCancel().catch(() => setError(t("errors.operationCancel"))).finally(() => setPending(false)) }}><Square size={12} />{operation.status === 'cancelling' ? t("operations.status.stopping") : t("common.actions.cancel")}</Button> : <button className="icon-button progress-dismiss" aria-label={t("operations.dismissLabel")} onClick={onDismiss}><X size={16} /></button>}
  </section>
}
