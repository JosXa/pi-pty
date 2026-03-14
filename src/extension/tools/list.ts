import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { Type } from '@sinclair/typebox'
import type { PTYManager } from '../../pty/manager.ts'
import { formatSessionInfo } from '../../pty/formatters.ts'

const DESCRIPTION = `Lists all PTY sessions (active and exited).

Use this tool to:
- See all running and exited PTY sessions
- Get session IDs for use with other pty_* tools
- Check the status and output line count of each session
- Monitor which processes are still running

Returns for each session: id, title, command, status, exitCode, pid, lineCount, createdAt.

Tips:
- Use the session ID with pty_read, pty_write, or pty_kill
- Sessions remain in the list after exit until explicitly cleaned up with pty_kill`

export function registerListTool(pi: ExtensionAPI, manager: PTYManager) {
  pi.registerTool({
    name: 'pty_list',
    label: 'PTY List',
    description: DESCRIPTION,
    parameters: Type.Object({}),

    async execute() {
      const sessions = manager.list()

      if (sessions.length === 0) {
        return {
          content: [{ type: 'text' as const, text: '<pty_list>\nNo active PTY sessions.\n</pty_list>' }],
          details: {},
        }
      }

      const lines = ['<pty_list>']
      for (const session of sessions) {
        lines.push(...formatSessionInfo(session))
      }
      lines.push(`Total: ${sessions.length} session(s)`)
      lines.push('</pty_list>')

      return {
        content: [{ type: 'text' as const, text: lines.join('\n') }],
        details: {},
      }
    },
  })
}
