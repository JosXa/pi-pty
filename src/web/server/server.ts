import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, extname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocketServer, WebSocket } from 'ws'
import type { PTYManager } from '../../pty/manager.ts'
import type { PTYSessionInfo } from '../../pty/types.ts'
import { stripAnsi } from '../../pty/utils.ts'
import type {
  WSMessageClient,
  WSMessageServerSessionList,
  WSMessageServerSessionUpdate,
  WSMessageServerRawData,
  WSMessageServerError,
  WSMessageServerSubscribedSession,
  WSMessageServerUnsubscribedSession,
  WSMessageServerReadRawResponse,
  HealthResponse,
} from '../shared/types.ts'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
}

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

function errorJson(res: ServerResponse, message: string, status = 500) {
  json(res, { error: message }, status)
}

export class PTYServer {
  private httpServer: ReturnType<typeof createServer>
  private wss: WebSocketServer
  private staticFiles: Map<string, { content: Buffer; contentType: string }> = new Map()
  private sessionSubscriptions: Map<WebSocket, Set<string>> = new Map()
  private startTime = Date.now()

  public url: string = ''

  private constructor(
    private manager: PTYManager
  ) {
    this.loadStaticFiles()
    this.httpServer = this.createHttpServer()
    this.wss = this.createWebSocketServer()
    this.registerManagerCallbacks()
  }

  static async createServer(manager: PTYManager): Promise<PTYServer> {
    const server = new PTYServer(manager)
    await server.listen()
    return server
  }

