import { useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpRight, Check, Package, Square, Trash2, X } from 'lucide-react'
import { Button } from './ui/button'
import { managerName } from '../lib/packages'
import { isActive } from '../hooks/use-operations'
import type { Operation } from '../lib/types'
const phaseLabels: Record<string, string> = { authorizing: 'Waiting for administrator approval', downloading: 'Downloading package files', preparing: 'Preparing your package', applying: 'Applying changes to your workspace', removing: 'Removing package files', finishing: 'Finishing up', working: 'Your package manager is working', stopping: 'Stopping safely…' }
export function OperationProgress({ operation, onCancel, onDismiss }: { operation: Operation; onCancel: () => Promise<void>; onDismiss: () => void }) {
  const active = isActive(operation)
  const [elapsed, setElapsed] = useState(0)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => { if (!active) return; setElapsed(0); setError(''); const start = Date.now(); const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000); return () => clearInterval(timer) }, [operation.id, active])
  const action = operation.request.action
  const verb = action === 'install' ? active ? 'Installing' : 'Installed' : action === 'remove' ? active ? 'Removing' : 'Removed' : active ? 'Updating' : 'Updated'
  const title = operation.status === 'failed' ? `Couldn’t ${action === 'managerupdate' ? 'update' : action} ${operation.request.package}` : operation.status === 'cancelled' ? `Stopped · ${operation.request.package}` : `${verb} ${operation.request.package}`
  const Icon = operation.status === 'succeeded' ? Check : action === 'install' ? ArrowDownToLine : action === 'remove' ? Trash2 : ArrowUpRight
  return <section className={`workspace-progress ${operation.status}`} aria-label="Package progress">
    <div className="progress-orbit"><span /><Icon size={22} /></div><div className="progress-body"><div className="progress-heading"><strong>{title}</strong><span>{active ? `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}` : managerName(operation.request.manager)}</span></div><p role="status">{error || (active ? phaseLabels[operation.phase] || phaseLabels.working : operation.message)}</p><div className={`premium-progress-track ${active ? 'is-active' : ''}`} role="progressbar" aria-label={title} aria-valuetext={active ? phaseLabels[operation.phase] || phaseLabels.working : operation.status} aria-valuemin={0} aria-valuemax={100} aria-valuenow={operation.status === 'succeeded' ? 100 : undefined}><span /></div><div className="progress-caption"><Package size={11} /><span>{managerName(operation.request.manager)}</span><span>·</span><span>{active ? 'You can keep exploring' : operation.status === 'succeeded' ? 'Ready in your workspace' : 'Your workspace has been refreshed'}</span></div></div>
    {active ? <Button variant="ghost" size="sm" disabled={pending || operation.status === 'cancelling'} onClick={() => { setPending(true); void onCancel().catch(() => setError('Could not stop yet. Please try again.')).finally(() => setPending(false)) }}><Square size={12} />{operation.status === 'cancelling' ? 'Stopping…' : 'Cancel'}</Button> : <button className="icon-button progress-dismiss" aria-label="Dismiss progress" onClick={onDismiss}><X size={16} /></button>}
  </section>
}
