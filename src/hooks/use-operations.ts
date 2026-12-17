import { useCallback, useEffect, useRef, useState } from 'react'
import { cancelOperation, getOperation, isDesktop, startOperation } from '../lib/bridge'
import type { Operation, OperationRequest, AuthorizationInput } from '../lib/types'
export const isActive = (op: Operation | null) => op?.status === 'running' || op?.status === 'cancelling'
export function useOperations(onComplete: (operation: Operation) => void) {
  const [operation, setOperation] = useState<Operation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const completed = useRef<number | null>(null)
  const callback = useRef(onComplete); callback.current = onComplete
  const poll = useCallback(async () => { try { const op = await getOperation(); setOperation(op); setError(null); if (op && !isActive(op) && completed.current !== op.id) { completed.current = op.id; callback.current(op) } } catch (e) { setError(String(e)) } }, [])
  useEffect(() => { if (!isDesktop) return; let stopped = false; let timer: ReturnType<typeof setTimeout>; const tick = async () => { await poll(); if (!stopped) timer = setTimeout(tick, 500) }; void tick(); return () => { stopped = true; clearTimeout(timer) } }, [poll])
  async function start(request: OperationRequest, authorization?: AuthorizationInput) { await startOperation(request, authorization); await poll() }
  async function cancel() { if (operation) { await cancelOperation(operation.id); await poll() } }
  return { operation, error, start, cancel, active: isActive(operation) }
}
