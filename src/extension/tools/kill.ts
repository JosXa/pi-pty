import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { Type } from '@sinclair/typebox'
import type { PTYManager } from '../../pty/manager.ts'
import { buildSessionNotFoundError } from '../../pty/utils.ts'

const DESCRIPTION = `Terminates a PTY session and optionally cleans up its buffer.

Use this tool to:
- Stop a running process (sends SIGTERM)
- Clean up an exited session to free memory
- Remove a session from the list

Behavior:
- If the session is running, it will be killed (status becomes "killed")
- If cleanup=false (default), the session remains in the list with its output buffer intact
- If cleanup=true, the session is removed entirely and the buffer is freed

Tips:
- Use cleanup=false if you might want to read the output later
- Use cleanup=true when you're done with the session entirely
- To send Ctrl+C instead of killing, use pty_write with data="\\x03"`

export function registerKillTool(pi: ExtensionAPI, manager: PTYManager) {
  pi.registerTool({
    name: 'pty_kill',
    label: 'PTY Kill',
    description: DESCRIPTION,
    parameters: Type.Object({
      id: Type.String({ description: 'The PTY session ID (e.g., pty_a1b2c3d4)' }),
      cleanup: Type.Optional(
        Type.Boolean({
          description: 'If true, removes the session and frees the buffer (default: false)',
        })
      ),
    }),

    async execute(_toolCallId, params) {
      const session = manager.get(params.id)
      if (!session) throw buildSessionNotFoundError(params.id)

      const wasRunning = session.status === 'running'
      const cleanup = params.cleanup ?? false
      const success = manager.kill(params.id, cleanup)

      if (!success) {
        throw new Error(`Failed to kill PTY session '${params.id}'.`)
      }

      const action = wasRunning ? 'Killed' : 'Cleaned up'
      const cleanupNote = cleanup
        ? ' (session removed)'
        : ' (session retained for log access)'

      const text = [
        '<pty_killed>',
        `${action}: ${params.id}${cleanupNote}`,
        `Title: ${session.title}`,
        `Command: ${session.command} ${session.args.join(' ')}`,
        `Final line count: ${session.lineCount}`,
        '</pty_killed>',
      ].join('\n')

      return {
        content: [{ type: 'text' as const, text }],
        details: {},
      }
    },
  })
}
