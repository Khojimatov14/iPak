import { Activity, Archive, ArrowDownToLine, Blocks, Braces, Code2, Database, FileCode2, FileText, FolderTree, HardDrive, Image, Package, RefreshCw, Search, ShieldCheck, Terminal, Wrench } from 'lucide-react'
import type { CSSProperties } from 'react'
import type { PackageItem } from '../lib/types'
import { brandIcons } from '../lib/brand-icons'
import { packageIcon } from '../lib/package-icons'

const symbols = { package: Package, database: Database, terminal: Terminal, search: Search, code: Code2, tools: Wrench, json: Braces, tree: FolderTree, download: ArrowDownToLine, activity: Activity, file: FileCode2, build: Blocks, archive: Archive, sync: RefreshCw, image: Image, document: FileText, shield: ShieldCheck, disk: HardDrive }
export function PackageMark({ pkg, small = false }: { pkg: Pick<PackageItem, 'manager' | 'package'>; small?: boolean }) {
  // Resolve from identity so cached/pinned items also receive current icons.
  const { icon, color } = packageIcon(pkg.manager, pkg.package)
  const brand = brandIcons[icon as keyof typeof brandIcons]
  const Icon = symbols[icon as keyof typeof symbols] ?? Package
  return <span aria-hidden="true" className={`package-mark ${small ? 'mark-small' : ''}`} style={{ '--package-color': color } as CSSProperties}>
    {brand ? <svg className="package-brand" viewBox="0 0 24 24" fill="currentColor" focusable="false">{brand.paths.map((path, index) => <path key={index} d={path} />)}</svg> : <Icon size={small ? 21 : 25} strokeWidth={1.7} />}
  </span>
}
