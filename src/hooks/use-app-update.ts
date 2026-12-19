import { useCallback, useEffect, useRef, useState } from 'react'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'
import { invoke } from '@tauri-apps/api/core'
import { isDesktop, revokeAdminSession } from '../lib/bridge'

export type AppUpdatePhase = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'installing' | 'restart' | 'error' | 'managed'
export function useAppUpdate(packageBusy: boolean) {
  const [phase, setPhase] = useState<AppUpdatePhase>('idle')
  const [version, setVersion] = useState('')
  const [percent, setPercent] = useState<number | null>(null)
  const update = useRef<Update | null>(null)
  const lock = useRef(false)
  const busy = useRef(packageBusy); busy.current = packageBusy
  const alive = useRef(true)
  const updatePhase = (value: AppUpdatePhase) => { if (alive.current) setPhase(value) }

  const refresh = useCallback(async () => {
    if (!isDesktop || lock.current) return
    lock.current = true; updatePhase('checking')
    try {
      if (!await invoke<boolean>('app_update_supported')) { updatePhase('managed'); return }
      await update.current?.close(); update.current = null
      const result = await check({ timeout: 15000 })
      if (!alive.current) { await result?.close(); return }
      update.current = result; setVersion(result?.version || ''); setPercent(null)
      updatePhase(result ? 'available' : 'current')
    } catch { updatePhase('error') } finally { lock.current = false }
  }, [])

  const install = async () => {
    if (!isDesktop || lock.current || busy.current || !update.current) return
    lock.current = true; updatePhase('downloading'); setPercent(null)
    let downloaded = 0; let total: number | undefined
    try {
      // End privileged sessions before replacing/restarting the app.
      await revokeAdminSession()
      await update.current.download(event => {
        if (!alive.current) return
        if (event.event === 'Started') total = event.data.contentLength
        if (event.event === 'Progress') {
          downloaded += event.data.chunkLength
          setPercent(total ? Math.min(100, Math.floor(downloaded / total * 100)) : null)
        }
      }, { timeout: 120000 })
      updatePhase('installing')
      await update.current.install()
      updatePhase('restart')
      // Windows NSIS restarts the app itself; macOS/AppImage need relaunch.
      try { await relaunch() } catch { updatePhase('restart') }
    } catch { updatePhase('error') } finally { lock.current = false }
  }
  const restart = async () => { try { await relaunch() } catch { updatePhase('restart') } }
  useEffect(() => {
    alive.current = true
    const timer = setTimeout(() => void refresh(), 2000)
    return () => { alive.current = false; clearTimeout(timer); if (!lock.current) void update.current?.close().catch(() => {}) }
  }, [refresh])
  return { phase, version, percent, refresh, install, restart, active: ['downloading', 'installing', 'restart'].includes(phase) }
}
