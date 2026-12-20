import { workspaceStorage } from './workspace-storage'
import type { Activity } from './types'
import { isTranslationKey } from './i18n'
const key = 'activity'
export const activityLimit = 240
export function loadActivities(): Activity[] {
  try {
    const rows: unknown = JSON.parse(workspaceStorage.read(key) || '[]')
    if (!Array.isArray(rows)) return []
    return rows.slice(0, activityLimit).filter(a => a && typeof a.id === 'string' && ['scan', 'settings', 'operation'].includes(a.kind) && Number.isFinite(new Date(a.time).getTime()) && (!a.titleKey || isTranslationKey(a.titleKey)) && (!a.detailKey || isTranslationKey(a.detailKey)) && (!a.detail || typeof a.detail === 'string') && (!a.operation || ['action', 'status', 'name'].every(k => typeof a.operation[k] === 'string'))).map(a => ({ ...a, time: new Date(a.time) }))
  } catch { return [] }
}
export function saveActivities(activities: Activity[]) {
  try { workspaceStorage.write(key, JSON.stringify(activities.slice(0, activityLimit))) } catch { /* History remains available in memory if storage is full. */ }
}
