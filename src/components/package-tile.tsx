import { useTranslation } from 'react-i18next'
import { t } from '../lib/i18n'
import { ArrowDownToLine, ArrowUpRight, Loader2, Star, Trash2 } from 'lucide-react'
import { PackageMark } from './package-mark'
import { Button } from './ui/button'
import { managerName, packageDescription, supportsAction } from '../lib/packages'
import type { Manager, OperationAction, PackageItem } from '../lib/types'
export function PackageTile({ item, action, provider, currentVersion, nextVersion, pinned, busy, disabled, onPin, onAction }: { item: PackageItem; action: OperationAction; provider?: Manager; currentVersion?: string; nextVersion?: string; pinned: boolean; busy: boolean; disabled: boolean; onPin: () => void; onAction: (action: OperationAction) => void }) {
  useTranslation()
  const Icon = action === 'install' ? ArrowDownToLine : action === 'remove' ? Trash2 : ArrowUpRight
  const label = action === 'install' ? t("common.actions.install") : action === 'remove' ? t("common.actions.remove") : t("common.actions.update")
  return <article className={`package-card package-tile ${action === 'update' ? 'has-update' : ''}`}>
    <PackageMark pkg={item} small />
    <div className="tile-copy"><div className="tile-title"><h3 title={item.name}>{item.name}</h3>{action === 'update' && <span className="update-dot" title={t("packages.updateAvailableLabel")} />}</div><p title={packageDescription(item)}>{packageDescription(item)}</p><div className="tile-meta"><span>{managerName(item.manager, provider ? [provider] : [])}</span><span className="meta-separator">·</span><span>{currentVersion ? nextVersion ? `${currentVersion} → ${nextVersion}` : t("packages.installedVersion", { version: currentVersion }) : item.version || t("packages.status.available")}</span></div></div>
    <div className="tile-actions"><button className={`pin-button ${pinned ? 'pinned' : ''}`} aria-label={t(pinned ? "packages.pins.unpinLabel" : "packages.pins.pinLabel", { name: item.name })} aria-pressed={pinned} title={pinned ? t("packages.pins.pinnedTooltip") : t("packages.pins.pinTooltip")} onClick={onPin}><Star size={15} /></button>{action === 'update' && <button className="tile-remove icon-button" aria-label={t("packages.actions.removeLabel", { name: item.name })} title={t("common.actions.remove")} disabled={disabled || !supportsAction(provider, 'remove')} onClick={() => onAction('remove')}><Trash2 size={15} /></button>}<Button variant={action === 'remove' ? 'secondary' : 'default'} size="sm" disabled={disabled || !supportsAction(provider, action)} aria-label={t(action === 'install' ? "packages.actions.installLabel" : action === 'remove' ? "packages.actions.removeLabel" : "packages.actions.updateLabel", { name: item.name })} onClick={() => onAction(action)}>{busy ? <Loader2 size={14} className="spin" /> : <Icon size={14} />}{busy ? t("common.status.working") : label}</Button></div>
  </article>
}
