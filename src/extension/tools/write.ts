import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { Type } from '@sinclair/typebox'
import type { PTYManager } from '../../pty/manager.ts'
import { buildSessionNotFoundError } from '../../pty/utils.ts'

const DESCRIPTION = `Sends input data to an active PTY session.

Use this tool to:
- Type commands or text into an interactive terminal
- Send special key sequences (Ctrl+C, Enter, arrow keys, etc.)
- Respond to prompts in interactive programs

Common escape sequences:
- Enter/newline: "\\n" or "\\r"
- Ctrl+C (interrupt): "\\x03"
- Ctrl+D (EOF): "\\x04"
- Ctrl+Z (suspend): "\\x1a"
- Tab: "\\t"
- Arrow Up: "\\x1b[A"
- Arrow Down: "\\x1b[B"
- Arrow Right: "\\x1b[C"
- Arrow Left: "\\x1b[D"

Returns success or error message.`

const ETX = String.fromCharCode(3)
const EOT = String.fromCharCode(4)

/**
 * Parse escape sequences in a string to their actual byte values.
 */
function parseEscapeSequences(input: string): string {
  return input.replace(/\\(x[0-9A-Fa-f]{2}|u[0-9A-Fa-f]{4}|[nrt\\])/g, (match, seq: string) => {
    if (seq.startsWith('x')) {
      return String.fromCharCode(parseInt(seq.slice(1), 16))
    }
    if (seq.startsWith('u')) {
      return String.fromCharCode(parseInt(seq.slice(1), 16))
    }
    switch (seq) {
      case 'n':
        return '\n'
      case 'r':
        return '\r'
      case 't':
        return '\t'
      case '\\':
        return '\\'
      default:
        return match
    }
  })
}

export function registerWriteTool(pi: ExtensionAPI, manager: PTYManager) {
  pi.registerTool({
    name: 'pty_write',
    label: 'PTY Write',
    description: DESCRIPTION,
    parameters: Type.Object({
      id: Type.String({ description: 'The PTY session ID (e.g., pty_a1b2c3d4)' }),
      data: Type.String({ description: 'The input data to send to the PTY' }),
    }),

    async execute(_toolCallId, params) {
      const session = manager.get(params.id)
      if (!session) {
        throw buildSessionNotFoundError(params.id)
      }

      if (session.status !== 'running') {
        throw new Error(
          `Cannot write to PTY '${params.id}' - session status is '${session.status}'.`
        )
      }

      const parsedData = parseEscapeSequences(params.data)

      const success = manager.write(params.id, parsedData)
      if (!success) {
        throw new Error(`Failed to write to PTY '${params.id}'.`)
      }

      const preview = params.data.length > 50 ? `${params.data.slice(0, 50)}...` : params.data
      const displayPreview = preview
        .replace(new RegExp(ETX, 'g'), '^C')
        .replace(new RegExp(EOT, 'g'), '^D')
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r')

      return {
        content: [
          {
            type: 'text' as const,
            text: `Sent ${params.data.length} bytes to ${params.id}: "${displayPreview}"`,
          },
        ],
        details: {},
      }
    },
  })
}
