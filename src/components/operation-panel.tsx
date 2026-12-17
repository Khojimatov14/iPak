import { useEffect, useRef, useState } from 'react'
import { Copy, Loader2, Square, Terminal } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Button } from './ui/button'
import { forgetAdministratorPassword, getOperationPlan, isDesktop } from '../lib/bridge'
import { isActive } from '../hooks/use-operations'
import type { InstallPlan, Operation, OperationRequest, AuthorizationInput } from '../lib/types'
export function OperationPanel({ open, onOpenChange, request, operation, busy, onStart, onCancel, connectionError }: { open: boolean; onOpenChange: (open: boolean) => void; request: OperationRequest | null; operation: Operation | null; busy: boolean; onStart: (r: OperationRequest, authorization?: AuthorizationInput) => Promise<void>; onCancel: () => Promise<void>; connectionError: string | null }) {
  const [plan, setPlan] = useState<InstallPlan | null>(null)
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [follow, setFollow] = useState(true)
  const [remember, setRemember] = useState(false)
  const [useSaved, setUseSaved] = useState(false)
  const [credentialNotice, setCredentialNotice] = useState('')
  const passwordRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (passwordRef.current) passwordRef.current.value = ''; setRemember(false); setUseSaved(false); setCredentialNotice('') }, [request, open])
  async function authorize() {
    if (!request || !plan) return
    if (!plan.requiresElevation) return onStart(request)
    const password = useSaved ? undefined : passwordRef.current?.value
    if (!useSaved && !password) throw Error('Enter your login password or select the saved password.')
    try { await onStart(request, { password, useSaved, remember: !useSaved && remember, consentToStore: !useSaved && remember }) }
    finally { if (passwordRef.current) passwordRef.current.value = '' }
  }
  const end = useRef<HTMLDivElement>(null)
  const matching = operation && (!request || (request.manager === operation.request.manager && request.package === operation.request.package && request.action === operation.request.action)) ? operation : null
  const showing = matching && !request ? matching : null
  const target = request || showing?.request
  useEffect(() => { let alive = true; setPlan(null); setError(''); if (request) void getOperationPlan(request).then(p => { if (alive) setPlan(p) }).catch(e => { if (alive) setError(String(e)) }); return () => { alive = false } }, [request])
  useEffect(() => { if (follow) end.current?.scrollIntoView({ block: 'nearest' }) }, [showing?.logs, follow])
  async function run(action: () => Promise<void>) { setPending(true); setError(''); try { await action() } catch (e) { setError(String(e)) } finally { setPending(false) } }
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent className="operation-dialog"><div className="sheet-eyebrow"><Terminal size={16} /> PACKAGE OPERATION</div><DialogTitle className="sheet-title">{target ? `${target.action[0].toUpperCase()}${target.action.slice(1)} ${target.package}` : 'Package operation'}</DialogTitle><DialogDescription className="sheet-description">{target?.manager} · Runs locally on your machine</DialogDescription>
    {request && <>{plan ? <><pre className="operation-command">{plan.requiresElevation ? 'sudo — reviewed operation: ' : ''}{plan.executable} {plan.args.join(' ')}</pre><p className="operation-disclosure">This will change packages and may change dependencies. {request.action === 'remove' && 'Removing this package may affect tools that depend on it. '}The manager resolves the version. Cancellation stops work but does not undo completed changes.</p>{plan.requiresElevation && <section className="authorization-box" aria-label="Administrator authorization"><h3>Administrator authorization</h3><p id="credential-disclosure">Enter your computer’s login password to authorize this operation. Saving is optional and off by default. If you choose to remember it, iPak saves it in macOS Keychain or Linux Secret Service, protected by your OS credential store. It is never saved in project files, SQLite, browser storage or logs.</p><p>Your OS keychain encrypts saved credentials according to its configuration. iPak must decrypt the password briefly to use it. Save only on a trusted device; an unlocked account or compromised application can expose saved credentials.</p>{isDesktop ? <><label className="authorization-choice"><input type="checkbox" checked={useSaved} onChange={e => { setUseSaved(e.target.checked); setRemember(false); if (passwordRef.current) passwordRef.current.value = '' }} /> Use my saved password for this operation</label>{!useSaved && <><label htmlFor="administrator-password">Login password</label><input ref={passwordRef} id="administrator-password" type="password" autoComplete="off" spellCheck={false} aria-describedby="credential-disclosure" /><label className="authorization-choice"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> I agree to save this password in my OS credential store</label></>}<button className="forget-credential" disabled={pending} onClick={() => void run(async () => { await forgetAdministratorPassword(); setUseSaved(false); setCredentialNotice('Saved password removed from the OS credential store.') })}>Forget saved password</button>{credentialNotice && <p role="status">{credentialNotice}</p>}</> : <p>Credential entry is available only in the desktop application. This browser preview never accepts administrator passwords.</p>}</section>}<Button disabled={!isDesktop || !plan.executableEnabled || busy || pending} onClick={() => void run(authorize)}>{pending && <Loader2 size={16} className="spin" />} Confirm {request.action}</Button>{!isDesktop && <p className="operation-disclosure">Design preview only. Open the desktop app to run this operation.</p>}{busy && <p role="status">Another operation is running. Finish or cancel it first.</p>}</> : !error && <p role="status">Preparing command…</p>}</>}
    {showing && <><div className={`operation-status ${showing.status}`} role="status">{isActive(showing) && <Loader2 className="spin" size={18} />}<strong>{showing.status}</strong>{showing.exitCode !== null && <span>Exit {showing.exitCode}</span>}</div>{isActive(showing) && <div className="operation-progress" role="progressbar" aria-label="Package manager is running" aria-valuetext={showing.status}><span /></div>}<p className="operation-disclosure">{showing.message}</p><div className="operation-log-toolbar"><span>Live output · latest 1,200 chunks</span><label><input type="checkbox" checked={follow} onChange={e => setFollow(e.target.checked)} /> Follow</label><button aria-label="Copy operation logs" onClick={() => void run(() => navigator.clipboard.writeText(showing.logs.map(l => `[${l.stream}] ${l.text}`).join('')))}><Copy size={15} /></button></div><pre className="operation-logs" aria-label="Operation logs" tabIndex={0}>{showing.droppedLogs > 0 && `[${showing.droppedLogs} older log chunks omitted]\n`}{showing.logs.map(l => <span key={l.sequence} className={l.stream}>{l.text}</span>)}<div ref={end} /></pre>{isActive(showing) && <Button variant="secondary" disabled={pending || showing.status === 'cancelling'} onClick={() => void run(onCancel)}><Square size={14} />{showing.status === 'cancelling' ? 'Stopping…' : 'Cancel operation'}</Button>}</>}
    {(error || connectionError) && <p className="operation-error" role="alert">{error || connectionError}</p>}
  </DialogContent></Dialog>
}
