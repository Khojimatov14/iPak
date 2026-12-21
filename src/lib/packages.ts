import { packageIcon } from './package-icons'
import { isTranslationKey, t } from './i18n'
import type { InstalledPackage, Manager, NativePackage, OperationAction, PackageItem, PackageUpdate } from './types'
export function managerName(id: string, managers: Manager[] = []) { return id === 'pip' ? t('managers.pip.globalName') : id === 'venv' ? t('managers.venv.name') : managers.find(manager => manager.id === id)?.name || id }
export function supportsAction(manager: Manager | undefined, action: OperationAction): boolean { return manager?.capabilities?.[action === 'managerupdate' ? 'selfUpdate' : action] ?? true }
function same(a: string, b: string) { return a.toLowerCase() === b.toLowerCase() }
function aptBase(id: string) { return id.split(':')[0] }
function sameApt(a: string, b: string) { return same(aptBase(a), aptBase(b)) && (!a.includes(':') || !b.includes(':') || same(a, b)) }
export function findInstalled(item: Pick<NativePackage, 'manager' | 'package'>, packages: InstalledPackage[]) {
  const candidates = packages.filter(p => p.manager === item.manager)
  const exact = candidates.find(p => same(p.name, item.package))
  if (exact) return exact
  if (item.manager !== 'apt') return undefined
  const family = candidates.filter(p => sameApt(p.name, item.package))
  return family.length === 1 ? family[0] : undefined
}
export function findUpdate(item: Pick<NativePackage, 'manager' | 'package'>, updates: PackageUpdate[]) {
  return updates.find(p => p.manager === item.manager && (same(p.package, item.package) || (p.manager === 'apt' && sameApt(p.package, item.package))))
}
export function packageAction(item: Pick<NativePackage, 'manager' | 'package'>, installed: InstalledPackage[], updates: PackageUpdate[]): OperationAction {
  return findUpdate(item, updates) ? 'update' : findInstalled(item, installed) ? 'remove' : 'install'
}
export function decoratePackage(p: NativePackage): PackageItem {
  return { ...p, ...packageIcon(p.manager, p.package) }
}
export function inventoryPackage(p: InstalledPackage): PackageItem {
  return decoratePackage({ id: p.id, package: p.name, name: p.name, manager: p.manager, version: p.version, description: '', descriptionKey: 'packages.inventoryDescription', category: 'Installed' })
}

export function packageDescription(item: Pick<NativePackage, 'description' | 'descriptionKey'>): string {
  return isTranslationKey(item.descriptionKey) ? t(item.descriptionKey) : item.description || t('packages.descriptionFallback')
}
