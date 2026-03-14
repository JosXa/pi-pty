import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { PTYManager } from '../pty/manager.ts'
import { PTYServer } from '../web/server/server.ts'
import { registerSpawnTool } from './tools/spawn.ts'
import { registerWriteTool } from './tools/write.ts'
import { registerReadTool } from './tools/read.ts'
import { registerListTool } from './tools/list.ts'
import { registerKillTool } from './tools/kill.ts'

export default function (pi: ExtensionAPI) {
  const manager = new PTYManager()
  let server: PTYServer | undefined

  // Initialize notification manager with pi.sendMessage
  manager.init((message, options) => {
    pi.sendMessage(message, options)
  })

  // Register all 5 PTY tools
  registerSpawnTool(pi, manager)
  registerWriteTool(pi, manager)
  registerReadTool(pi, manager)
  registerListTool(pi, manager)
  registerKillTool(pi, manager)

  // /pty command — start web server and open browser
  pi.registerCommand('pty', {
    description: 'Open PTY Sessions web interface in browser',
    handler: async (_args, ctx) => {
      if (!server) {
        server = await PTYServer.createServer(manager)
        ctx.ui.notify(`PTY web server started at ${server.url}`, 'info')
      }
      const open = (await import('open')).default
      await open(server.url)
    },
  })

  // /pty-url command — show server URL
  pi.registerCommand('pty-url', {
    description: 'Show PTY Sessions web server URL',
    handler: async (_args, ctx) => {
      if (!server) {
        server = await PTYServer.createServer(manager)
      }
      ctx.ui.notify(`PTY web server: ${server.url}`, 'info')
    },
  })

  // Cleanup all PTY sessions on shutdown
  pi.on('session_shutdown', async () => {
    manager.clearAllSessions()
    server?.close()
    server = undefined
  })
}