  private loadStaticFiles(): void {
    // Walk up from src/web/server/ to the project root, then into dist/web
    const projectRoot = resolve(__dirname, '../../..')
    const staticDir = join(projectRoot, 'dist', 'web')
    if (!existsSync(staticDir)) return

    const loadDir = (dir: string, prefix: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) {
          loadDir(full, `${prefix}${entry}/`)
        } else {
          const ext = extname(entry)
          const contentType = CONTENT_TYPES[ext] || 'application/octet-stream'
          this.staticFiles.set(`/${prefix}${entry}`, {
            content: readFileSync(full),
            contentType,
          })
        }
      }
    }
    loadDir(staticDir, '')
  }

  private createHttpServer() {
    return createServer((req, res) => {
      const url = new URL(req.url || '/', `http://${req.headers.host}`)
      const path = url.pathname
      const method = req.method || 'GET'

      // CORS
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      if (method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }

      // API routes
      if (path === '/health' && method === 'GET') return this.handleHealth(res)
      if (path === '/api/sessions' && method === 'GET') return this.handleGetSessions(res)
      if (path === '/api/sessions' && method === 'POST') return this.handleCreateSession(req, res)
      if (path === '/api/sessions' && method === 'DELETE') return this.handleClearSessions(res)

      // Parameterized session routes
      const sessionMatch = path.match(/^\/api\/sessions\/([^/]+)$/)
      if (sessionMatch) {
        const id = sessionMatch[1]!
        if (method === 'GET') return this.handleGetSession(res, id)
        if (method === 'DELETE') return this.handleKillSession(res, id)
      }

      const inputMatch = path.match(/^\/api\/sessions\/([^/]+)\/input$/)
      if (inputMatch && method === 'POST') {
        return this.handleSendInput(req, res, inputMatch[1]!)
      }

      const cleanupMatch = path.match(/^\/api\/sessions\/([^/]+)\/cleanup$/)
      if (cleanupMatch && method === 'DELETE') {
        return this.handleCleanupSession(res, cleanupMatch[1]!)
      }

      const rawBufferMatch = path.match(/^\/api\/sessions\/([^/]+)\/buffer\/raw$/)
      if (rawBufferMatch && method === 'GET') {
        return this.handleGetRawBuffer(res, rawBufferMatch[1]!)
      }

      const plainBufferMatch = path.match(/^\/api\/sessions\/([^/]+)\/buffer\/plain$/)
      if (plainBufferMatch && method === 'GET') {
        return this.handleGetPlainBuffer(res, plainBufferMatch[1]!)
      }

      // Static files
      let staticPath = path === '/' ? '/index.html' : path
      const staticFile = this.staticFiles.get(staticPath)
      if (staticFile) {
        res.writeHead(200, {
          'Content-Type': staticFile.contentType,
          'Cache-Control': 'public, max-age=31536000, immutable',
        })
        res.end(staticFile.content)
        return
      }

      // Fallback to index.html for SPA routing
      const indexFile = this.staticFiles.get('/index.html')
      if (indexFile) {
        res.writeHead(200, { 'Content-Type': 'text/html' })
        res.end(indexFile.content)
        return
      }

      res.writeHead(404)
      res.end('Not Found')
    })
  }

  private createWebSocketServer(): WebSocketServer {
    const wss = new WebSocketServer({ noServer: true })

    this.httpServer.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url || '/', `http://${request.headers.host}`)
      if (url.pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request)
        })
      } else {
        socket.destroy()
      }
    })

    wss.on('connection', (ws) => {
      this.sessionSubscriptions.set(ws, new Set())

      ws.on('message', (data) => {
        this.handleWebSocketMessage(ws, data.toString())
      })

      ws.on('close', () => {
        this.sessionSubscriptions.delete(ws)
      })
    })

    return wss
  }

  private registerManagerCallbacks(): void {
    this.manager.registerSessionUpdateCallback((session) => {
      const msg: WSMessageServerSessionUpdate = { type: 'session_update', session }
      const payload = JSON.stringify(msg)
      for (const ws of this.wss.clients) {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(payload)
        }
      }
    })

    this.manager.registerRawOutputCallback((session, rawData) => {
      const msg: WSMessageServerRawData = { type: 'raw_data', session, rawData }
      const payload = JSON.stringify(msg)
      for (const [ws, subs] of this.sessionSubscriptions) {
        if (subs.has(session.id) && ws.readyState === WebSocket.OPEN) {
          ws.send(payload)
        }
      }
    })
  }

  private handleWebSocketMessage(ws: WebSocket, data: string): void {
    try {
      const message = JSON.parse(data) as Record<string, any>
      switch (message.type) {
        case 'subscribe': {
          const m = message as { sessionId: string }
          const session = this.manager.get(m.sessionId)
          if (!session) {
            const err: WSMessageServerError = {
              type: 'error',
              error: { message: `Session ${m.sessionId} not found` },
            }
            ws.send(JSON.stringify(err))
          } else {
            this.sessionSubscriptions.get(ws)?.add(m.sessionId)
            const resp: WSMessageServerSubscribedSession = {
              type: 'subscribed',
              sessionId: m.sessionId,
            }
            ws.send(JSON.stringify(resp))
          }
          break
        }
        case 'unsubscribe': {
          const m = message as { sessionId: string }
          this.sessionSubscriptions.get(ws)?.delete(m.sessionId)
          const resp: WSMessageServerUnsubscribedSession = {
            type: 'unsubscribed',
            sessionId: m.sessionId,
          }
          ws.send(JSON.stringify(resp))
          break
        }
        case 'session_list': {
          const sessions = this.manager.list()
          const resp: WSMessageServerSessionList = { type: 'session_list', sessions }
          ws.send(JSON.stringify(resp))
          break
        }
        case 'spawn': {
          const m = message as { command: string; args?: string[]; description?: string; workdir?: string; subscribe?: boolean }
          const sessionInfo = this.manager.spawn({
            command: m.command,
            args: m.args,
            description: m.description,
            workdir: m.workdir,
          })
          if (m.subscribe) {
            this.sessionSubscriptions.get(ws)?.add(sessionInfo.id)
            const resp: WSMessageServerSubscribedSession = {
              type: 'subscribed',
              sessionId: sessionInfo.id,
            }
            ws.send(JSON.stringify(resp))
          }
          break
        }
        case 'input': {
          const m = message as { sessionId: string; data: string }
          this.manager.write(m.sessionId, m.data)
          break
        }
        case 'readRaw': {
          const m = message as { sessionId: string }
          const rawData = this.manager.getRawBuffer(m.sessionId)
          if (!rawData) {
            const err: WSMessageServerError = {
              type: 'error',
              error: { message: `Session ${m.sessionId} not found` },
            }
            ws.send(JSON.stringify(err))
          } else {
            const resp: WSMessageServerReadRawResponse = {
              type: 'readRawResponse',
              sessionId: m.sessionId,
              rawData: rawData.raw,
            }
            ws.send(JSON.stringify(resp))
          }
          break
        }
        default: {
          const err: WSMessageServerError = {
            type: 'error',
            error: { message: `Unknown message type: ${(message as any).type}` },
          }
          ws.send(JSON.stringify(err))
        }
      }
    } catch (e) {
      const err: WSMessageServerError = {
        type: 'error',
        error: { message: e instanceof Error ? e.message : String(e) },
      }
      ws.send(JSON.stringify(err))
    }
  }

  // --- HTTP Handlers ---

  private handleHealth(res: ServerResponse): void {
    const sessions = this.manager.list()
    const health: HealthResponse = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: (Date.now() - this.startTime) / 1000,
      sessions: {
        total: sessions.length,
        active: sessions.filter((s) => s.status === 'running').length,
      },
      websocket: { connections: this.wss.clients.size },
      memory: {
        rss: process.memoryUsage().rss,
        heapUsed: process.memoryUsage().heapUsed,
        heapTotal: process.memoryUsage().heapTotal,
      },
    }
    json(res, health)
  }

  private handleGetSessions(res: ServerResponse): void {
    json(res, this.manager.list())
  }

  private async handleCreateSession(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const body = await readBody(req)
      const parsed = JSON.parse(body)
      if (!parsed.command || typeof parsed.command !== 'string') {
        return errorJson(res, 'Command is required', 400)
      }
      const session = this.manager.spawn({
        command: parsed.command,
        args: parsed.args || [],
        title: parsed.description,
        description: parsed.description,
        workdir: parsed.workdir,
      })
      json(res, session)
    } catch {
      errorJson(res, 'Invalid JSON in request body', 400)
    }
  }

  private handleClearSessions(res: ServerResponse): void {
    this.manager.clearAllSessions()
    json(res, { success: true })
  }

  private handleGetSession(res: ServerResponse, id: string): void {
    const session = this.manager.get(id)
    if (!session) return errorJson(res, 'Session not found', 404)
    json(res, session)
  }

  private handleKillSession(res: ServerResponse, id: string): void {
    const success = this.manager.kill(id)
    if (!success) return errorJson(res, 'Failed to kill session', 400)
    json(res, { success: true })
  }

  private handleCleanupSession(res: ServerResponse, id: string): void {
    const success = this.manager.kill(id, true)
    if (!success) return errorJson(res, 'Failed to kill session', 400)
    json(res, { success: true })
  }

  private async handleSendInput(
    req: IncomingMessage,
    res: ServerResponse,
    id: string
  ): Promise<void> {
    try {
      const body = await readBody(req)
      const parsed = JSON.parse(body)
      if (!parsed.data || typeof parsed.data !== 'string') {
        return errorJson(res, 'Data field is required and must be a string', 400)
      }
      const success = this.manager.write(id, parsed.data)
      if (!success) return errorJson(res, 'Failed to write to session', 400)
      json(res, { success: true })
    } catch {
      errorJson(res, 'Invalid JSON in request body', 400)
    }
  }

  private handleGetRawBuffer(res: ServerResponse, id: string): void {
    const bufferData = this.manager.getRawBuffer(id)
    if (!bufferData) return errorJson(res, 'Session not found', 404)
    json(res, bufferData)
  }

  private handleGetPlainBuffer(res: ServerResponse, id: string): void {
    const bufferData = this.manager.getRawBuffer(id)
    if (!bufferData) return errorJson(res, 'Session not found', 404)
    const plainText = stripAnsi(bufferData.raw)
    json(res, {
      plain: plainText,
      byteLength: Buffer.byteLength(plainText),
    })
  }

  // --- Lifecycle ---

  private listen(): Promise<void> {
    return new Promise((resolve) => {
      const hostname = process.env.PTY_WEB_HOSTNAME ?? '127.0.0.1'
      this.httpServer.listen(0, hostname, () => {
        const addr = this.httpServer.address()
        if (addr && typeof addr !== 'string') {
          this.url = `http://${hostname}:${addr.port}`
        }
        resolve()
      })
    })
  }

  close(): void {
    this.wss.close()
    this.httpServer.close()
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    req.on('data', (chunk: Buffer) => {
      body += chunk.toString()
    })
    req.on('end', () => resolve(body))
    req.on('error', reject)
  })
}
