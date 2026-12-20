import { snapshotCache } from './snapshot-cache'
import type { Dashboard, Operation, SearchReport, UpdateReport } from './types'
export interface PythonPackage { name: string; version: string; latest_version?: string }
export interface EnvironmentInventory { packages: PythonPackage[]; outdated: PythonPackage[]; issue: string | null }
export interface GlobalPip extends EnvironmentInventory { python: string; pythonVersion: string; version: string }
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object'
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(v => typeof v === 'string')
const packages = (value: unknown): value is PythonPackage[] => Array.isArray(value) && value.every(p => record(p) && typeof p.name === 'string' && typeof p.version === 'string')
export const validInventory = (v: unknown): v is EnvironmentInventory => record(v) && packages(v.packages) && packages(v.outdated) && (v.issue === null || typeof v.issue === 'string')
export const catalogSnapshots = snapshotCache<SearchReport>('catalog', (v): v is SearchReport => record(v) && Array.isArray(v.packages) && v.packages.every(p => record(p) && ['id', 'package', 'name', 'manager', 'description', 'category'].every(k => typeof p[k] === 'string')) && Array.isArray(v.issues) && v.issues.every(i => record(i) && typeof i.manager === 'string' && typeof i.message === 'string') && typeof v.truncated === 'boolean')
export const dashboardSnapshots = snapshotCache<Dashboard>('inventory', (v): v is Dashboard => record(v) && typeof v.platform === 'string' && typeof v.arch === 'string' && typeof v.scannedAt === 'number' && Array.isArray(v.managers) && v.managers.every(m => record(m) && typeof m.id === 'string' && typeof m.name === 'string' && typeof m.available === 'boolean' && typeof m.packageCount === 'number') && Array.isArray(v.packages) && v.packages.every(p => record(p) && ['id', 'name', 'version', 'manager'].every(k => typeof p[k] === 'string')), 1)
export const updateSnapshots = snapshotCache<UpdateReport>('updates', (v): v is UpdateReport => record(v) && Array.isArray(v.packages) && v.packages.every(p => record(p) && ['manager', 'package', 'installedVersion', 'availableVersion'].every(k => typeof p[k] === 'string')) && Array.isArray(v.issues) && v.issues.every(i => record(i) && typeof i.manager === 'string' && typeof i.message === 'string') && strings(v.checkedManagers), 1)
export const environmentSnapshots = snapshotCache<EnvironmentInventory>('environments', validInventory, 12)
export const pipSnapshots = snapshotCache<GlobalPip>('global-pip', (v): v is GlobalPip => validInventory(v) && record(v) && ['python', 'pythonVersion', 'version'].every(k => typeof v[k] === 'string'), 1)
export const normalizedName = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-')
export function withoutPythonPackages<T extends EnvironmentInventory>(data: T, names: string[]): T {
  const removed = new Set(names.map(normalizedName))
  return { ...data, packages: data.packages.filter(p => !removed.has(normalizedName(p.name))), outdated: data.outdated.filter(p => !removed.has(normalizedName(p.name))) }
}
export function reconcileInstalled(op: Operation) {
  if (op.status !== 'succeeded' || op.request.manager === 'venv') return
  const { manager, package: name, action } = op.request
  const identity = manager === 'pip' ? normalizedName : (value: string) => value.toLowerCase()
  if (action === 'remove') dashboardSnapshots.update('current', data => ({ ...data, packages: data.packages.filter(p => p.manager !== manager || identity(p.name) !== identity(name)) }))
  updateSnapshots.update('current', data => ({ ...data, packages: data.packages.filter(p => p.manager !== manager || identity(p.package) !== identity(name)) }))
}
export function mergeDashboard(previous: Dashboard | null, next: Dashboard): Dashboard {
  const failed = new Set(next.managers.filter(m => !!m.error).map(m => m.id))
  const packages = [...next.packages.filter(p => !failed.has(p.manager)), ...(previous?.packages.filter(p => failed.has(p.manager)) || [])]
  return { ...next, packages, managers: next.managers.map(m => ({ ...m, packageCount: m.id === 'pip' ? failed.has(m.id) ? previous?.managers.find(old => old.id === m.id)?.packageCount || m.packageCount : m.packageCount : packages.filter(p => p.manager === m.id).length })) }
}
