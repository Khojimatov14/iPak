import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { workspaceStorage } from '../lib/workspace-storage'
import { t } from '../lib/i18n'
import { Button } from './ui/button'
export function StorageGate({ children }: { children: ReactNode }) {
  useTranslation()
  const status = useSyncExternalStore(workspaceStorage.subscribe, workspaceStorage.snapshot)
  useEffect(() => { void workspaceStorage.initialize().catch(() => {}) }, [])
  if (status.ready) return children
  return <main className="storage-startup" role={status.error ? 'alert' : 'status'}><strong>iPak</strong><p>{t(status.error ? 'storage.openFailed' : 'storage.opening')}</p>{status.error && <Button disabled={status.initializing} onClick={() => void workspaceStorage.initialize().catch(() => {})}>{t('common.actions.retry')}</Button>}</main>
}
export function StorageNotice() {
  useTranslation()
  const status = useSyncExternalStore(workspaceStorage.subscribe, workspaceStorage.snapshot)
  if (!status.ready || !status.error) return null
  return <div className="catalog-notice" role="alert"><span>{t('storage.saveFailed')}</span><button disabled={status.saving} onClick={() => void workspaceStorage.flush()}>{t('common.actions.retry')}</button></div>
}
