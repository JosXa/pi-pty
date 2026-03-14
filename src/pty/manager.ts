import { NotificationManager, type SendMessageFn } from './notification-manager.ts'
import { OutputManager } from './output-manager.ts'
import { SessionLifecycleManager } from './session-lifecycle.ts'
import type { PTYSessionInfo, ReadResult, SearchResult, SpawnOptions } from './types.ts'
import { withSession } from './utils.ts'

type SessionUpdateCallback = (session: PTYSessionInfo) => void
type RawOutputCallback = (session: PTYSessionInfo, rawData: string) => void

export class PTYManager {
  private lifecycleManager = new SessionLifecycleManager()
  private outputManager = new OutputManager()
  private notificationManager = new NotificationManager()

  private sessionUpdateCallbacks: SessionUpdateCallback[] = []
  private rawOutputCallbacks: RawOutputCallback[] = []

  init(sendMessage: SendMessageFn): void {
    this.notificationManager.init(sendMessage)
  }

  registerSessionUpdateCallback(callback: SessionUpdateCallback): void {
    this.sessionUpdateCallbacks.push(callback)
  }

  removeSessionUpdateCallback(callback: SessionUpdateCallback): void {
    const index = this.sessionUpdateCallbacks.indexOf(callback)
    if (index !== -1) this.sessionUpdateCallbacks.splice(index, 1)
  }

  registerRawOutputCallback(callback: RawOutputCallback): void {
    this.rawOutputCallbacks.push(callback)
  }

  removeRawOutputCallback(callback: RawOutputCallback): void {
    const index = this.rawOutputCallbacks.indexOf(callback)
    if (index !== -1) this.rawOutputCallbacks.splice(index, 1)
  }

  private notifySessionUpdate(session: PTYSessionInfo): void {
    for (const callback of this.sessionUpdateCallbacks) {
      try { callback(session) } catch { /* ignore */ }
    }
  }

  private notifyRawOutput(session: PTYSessionInfo, rawData: string): void {
    for (const callback of this.rawOutputCallbacks) {
      try { callback(session, rawData) } catch { /* ignore */ }
    }
  }

  clearAllSessions(): void {
    this.lifecycleManager.clearAllSessions()
  }

  spawn(opts: SpawnOptions): PTYSessionInfo {
    const session = this.lifecycleManager.spawn(
      opts,
      (session, data) => {
        this.notifyRawOutput(this.lifecycleManager.toInfo(session), data)
      },
      (session, exitCode) => {
        this.notifySessionUpdate(this.lifecycleManager.toInfo(session))
        if (session?.notifyOnExit) {
          this.notificationManager.sendExitNotification(session, exitCode || 0)
        }
      }
    )
    this.notifySessionUpdate(session)
    return session
  }

  write(id: string, data: string): boolean {
    return withSession(
      this.lifecycleManager,
      id,
      (session) => this.outputManager.write(session, data),
      false
    )
  }

  read(id: string, offset: number = 0, limit?: number): ReadResult | null {
    return withSession(
      this.lifecycleManager,
      id,
      (session) => this.outputManager.read(session, offset, limit),
      null
    )
  }

  search(id: string, pattern: RegExp, offset: number = 0, limit?: number): SearchResult | null {
    return withSession(
      this.lifecycleManager,
      id,
      (session) => this.outputManager.search(session, pattern, offset, limit),
      null
    )
  }

  list(): PTYSessionInfo[] {
    return this.lifecycleManager.listSessions().map((s) => this.lifecycleManager.toInfo(s))
  }

  get(id: string): PTYSessionInfo | null {
    return withSession(
      this.lifecycleManager,
      id,
      (session) => this.lifecycleManager.toInfo(session),
      null
    )
  }

  getRawBuffer(id: string): { raw: string; byteLength: number } | null {
    return withSession(
      this.lifecycleManager,
      id,
      (session) => ({
        raw: session.buffer.readRaw(),
        byteLength: session.buffer.byteLength,
      }),
      null
    )
  }

  kill(id: string, cleanup: boolean = false): boolean {
    return this.lifecycleManager.kill(id, cleanup)
  }
}
