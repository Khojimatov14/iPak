export type Page = 'discover' | 'installed' | 'updates' | 'managers' | 'activity' | 'pinned' | 'python'
export type Category = 'All packages' | 'Essentials' | 'Development' | 'Databases' | 'Utilities'
export interface CatalogPackage { id: string; name: string; description: string; category: Exclude<Category, 'All packages'>; icon: string; color: string; license: string; command: string; tags: string[]; winget?: string; featured?: boolean }
export interface Manager { id: string; name: string; available: boolean; version: string | null; packageCount: number; error: string | null }
export interface InstalledPackage { id: string; name: string; version: string; manager: string }
export interface Dashboard { platform: string; arch: string; managers: Manager[]; packages: InstalledPackage[]; scannedAt: number }
export interface Preferences { theme: 'dark' | 'light'; compact: boolean; reduceMotion: boolean }
export interface Activity { id: string; title: string; detail: string; time: Date; kind: 'scan' | 'settings' | 'operation' }
export type OperationAction = 'install' | 'remove' | 'update' | 'managerupdate'
export interface OperationRequest { manager: string; package: string; action: OperationAction }
export interface Operation { id: number; request: OperationRequest; status: 'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled'; phase: string; message: string }
export interface NativePackage { id: string; package: string; name: string; manager: string; description: string; version: string | null; category: string }
export interface PackageItem extends NativePackage { icon: string; color: string }
export interface ManagerIssue { manager: string; message: string }
export interface SearchReport { packages: NativePackage[]; issues: ManagerIssue[]; truncated: boolean }
export interface PackageUpdate { manager: string; package: string; installedVersion: string; availableVersion: string }
export interface UpdateReport { packages: PackageUpdate[]; issues: ManagerIssue[]; checkedManagers: string[] }
