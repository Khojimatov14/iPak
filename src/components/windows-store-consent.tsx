import { useTranslation } from 'react-i18next'
import { Loader2, ShieldCheck } from 'lucide-react'
import { t } from '../lib/i18n'
import { openWindowsStoreTerms } from '../lib/bridge'
import type { WindowsStoreControl } from '../hooks/use-windows-store'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import { Button } from './ui/button'
import { useState } from 'react'
export function WindowsStorePrompt({ store, blocked = false }: { store: WindowsStoreControl; blocked?: boolean }) {
  useTranslation()
  const [linkError, setLinkError] = useState(false)
  if (!store.windows) return null
  return <Dialog open={store.prompt && !blocked} onOpenChange={open => { if (!open && !store.pending && !blocked) store.dismiss() }}><DialogContent className="confirmation-dialog store-consent-dialog" onEscapeKeyDown={e => { if (store.pending || blocked) e.preventDefault() }} onInteractOutside={e => e.preventDefault()}><span className="store-consent-emblem"><ShieldCheck size={25} /></span><DialogTitle className="sheet-title">{t('storeConsent.title')}</DialogTitle><DialogDescription className="sheet-description">{t('storeConsent.description')}</DialogDescription><p className="store-consent-disclosure">{t('storeConsent.disclosure')}</p><button className="translation-guide" onClick={() => { void openWindowsStoreTerms().catch(() => setLinkError(true)) }}>{t('storeConsent.terms')}</button>{linkError && <p role="alert">{t('errors.openBrowser')}</p>}<p className="store-consent-fallback">{t('storeConsent.fallback')}</p>{store.error && <p className="store-consent-error" role="alert">{t('storeConsent.failed')}</p>}<div className="store-consent-actions"><Button variant="secondary" disabled={store.pending || blocked} onClick={() => void store.choose(false)}>{t('storeConsent.decline')}</Button><Button disabled={store.pending || blocked} onClick={() => void store.choose(true)}>{store.pending && <Loader2 size={15} className="spin" />}{t(store.pending ? 'storeConsent.working' : 'storeConsent.accept')}</Button></div></DialogContent></Dialog>
}
export function WindowsStoreSettings({ store, blocked = false, onReview }: { store: WindowsStoreControl; blocked?: boolean; onReview?: () => void }) {
  useTranslation()
  if (!store.windows) return null
  const accepted = store.status?.decision === 'accepted'
  return <div className="store-consent-settings"><strong>{t('storeConsent.settingsTitle')}</strong><p>{t(accepted ? 'storeConsent.enabled' : 'storeConsent.disabled')}</p>{store.error && <p role="alert">{t('storeConsent.failed')}</p>}<Button variant="secondary" disabled={store.pending || blocked} onClick={() => { if (store.status) { onReview?.(); store.review() } else void store.load() }}>{store.pending ? <Loader2 size={15} className="spin" /> : <ShieldCheck size={15} />}{t(accepted ? 'storeConsent.review' : 'storeConsent.settingsAction')}</Button></div>
}
