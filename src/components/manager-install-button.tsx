import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight } from 'lucide-react'
import { openManagerInstall } from '../lib/bridge'
import { t } from '../lib/i18n'

export function ManagerInstallButton({ manager, name, onError, compact = false }: { manager: string; name: string; onError?: (message: string) => void; compact?: boolean }) {
  useTranslation()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  return <><button type="button" className={`manager-install-link ${compact ? 'is-compact' : ''}`} disabled={pending}
    aria-label={t('managers.actions.installNamed', { name })} title={t('managers.actions.installHint', { name })}
    onClick={() => { setPending(true); setError(false); void openManagerInstall(manager).catch(() => { setError(true); onError?.(t('managers.actions.installError')) }).finally(() => setPending(false)) }}>
    {t('common.actions.install')} {!compact && <ArrowUpRight size={14} />}
  </button>{error && !onError && <small role="alert">{t('managers.actions.installError')}</small>}</>
}
