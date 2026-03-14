import { useState, useEffect, useRef } from 'react'
import type { PTYSessionInfo } from '../../shared/types.ts'
import type {
  WSMessageServer,
  WSMessageServerRawData,
  WSMessageServerSessionList,
  WSMessageServerSessionUpdate,
} from '../../shared/types.ts'
import { RETRY_DELAY, SKIP_AUTOSELECT_KEY } from '../../shared/constants.ts'

interface UseWebSocketOptions {
  activeSession: PTYSessionInfo | null
  onRawData?: (rawData: string) => void
  onSessionList: (sessions: PTYSessionInfo[], autoSelected: PTYSessionInfo | null) => void
  onSessionUpdate?: (updatedSession: PTYSessionInfo) => void
}

export function useWebSocket({
  activeSession,
  onRawData,
  onSessionList,
  onSessionUpdate,
}: UseWebSocketOptions) {
  const [connected, setConnected] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)
  const activeSessionRef = useRef<PTYSessionInfo | null>(null)

  useEffect(() => {
    activeSessionRef.current = activeSession
  }, [activeSession])

  useEffect(() => {
    const ws = new WebSocket(`ws://${location.host}/ws`)

    ws.onopen = () => {
      setConnected(true)
      ws.send(JSON.stringify({ type: 'session_list' }))
      if (activeSessionRef.current) {
        ws.send(JSON.stringify({ type: 'subscribe', sessionId: activeSessionRef.current.id }))
      }
    }

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data) as WSMessageServer
        if (data.type === 'session_list') {
          const msg = data as WSMessageServerSessionList
          const sessions = msg.sessions || []
          const shouldSkipAutoselect = localStorage.getItem(SKIP_AUTOSELECT_KEY) === 'true'
          let autoSelected: PTYSessionInfo | null = null
          if (sessions.length > 0 && !activeSession && !shouldSkipAutoselect) {
            const running = sessions.find((s) => s.status === 'running') || null
            autoSelected = running || sessions[0] || null
            if (autoSelected) {
              activeSessionRef.current = autoSelected
              if (wsRef.current?.readyState === WebSocket.OPEN) {
                wsRef.current.send(
                  JSON.stringify({ type: 'subscribe', sessionId: autoSelected.id })
                )
              } else {
                setTimeout(() => {
                  if (wsRef.current?.readyState === WebSocket.OPEN && autoSelected) {
                    wsRef.current.send(
                      JSON.stringify({ type: 'subscribe', sessionId: autoSelected.id })
                    )
                  }
                }, RETRY_DELAY)
              }
            }
          }
          onSessionList(sessions, autoSelected)
        } else if (data.type === 'session_update') {
          const msg = data as WSMessageServerSessionUpdate
          onSessionUpdate?.(msg.session)
        } else if (data.type === 'raw_data') {
          const msg = data as WSMessageServerRawData
          if (msg.session.id === activeSessionRef.current?.id) {
            onRawData?.(msg.rawData)
          }
        }
      } catch { /* ignore parse errors */ }
    }

    ws.onclose = () => setConnected(false)
    ws.onerror = () => {}
    wsRef.current = ws

    return () => { ws.close() }
  }, [activeSession, onRawData, onSessionList, onSessionUpdate])

  const subscribe = (sessionId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'subscribe', sessionId }))
    }
  }

  const subscribeWithRetry = (sessionId: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      subscribe(sessionId)
    } else {
      setTimeout(() => subscribe(sessionId), RETRY_DELAY)
    }
  }

  const sendInput = (sessionId: string, data: string) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'input', sessionId, data }))
    }
  }

  return { connected, subscribe, subscribeWithRetry, sendInput }
}
