import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelOperation, getAdminSession, revokeAdminSession, getOperation, isDesktop, startOperation } from '../lib/bridge'
import type { Operation, OperationRequest } from '../lib/types'
export const isActive = (op: Operation | null) => op?.status === 'running' || op?.status === 'cancelling'
export function useOperations(onComplete: (operation: Operation) => void) {
  const [operation, setOperation] = useState<Operation | null>(null)
  const [adminSessionActive, setAdminSessionActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const completed = useRef<number | null>(null)
  const callback = useRef(onComplete); callback.current = onComplete
  const poll = useCallback(async () => { try { const [op, admin] = await Promise.all([getOperation(), getAdminSession()]); setAdminSessionActive(admin); setOperation(op); setError(null); if (op && !isActive(op) && completed.current !== op.id) { completed.current = op.id; callback.current(op) } } catch (e) { setError(String(e)) } }, [])
  useEffect(() => { if (!isDesktop) return; let stopped = false; let timer: ReturnType<typeof setTimeout>; const tick = async () => { await poll(); if (!stopped) timer = setTimeout(tick, 500) }; void tick(); return () => { stopped = true; clearTimeout(timer) } }, [poll])
  async function start(request: OperationRequest) { await startOperation(request); await poll() }
  async function cancel() { if (operation) { await cancelOperation(operation.id); await poll() } }
  async function revoke() { await revokeAdminSession(); await poll() }
  return { operation, error, poll, start, cancel, revoke, adminSessionActive, active: isActive(operation) }
}
