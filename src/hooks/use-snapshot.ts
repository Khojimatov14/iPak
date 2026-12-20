import { useCallback, useSyncExternalStore } from 'react'
import type { Snapshot } from '../lib/snapshot-cache'
interface Cache<T> { get: (key: string) => Snapshot<T>; subscribe: (key: string, fn: () => void) => () => void }
export function useSnapshot<T>(cache: Cache<T>, key: string) {
  const subscribe = useCallback((fn: () => void) => cache.subscribe(key, fn), [cache, key])
  const get = useCallback(() => cache.get(key), [cache, key])
  return useSyncExternalStore(subscribe, get)
}
