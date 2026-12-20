import { applyLanguage, resolveLanguage } from '../lib/i18n'
import { useCallback, useEffect, useState } from 'react'
import { defaultPreferences, getDashboard, getPreferences, isDesktop, savePreferences, setNativeLanguage } from '../lib/bridge'
import { previewDashboard } from '../data/catalog'
import { dashboardSnapshots, mergeDashboard } from '../lib/package-snapshots'
import { useSnapshot } from './use-snapshot'
import type { Dashboard, Preferences } from '../lib/types'
const empty: Dashboard = { platform: '', arch: '', scannedAt: 0, managers: [], packages: [] }
export function useWorkspace() {
  const state = useSnapshot(dashboardSnapshots, 'current')
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences)
  const [preferenceError, setPreferenceError] = useState('')
  const load = useCallback(async () => mergeDashboard(dashboardSnapshots.get('current').data, await getDashboard()), [])
  const refresh = useCallback(() => dashboardSnapshots.ensure('current', load, 120_000, true), [load])
  useEffect(() => {
    const run = () => { void dashboardSnapshots.ensure('current', load, 120_000) }
    run(); void getPreferences().then(setPreferences).catch(e => setPreferenceError(String(e)))
    window.addEventListener('focus', run)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') run() }, 120_000)
    return () => { window.removeEventListener('focus', run); clearInterval(timer) }
  }, [load])
  useEffect(() => {
    const update = () => { applyLanguage(preferences.language || 'system'); void setNativeLanguage(resolveLanguage(preferences.language || 'system')).catch(() => {}) }
    update(); window.addEventListener('languagechange', update); return () => window.removeEventListener('languagechange', update)
  }, [preferences.language])
  useEffect(() => { document.documentElement.dataset.theme = preferences.theme; document.documentElement.dataset.motion = preferences.reduceMotion ? 'reduced' : 'full' }, [preferences])
  async function updatePreferences(patch: Partial<Preferences>) { const next = { ...preferences, ...patch }; await savePreferences(next); setPreferences(next) }
  return { dashboard: state.data || (isDesktop ? empty : previewDashboard), preferences, updatePreferences, refresh, loading: !state.data && !state.error, refreshing: state.refreshing, verified: state.verified, error: state.error || preferenceError }
}
