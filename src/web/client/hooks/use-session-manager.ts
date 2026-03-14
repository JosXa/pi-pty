import { useCallback } from 'react'
import type { PTYSessionInfo } from '../../shared/types.ts'

interface UseSessionManagerOptions {
  activeSession: PTYSessionInfo | null
  setActiveSession: (session: PTYSessionInfo | null) => void
  subscribeWithRetry: (sessionId: string) => void
  sendInput?: (sessionId: string, data: string) => void
  wsConnected?: boolean
  onRawOutputUpdate?: (rawOutput: string) => void
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return res.json() as Promise<T>
}

export function useSessionManager({
  activeSession,
  setActiveSession,
  subscribeWithRetry,
  sendInput,
  wsConnected,
  onRawOutputUpdate,
}: UseSessionManagerOptions) {
  const handleSessionClick = useCallback(
    async (session: PTYSessionInfo) => {
      if (!session?.id) return
      setActiveSession(session)
      onRawOutputUpdate?.('')
      subscribeWithRetry(session.id)

      try {
        const rawData = await fetchJson<{ raw: string }>(`/api/sessions/${session.id}/buffer/raw`).catch(() => ({ raw: '' }))
        onRawOutputUpdate?.(rawData.raw || '')
      } catch {
        onRawOutputUpdate?.('')
      }
    },
    [setActiveSession, subscribeWithRetry, onRawOutputUpdate]
  )

  const handleSendInput = useCallback(
    async (data: string) => {
      if (!data || !activeSession) return
      if (wsConnected && sendInput) {
        try {
          sendInput(activeSession.id, data)
          return
        } catch { /* fall through to HTTP */ }
      }
      try {
        await fetchJson(`/api/sessions/${activeSession.id}/input`, {
          method: 'POST',
          body: JSON.stringify({ data }),
        })
      } catch { /* ignore */ }
    },
    [activeSession, wsConnected, sendInput]
  )

  const handleKillSession = useCallback(async () => {
    if (!activeSession) return
    if (!confirm(`Are you sure you want to kill session "${activeSession.description ?? activeSession.title}"?`)) return
    try {
      await fetchJson(`/api/sessions/${activeSession.id}`, { method: 'DELETE' })
    } catch { /* ignore */ }
  }, [activeSession])

  return { handleSessionClick, handleSendInput, handleKillSession }
}
