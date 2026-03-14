import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { Type } from '@sinclair/typebox'
import type { PTYManager } from '../../pty/manager.ts'

const DESCRIPTION = `Spawns a new interactive PTY (pseudo-terminal) session that runs in the background.

Unlike the built-in bash tool which runs commands synchronously and waits for completion, PTY sessions persist and allow you to:
- Run long-running processes (dev servers, watch modes, etc.)
- Send interactive input (including Ctrl+C, arrow keys, etc.)
- Read output at any time
- Manage multiple concurrent terminal sessions

Usage:
- The command parameter is required (e.g., "npm", "python", "bash")
- Use args to pass arguments to the command (e.g., ["run", "dev"])
- Use workdir to set the working directory (defaults to project root)
- Use env to set additional environment variables
- Use title to give the session a human-readable name
- The description parameter is required: a clear, concise 5-10 word description
- Use notifyOnExit to receive a notification when the process exits (default: false)

Returns the session info including id, pid, and status.

After spawning, use pty_write to send input, pty_read to read output, pty_list to see all sessions, pty_kill to terminate.

Exit Notifications:
When notifyOnExit is true, you will receive a message when the process exits containing the session ID, exit code, output lines, and last line. This is useful for long-running processes where you want to be notified when they complete instead of polling with pty_read.`

export function registerSpawnTool(pi: ExtensionAPI, manager: PTYManager) {
  pi.registerTool({
    name: 'pty_spawn',
    label: 'PTY Spawn',
    description: DESCRIPTION,
    parameters: Type.Object({
      command: Type.String({ description: 'The command/executable to run' }),
      args: Type.Array(Type.String(), { description: 'Arguments to pass to the command' }),
      workdir: Type.Optional(Type.String({ description: 'Working directory for the PTY session' })),
      env: Type.Optional(
        Type.Record(Type.String(), Type.String(), {
          description: 'Additional environment variables',
        })
      ),
      title: Type.Optional(
        Type.String({ description: 'Human-readable title for the session' })
      ),
      description: Type.String({
        description: 'Clear, concise description of what this PTY session is for in 5-10 words',
      }),
      notifyOnExit: Type.Optional(
        Type.Boolean({
          description:
            'If true, sends a notification to the session when the process exits (default: false)',
        })
      ),
    }),

    async execute(_toolCallId, params) {
      const info = manager.spawn({
        command: params.command,
        args: params.args,
        workdir: params.workdir,
        env: params.env,
        title: params.title,
        description: params.description,
        notifyOnExit: params.notifyOnExit,
      })

      const output = [
        '<pty_spawned>',
        `ID: ${info.id}`,
        `Title: ${info.title}`,
        `Command: ${info.command} ${info.args.join(' ')}`,
        `Workdir: ${info.workdir}`,
        `PID: ${info.pid}`,
        `Status: ${info.status}`,
        '</pty_spawned>',
      ].join('\n')

      return {
        content: [{ type: 'text' as const, text: output }],
        details: { sessionId: info.id },
      }
    },
  })
}
