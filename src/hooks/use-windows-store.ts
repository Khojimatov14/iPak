import { useCallback, useEffect, useRef, useState } from 'react'
import { getWindowsStoreStatus, setWindowsStoreConsent, isDesktop, type WindowsStoreStatus } from '../lib/bridge'
export function useWindowsStore(platform: string, onChanged: () => void) {
  const [status, setStatus] = useState<WindowsStoreStatus | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState(false)
  const [prompt, setPrompt] = useState(false)
  const alive = useRef(false), lock = useRef(false), changed = useRef(onChanged)
  changed.current = onChanged
  const load = useCallback(async () => {
    if (lock.current) return
    lock.current = true; setPending(true); setError(false)
    try {
      const next = await getWindowsStoreStatus()
      if (alive.current) { setStatus(next); setPrompt(next.supported && next.decision === 'unknown') }
    } catch { if (alive.current) setError(true) }
    finally { lock.current = false; if (alive.current) setPending(false) }
  }, [])
  useEffect(() => {
    alive.current = true
    if (isDesktop && platform === 'windows') void load()
    return () => { alive.current = false }
  }, [platform, load])
  const choose = async (accept: boolean) => {
    if (lock.current) return
    lock.current = true; setPending(true); setError(false)
    try {
      const next = await setWindowsStoreConsent(accept)
      if (alive.current) { setStatus(next); setPrompt(false); changed.current() }
    } catch { if (alive.current) setError(true) }
    finally { lock.current = false; if (alive.current) setPending(false) }
  }
  return { status, pending, error, prompt, choose, load, dismiss: () => { if (status?.decision === 'unknown') void choose(false); else setPrompt(false) }, review: () => setPrompt(true), windows: isDesktop && platform === 'windows' }
}
export type WindowsStoreControl = ReturnType<typeof useWindowsStore>
