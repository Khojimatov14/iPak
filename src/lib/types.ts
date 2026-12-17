export type Page = 'discover' | 'installed' | 'updates' | 'managers' | 'activity'
export type Category = 'All packages' | 'Essentials' | 'Development' | 'Databases' | 'Utilities'
export interface CatalogPackage { id: string; name: string; description: string; category: Exclude<Category, 'All packages'>; icon: string; color: string; license: string; command: string; tags: string[]; winget?: string; featured?: boolean }
export interface Manager { id: string; name: string; available: boolean; version: string | null; packageCount: number; error: string | null }
export interface InstalledPackage { id: string; name: string; version: string; manager: string }
export interface Dashboard { platform: string; arch: string; managers: Manager[]; packages: InstalledPackage[]; scannedAt: number }
export interface Preferences { theme: 'dark' | 'light'; compact: boolean; reduceMotion: boolean }
export interface InstallPlan { manager: string; executable: string; args: string[]; requiresElevation: boolean; executableEnabled: boolean }
export interface Activity { id: string; title: string; detail: string; time: Date; kind: 'scan' | 'settings' | 'plan' }
export type OperationAction = 'install' | 'remove' | 'update'
export interface OperationRequest { manager: string; package: string; action: OperationAction }
export interface OperationLog { sequence: number; stream: string; text: string }
export interface Operation { id: number; request: OperationRequest; status: 'running' | 'cancelling' | 'succeeded' | 'failed' | 'cancelled'; logs: OperationLog[]; droppedLogs: number; exitCode: number | null; message: string }
// Ephemeral IPC input only. Never attach credentials to OperationRequest/history.
export interface AuthorizationInput { password?: string; useSaved: boolean; remember: boolean; consentToStore: boolean }
