import { useState, useEffect, useCallback } from 'react'
import type { PTYSessionInfo } from '../../shared/types.ts'
import { useWebSocket } from '../hooks/use-web-socket.ts'
import { useSessionManager } from '../hooks/use-session-manager.ts'
import { Sidebar } from './sidebar.tsx'
import { RawTerminal } from './terminal-renderer.tsx'

export function App() {
  const [sessions, setSessions] = useState<PTYSessionInfo[]>([])
  const [activeSession, setActiveSession] = useState<PTYSessionInfo | null>(null)
  const [rawOutput, setRawOutput] = useState<string>('')
  const [connected, setConnected] = useState(false)
  const [wsMessageCount, setWsMessageCount] = useState(0)
  const [sessionUpdateCount, setSessionUpdateCount] = useState(0)

  const {
    connected: wsConnected,
    subscribeWithRetry,
    sendInput,
  } = useWebSocket({
    activeSession,
    onRawData: useCallback((rawData: string) => {
      setRawOutput((prev) => prev + rawData)
      setWsMessageCount((prev) => prev + 1)
    }, []),
    onSessionList: useCallback(
      (newSessions: PTYSessionInfo[], autoSelected: PTYSessionInfo | null) => {
        setSessions(newSessions)
        if (!autoSelected) return
        setActiveSession(autoSelected)
        fetch(`/api/sessions/${autoSelected.id}/buffer/raw`)
          .then((r) => r.json())
          .then((data: any) => setRawOutput(data.raw || ''))
          .catch(() => {})
      },
      []
    ),
    onSessionUpdate: useCallback((updatedSession: PTYSessionInfo) => {
      setSessionUpdateCount((prev) => prev + 1)
      setSessions((prev) => {
        const idx = prev.findIndex((s) => s.id === updatedSession.id)
        if (idx >= 0) {
          const next = [...prev]
          next[idx] = updatedSession
          return next
        }
        return [...prev, updatedSession]
      })
    }, []),
  })

  useEffect(() => { setConnected(wsConnected) }, [wsConnected])

  // Periodic session list sync
  useEffect(() => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/sessions')
        if (res.ok) setSessions(await res.json())
      } catch { /* ignore */ }
    }, 10000)
    return () => clearInterval(interval)
  }, [])

  const { handleSessionClick, handleSendInput, handleKillSession } = useSessionManager({
    activeSession,
    setActiveSession,
    subscribeWithRetry,
    sendInput,
    wsConnected,
    onRawOutputUpdate: useCallback((rawOutput: string) => {
      setRawOutput(rawOutput)
    }, []),
  })

  return (
    <div className="container" data-active-session={activeSession?.id}>
      <Sidebar
        sessions={sessions}
        activeSession={activeSession}
        onSessionClick={handleSessionClick}
        connected={connected}
      />
      <div className="main">
        {activeSession ? (
          <>
            <div className="output-header">
              <div className="output-title">{activeSession.description ?? activeSession.title}</div>
              <button type="button" className="kill-btn" onClick={handleKillSession}>
                Kill Session
              </button>
            </div>
            <div className="output-container">
              <RawTerminal
                key={activeSession?.id}
                rawOutput={rawOutput}
                onSendInput={handleSendInput}
                onInterrupt={handleKillSession}
                disabled={!activeSession || activeSession.status !== 'running'}
              />
            </div>
            <div className="debug-info" data-testid="debug-info">
              Debug: {rawOutput.length} chars, active: {activeSession?.id || 'none'}, WS raw_data:{' '}
              {wsMessageCount}, session_updates: {sessionUpdateCount}
            </div>
          </>
        ) : (
          <div className="empty-state">Select a session from the sidebar to view its output</div>
        )}
      </div>
    </div>
  )
}
