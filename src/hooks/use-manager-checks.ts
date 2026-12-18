import { useEffect, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isDesktop } from '../lib/bridge'
import { sessionResource } from '../lib/session-resource'
export interface ManagerUpdate { manager: string; currentVersion: string | null; availableVersion: string | null; issue: string | null }
export interface PipPackage { name: string; version: string; latest_version?: string }
export interface GlobalPip { python: string; pythonVersion: string; version: string; packages: PipPackage[]; outdated: PipPackage[]; issue: string | null }
const managers = sessionResource(async () => invoke<ManagerUpdate[]>('get_manager_updates'))
const pip = sessionResource<GlobalPip>(async publish => {
  const snapshot = await invoke<GlobalPip>('get_global_pip', { outdated: false })
  if (!snapshot?.packages || !snapshot.python) throw Error('Global pip could not be detected.')
  publish(snapshot)
  return invoke<GlobalPip>('get_global_pip', { outdated: true })
})
export function useManagerChecks() {
  const state = useSyncExternalStore(managers.subscribe, managers.snapshot)
  useEffect(() => { if (isDesktop) void managers.ensure() }, [])
  return { ...state, updates: state.data || [], refresh: managers.refresh }
}
export function useCachedPip() {
  const state = useSyncExternalStore(pip.subscribe, pip.snapshot)
  useEffect(() => { if (isDesktop) void pip.ensure() }, [])
  return { ...state, refresh: pip.refresh }
}
