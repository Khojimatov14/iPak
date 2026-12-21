import { workspaceStorage } from '../lib/workspace-storage'
import { useCallback, useEffect, useRef, useState } from 'react'
import { check, type Update } from '@tauri-apps/plugin-updater'
import { relaunch } from '@tauri-apps/plugin-process'
import { invoke } from '@tauri-apps/api/core'
import { isDesktop, revokeAdminSession } from '../lib/bridge'

export type AppUpdatePhase = 'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'restart' | 'error' | 'managed'
export interface UpdateAttempt { currentVersion: string; fromVersion: string; targetVersion: string; startedAt: number }
export function useAppUpdate(packageBusy: boolean) {
  const [phase, setPhase] = useState<AppUpdatePhase>('idle')
  const [version, setVersion] = useState('')
  const [percent, setPercent] = useState<number | null>(null)
  const [installError, setInstallError] = useState(false)
  const [previousFailure, setPreviousFailure] = useState<UpdateAttempt | null>(null)
  const update = useRef<Update | null>(null)
  const phaseRef = useRef<AppUpdatePhase>('idle')
  const lock = useRef(false)
  const busy = useRef(packageBusy); busy.current = packageBusy
  const alive = useRef(true)
  const updatePhase = (value: AppUpdatePhase) => { phaseRef.current = value; if (alive.current) setPhase(value) }

  const refresh = useCallback(async () => {
    if (!isDesktop || lock.current) return null
    // Keep a downloaded, verified payload until the user chooses to install it.
    if (['ready', 'restart', 'installing'].includes(phaseRef.current)) return 'available' as const
    lock.current = true; setInstallError(false); updatePhase('checking')
    try {
      if (!await invoke<boolean>('app_update_supported')) { updatePhase('managed'); return 'managed' as const }
      await update.current?.close(); update.current = null
      const result = await check({ timeout: 15000 })
      if (!alive.current) { await result?.close(); return null }
      update.current = result; setVersion(result?.version || ''); setPercent(null)
      updatePhase(result ? 'available' : 'current')
      return result ? 'available' as const : 'current' as const
    } catch { updatePhase('error'); return 'error' as const } finally { lock.current = false }
  }, [])

  // Download only. In particular, do not invoke Update.install on Windows yet:
  // that method launches NSIS and exits the app without returning to this code.
  const install = async () => {
    if (!isDesktop || lock.current || busy.current || !update.current || phaseRef.current !== 'available') return
    lock.current = true; updatePhase('downloading'); setPercent(null); setInstallError(false)
    let downloaded = 0; let total: number | undefined
    try {
      await update.current.download(event => {
        if (!alive.current) return
        if (event.event === 'Started') total = event.data.contentLength
        if (event.event === 'Progress') {
          downloaded += event.data.chunkLength
          setPercent(total ? Math.min(100, Math.floor(downloaded / total * 100)) : null)
        }
      }, { timeout: 120000 })
      setPercent(100); updatePhase('ready')
    } catch { setInstallError(true); updatePhase('available') } finally { lock.current = false }
  }
  const apply = async () => {
    if (!isDesktop || lock.current || busy.current || !update.current || phaseRef.current !== 'ready') return
    lock.current = true; updatePhase('installing'); setInstallError(false)
    let prepared = false
    try {
      const platform = await invoke<string>('app_update_platform')
      if (!['windows', 'macos', 'linux'].includes(platform)) throw Error('Unknown update platform')
      await revokeAdminSession()
      if (!await workspaceStorage.flush() || busy.current) throw Error('Workspace save pending or package work active')
      await invoke('prepare_app_update', { version: update.current.version }); prepared = true
      await update.current.install({ restartAfterInstall: true })
      // NSIS owns relaunch on Windows. A JS relaunch could reopen the old EXE
      // before replacement. Successful Windows installs exit inside the plugin.
      if (platform === 'windows') return
      updatePhase('restart')
      try { await relaunch() } catch { updatePhase('restart') }
    } catch {
      if (prepared) await invoke('clear_app_update_attempt').catch(() => {})
      setInstallError(true); updatePhase('ready')
    } finally { lock.current = false }
  }
  const restart = async () => {
    if (lock.current || busy.current || phaseRef.current !== 'restart') return
    lock.current = true
    try { if (!await workspaceStorage.flush()) throw Error('Workspace save pending'); await relaunch() }
    catch { setInstallError(true); updatePhase('restart') }
    finally { lock.current = false }
  }
  const dismissFailure = async () => {
    try { await invoke('clear_app_update_attempt'); setPreviousFailure(null) } catch { /* Keep the notice until the receipt can be cleared. */ }
  }
  useEffect(() => {
    alive.current = true
    if (isDesktop) void invoke<UpdateAttempt | null>('get_app_update_attempt').then(value => { if (alive.current) setPreviousFailure(value) }).catch(() => {})
    const timer = setTimeout(() => void refresh(), 2000)
    return () => { alive.current = false; clearTimeout(timer); if (!lock.current) void update.current?.close().catch(() => {}) }
  }, [refresh])
  return { phase, version, percent, installError, previousFailure, dismissFailure, refresh, install, apply, restart, active: ['downloading', 'installing', 'restart'].includes(phase) }
}
