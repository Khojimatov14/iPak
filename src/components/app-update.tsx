import { useTranslation } from 'react-i18next'
import { ArrowDownToLine, RefreshCw } from 'lucide-react'
import { t } from '../lib/i18n'
import { isDesktop } from '../lib/bridge'
import type { useAppUpdate } from '../hooks/use-app-update'

export function AppUpdate({ update, packageBusy }: { update: ReturnType<typeof useAppUpdate>; packageBusy: boolean }) {
  useTranslation()
  if (!isDesktop) return null
  const { phase, version, percent } = update
  const status = phase === 'available' ? t('appUpdate.available', { version })
    : phase === 'downloading' ? t('appUpdate.downloading')
    : phase === 'installing' ? t('appUpdate.installing')
    : phase === 'restart' ? t('appUpdate.restartReady')
    : phase === 'managed' ? t('appUpdate.managed')
    : phase === 'error' ? t('appUpdate.error')
    : phase === 'checking' ? t('appUpdate.checking')
    : phase === 'current' ? t('appUpdate.current') : t('appUpdate.title')
  return <section className={`app-update ${update.active ? 'is-active' : ''}`} aria-label={t('appUpdate.title')}>
    <div className="app-update-heading"><ArrowDownToLine size={16} /><strong>iPak</strong>
      {phase === 'available' ? <button disabled={packageBusy} onClick={() => void update.install()}>{t('appUpdate.install')}</button>
        : phase === 'restart' ? <button onClick={() => void update.restart()}>{t('appUpdate.restart')}</button>
        : !update.active && <button disabled={phase === 'checking'} onClick={() => void update.refresh()} aria-label={t('appUpdate.check')}><RefreshCw size={14} className={phase === 'checking' ? 'spin' : ''} /></button>}
    </div><p role="status">{status}{phase === 'downloading' && percent !== null ? ` · ${percent}%` : ''}</p>
    {phase === 'available' && packageBusy && <small>{t('appUpdate.wait')}</small>}
    {update.active && <div className="app-update-track" role="progressbar" aria-label={status} aria-valuemin={0} aria-valuemax={100} aria-valuenow={phase === 'downloading' && percent !== null ? percent : undefined}><span style={{ width: percent !== null && phase === 'downloading' ? `${percent}%` : undefined }} /></div>}
  </section>
}
