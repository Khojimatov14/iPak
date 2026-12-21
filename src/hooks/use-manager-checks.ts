import { useEffect, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isDesktop } from '../lib/bridge'
import { sessionResource } from '../lib/session-resource'
import { pipSnapshots, withoutPythonPackages, type GlobalPip } from '../lib/package-snapshots'
import { useSnapshot } from './use-snapshot'
import type { Operation } from '../lib/types'
export type { GlobalPip, PythonPackage as PipPackage } from '../lib/package-snapshots'
export type ManagerCheckIssue = 'network' | 'timedOut' | 'rateLimited' | 'serviceUnavailable' | 'invalidRelease' | 'installedVersion' | 'packageCheck'
export interface ManagerUpdate { manager: string; currentVersion: string | null; availableVersion: string | null; issue: ManagerCheckIssue | null }
const managers = sessionResource(async () => invoke<ManagerUpdate[]>('get_manager_updates'))
const loadPip = async (publish: (value: GlobalPip) => void) => {
  const snapshot = await invoke<GlobalPip>('get_global_pip', { outdated: false })
  if (!snapshot?.packages || !snapshot.python) throw Error('Global pip could not be detected.')
  const previous = pipSnapshots.get('current').data
  const names = new Set(snapshot.packages.map(p => p.name.toLowerCase()))
  publish({ ...snapshot, outdated: snapshot.outdated.length ? snapshot.outdated : previous?.outdated.filter(p => names.has(p.name.toLowerCase())) || [] })
  return invoke<GlobalPip>('get_global_pip', { outdated: true })
}
const refreshPip = () => pipSnapshots.ensure('current', loadPip, 120_000, true)
export function reconcileGlobalPip(operation: Operation) {
  if (operation.request.manager !== 'pip') return
  pipSnapshots.update('current', data => operation.status === 'succeeded' && operation.request.action === 'remove' ? withoutPythonPackages(data, [operation.request.package]) : data)
  void refreshPip()
}
export function useManagerChecks() {
  const state = useSyncExternalStore(managers.subscribe, managers.snapshot)
  useEffect(() => { if (isDesktop) void managers.ensure() }, [])
  return { ...state, updates: state.data || [], refresh: managers.refresh }
}
export function useCachedPip() {
  const state = useSnapshot(pipSnapshots, 'current')
  useEffect(() => {
    if (!isDesktop) return
    const run = () => { void pipSnapshots.ensure('current', loadPip, 120_000) }
    run(); window.addEventListener('focus', run)
    return () => window.removeEventListener('focus', run)
  }, [])
  return { ...state, loading: !state.data && state.refreshing, refresh: refreshPip }
}
