import { applyLanguage, resolveLanguage } from '../lib/i18n'
import { useCallback, useEffect, useState } from 'react'
import { defaultPreferences, getDashboard, getPreferences, isDesktop, savePreferences, setNativeLanguage } from '../lib/bridge'
import { previewDashboard } from '../data/catalog'
import type { Dashboard, Preferences } from '../lib/types'
export function useWorkspace() {
  const [dashboard, setDashboard] = useState<Dashboard>(isDesktop ? { platform: '', arch: '', scannedAt: 0, managers: [], packages: [] } : previewDashboard)
  const [preferences, setPreferences] = useState<Preferences>(defaultPreferences)
  const [loading, setLoading] = useState(isDesktop)
  const [error, setError] = useState<string | null>(null)
  const refresh = useCallback(async () => { setLoading(true); setError(null); try { setDashboard(await getDashboard()); return true } catch (e) { setError(String(e)); return false } finally { setLoading(false) } }, [])
  useEffect(() => { void refresh(); void getPreferences().then(setPreferences).catch(e => setError(String(e))) }, [refresh])
  useEffect(() => {
    const update = () => { applyLanguage(preferences.language || 'system'); void setNativeLanguage(resolveLanguage(preferences.language || 'system')).catch(() => {}) }
    update(); window.addEventListener('languagechange', update); return () => window.removeEventListener('languagechange', update)
  }, [preferences.language])
  useEffect(() => { document.documentElement.dataset.theme = preferences.theme; document.documentElement.dataset.motion = preferences.reduceMotion ? 'reduced' : 'full' }, [preferences])
  async function updatePreferences(patch: Partial<Preferences>) { const next = { ...preferences, ...patch }; await savePreferences(next); setPreferences(next) }
  return { dashboard, preferences, updatePreferences, refresh, loading, error }
}
