import { useTranslation } from 'react-i18next'
import { useEffect, useState } from 'react'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { t } from '../lib/i18n'
import { isDesktop, openAppReleases } from '../lib/bridge'
import type { useAppUpdate } from '../hooks/use-app-update'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Button } from './ui/button'
type UpdateControl = ReturnType<typeof useAppUpdate>
export function AppUpdate({ update, packageBusy }: { update: UpdateControl; packageBusy: boolean }) {
  useTranslation()
  const [confirm, setConfirm] = useState(false)
  const { phase, percent } = update
  useEffect(() => { if (phase === 'ready' || phase === 'restart' || update.installError) setConfirm(true); else if (['idle', 'checking', 'current', 'managed', 'error'].includes(phase)) setConfirm(false) }, [phase, update.installError])
  if (!isDesktop || !['available', 'downloading', 'ready', 'installing', 'restart'].includes(phase)) return null
  const working = phase === 'downloading' || phase === 'installing'
  const label = phase === 'available' ? t('appUpdate.installApp') : phase === 'ready' ? t('appUpdate.installRestart') : phase === 'restart' ? t('appUpdate.restartApp') : t('appUpdate.updatingApp')
  return <><button type="button" className="app-update-button" disabled={packageBusy || working}
    title={packageBusy ? t('appUpdate.wait') : update.installError ? t('appUpdate.retryHint') : t('appUpdate.available', { version: update.version })}
    onClick={() => { if (phase === 'ready' || phase === 'restart') setConfirm(true); else void update.install() }}>
    {update.active ? <RefreshCw size={16} className={phase !== 'restart' ? 'spin' : ''} /> : <ArrowDownToLine size={16} />}
    <span>{label}{phase === 'downloading' && percent !== null ? ` · ${percent}%` : ''}</span>
  </button><Dialog open={confirm} onOpenChange={open => { if (!working) setConfirm(open) }}><DialogContent className="confirmation-dialog app-update-dialog" data-busy={working} onEscapeKeyDown={e => { if (working) e.preventDefault() }} onInteractOutside={e => { if (working) e.preventDefault() }}><DialogTitle className="sheet-title">{t(working ? 'appUpdate.dialogWorking' : phase === 'restart' ? 'appUpdate.restartReady' : phase === 'available' && update.installError ? 'appUpdate.dialogFailed' : 'appUpdate.downloadReady')}</DialogTitle><DialogDescription className="sheet-description">{t(phase === 'restart' ? 'appUpdate.restartDescription' : 'appUpdate.confirmDescription', { version: update.version })}</DialogDescription>{update.installError && <p className="app-update-error" role="alert">{t('appUpdate.applyFailed')}</p>}{packageBusy && <p role="status">{t('appUpdate.wait')}</p>}<div className="app-update-actions"><Button variant="secondary" disabled={working} onClick={() => setConfirm(false)}>{t('appUpdate.later')}</Button><Button disabled={packageBusy || working} onClick={() => void (phase === 'restart' ? update.restart() : phase === 'ready' ? update.apply() : update.install())}>{working && <RefreshCw size={15} className="spin" />}{working ? t('appUpdate.updatingApp') : phase === 'restart' ? t('appUpdate.restartApp') : phase === 'available' ? t('common.actions.retry') : t('appUpdate.installRestart')}</Button></div></DialogContent></Dialog></>
}
export function AppUpdateNotice({ update }: { update: Pick<UpdateControl, 'previousFailure' | 'dismissFailure'> }) {
  useTranslation()
  const [error, setError] = useState(false)
  if (!update.previousFailure) return null
  return <div className="catalog-notice app-update-notice" role="alert"><span>{t('appUpdate.previousFailed', { current: update.previousFailure.currentVersion, target: update.previousFailure.targetVersion })}{error && <span>{t('errors.openBrowser')}</span>}</span><button onClick={() => void openAppReleases().catch(() => setError(true))}>{t('appUpdate.openReleases')}</button><button aria-label={t('notifications.dismissLabel')} onClick={() => void update.dismissFailure()}>{t('appUpdate.dismiss')}</button></div>
}
