import { ArrowDownToLine, ArrowUpRight, Loader2, Star, Trash2 } from 'lucide-react'
import { PackageMark } from './package-mark'
import { Button } from './ui/button'
import { managerName } from '../lib/packages'
import type { OperationAction, PackageItem } from '../lib/types'
export function PackageTile({ item, action, currentVersion, nextVersion, pinned, busy, disabled, onPin, onAction }: { item: PackageItem; action: OperationAction; currentVersion?: string; nextVersion?: string; pinned: boolean; busy: boolean; disabled: boolean; onPin: () => void; onAction: (action: OperationAction) => void }) {
  const Icon = action === 'install' ? ArrowDownToLine : action === 'remove' ? Trash2 : ArrowUpRight
  const label = action === 'install' ? 'Install' : action === 'remove' ? 'Remove' : 'Update'
  return <article className={`package-card package-tile ${action === 'update' ? 'has-update' : ''}`}>
    <PackageMark pkg={item} small />
    <div className="tile-copy"><div className="tile-title"><h3 title={item.name}>{item.name}</h3>{action === 'update' && <span className="update-dot" title="Update available" />}</div><p title={item.description}>{item.description || 'Ready for your workspace'}</p><div className="tile-meta"><span>{managerName(item.manager)}</span><span className="meta-separator">·</span><span>{currentVersion ? nextVersion ? `${currentVersion} → ${nextVersion}` : `Installed ${currentVersion}` : item.version || 'Available'}</span></div></div>
    <div className="tile-actions"><button className={`pin-button ${pinned ? 'pinned' : ''}`} aria-label={`${pinned ? 'Unpin' : 'Pin'} ${item.name}`} aria-pressed={pinned} title={pinned ? 'Pinned · Click to unpin' : 'Pin to your favorites'} onClick={onPin}><Star size={15} /></button>{action === 'update' && <button className="tile-remove icon-button" aria-label={`Remove ${item.name}`} title="Remove" disabled={disabled} onClick={() => onAction('remove')}><Trash2 size={15} /></button>}<Button variant={action === 'remove' ? 'secondary' : 'default'} size="sm" disabled={disabled} aria-label={`${label} ${item.name}`} onClick={() => onAction(action)}>{busy ? <Loader2 size={14} className="spin" /> : <Icon size={14} />}{busy ? 'Working…' : label}</Button></div>
  </article>
}
