import { useEffect, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { environmentSnapshots, normalizedName, type EnvironmentInventory, type PythonPackage } from '../lib/package-snapshots'
import { useSnapshot } from './use-snapshot'
export interface EnvironmentProject { id: string; path: string; environment: string | null; available: boolean }
const empty: EnvironmentInventory = { packages: [], outdated: [], issue: null }
export const environmentKey = (project: EnvironmentProject) => JSON.stringify([project.id, project.path, project.environment])
export function refreshEnvironment(project: EnvironmentProject, force = false) {
  if (!project.available || !project.environment) return Promise.resolve(false)
  const key = environmentKey(project)
  return environmentSnapshots.ensure(key, async publish => {
    // Installed packages are local/fast; index/network update checks follow separately.
    const installed = await invoke<EnvironmentInventory>('get_environment_packages', { id: project.id, checkUpdates: false })
    const previous = environmentSnapshots.get(key).data
    const names = new Set(installed.packages.map(p => normalizedName(p.name)))
    const snapshot = { ...installed, outdated: installed.outdated.length ? installed.outdated : previous?.outdated.filter(p => names.has(normalizedName(p.name))) || [] }
    publish(snapshot)
    try {
      const outdated = await invoke<PythonPackage[]>('get_environment_outdated', { id: project.id })
      if (!Array.isArray(outdated) || outdated.some(p => typeof p.name !== 'string' || typeof p.version !== 'string')) throw Error('Invalid environment update response')
      return { ...snapshot, outdated: outdated.filter(p => names.has(normalizedName(p.name))) }
    } catch (e) { return { ...snapshot, issue: String(e) } }
  }, 120_000, force)
}
export function useEnvironmentInventory(project: EnvironmentProject | undefined, revision: number, enabled = true) {
  const key = project ? environmentKey(project) : 'none'
  const state = useSnapshot(environmentSnapshots, key)
  const last = useRef({ key, revision })
  useEffect(() => {
    const force = last.current.key === key && last.current.revision !== revision
    last.current = { key, revision }
    if (!project || !enabled) return
    void refreshEnvironment(project, force)
    const run = () => { void refreshEnvironment(project) }
    window.addEventListener('focus', run)
    const interval = setInterval(() => { if (document.visibilityState === 'visible') run() }, 120_000)
    return () => { window.removeEventListener('focus', run); clearInterval(interval) }
  }, [key, project?.available, revision, enabled])
  const exists = !!project?.environment && project.available
  return { inventory: exists ? state.data || empty : empty, data: exists ? state.data : null, loading: exists && !state.data && !state.error, refreshing: state.refreshing, verified: exists && state.verified, error: state.error }
}
