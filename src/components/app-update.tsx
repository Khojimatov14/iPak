import { useTranslation } from 'react-i18next'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { t } from '../lib/i18n'
import { isDesktop } from '../lib/bridge'
import type { useAppUpdate } from '../hooks/use-app-update'

export function AppUpdate({ update, packageBusy }: { update: ReturnType<typeof useAppUpdate>; packageBusy: boolean }) {
  useTranslation()
  if (!isDesktop || !['available', 'downloading', 'installing', 'restart'].includes(update.phase)) return null
  const { phase, percent } = update
  const label = phase === 'available' ? t('appUpdate.installApp')
    : phase === 'restart' ? t('appUpdate.restartApp') : t('appUpdate.updatingApp')
  return <button type="button" className="app-update-button" disabled={packageBusy || phase === 'downloading' || phase === 'installing'}
    title={packageBusy ? t('appUpdate.wait') : update.installError ? t('appUpdate.retryHint') : t('appUpdate.available', { version: update.version })}
    onClick={() => void (phase === 'restart' ? update.restart() : update.install())}>
    {update.active ? <RefreshCw size={16} className={phase !== 'restart' ? 'spin' : ''} /> : <ArrowDownToLine size={16} />}
    <span>{label}{phase === 'downloading' && percent !== null ? ` · ${percent}%` : ''}</span>
  </button>
}
