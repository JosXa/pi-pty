import type { ExtensionAPI } from '@mariozechner/pi-coding-agent'
import { Type } from '@sinclair/typebox'
import type { PTYManager } from '../../pty/manager.ts'
import { buildSessionNotFoundError } from '../../pty/utils.ts'
import { formatLine } from '../../pty/formatters.ts'
import { DEFAULT_READ_LIMIT, MAX_LINE_LENGTH } from '../../pty/constants.ts'
import type { PTYSessionInfo } from '../../pty/types.ts'

const DESCRIPTION = `Reads output from a PTY session's buffer.

The PTY maintains a rolling buffer of output lines. Use offset and limit to paginate through the output.

Usage:
- id: The PTY session ID
- offset: Line number to start reading from (0-based, defaults to 0)
- limit: Number of lines to read (defaults to 500)
- pattern: Regex pattern to filter lines (optional)
- ignoreCase: Case-insensitive pattern matching (default: false)

Pattern Filtering:
- When pattern is set, lines are FILTERED FIRST using the regex, then offset/limit apply to the MATCHES
- Original line numbers are preserved
- Supports full regex syntax (e.g., "error", "ERROR|WARN", "failed.*connection")

Tips:
- To tail recent output, calculate offset as (totalLines - N)
- Lines longer than 2000 characters are truncated`

function formatPtyOutput(
  id: string,
  status: string,
  pattern: string | undefined,
  formattedLines: string[],
  hasMore: boolean,
  paginationMessage: string,
  endMessage: string
): string {
  return [
    `<pty_output id="${id}" status="${status}"${pattern ? ` pattern="${pattern}"` : ''}>`,
    ...formattedLines,
    '',
    hasMore ? paginationMessage : endMessage,
    '</pty_output>',
  ].join('\n')
}

function validateRegex(pattern: string): boolean {
  try {
    new RegExp(pattern)
    const dangerousPatterns = [
      /\(\?:.*\)\*.*\(\?:.*\)\*/,
      /.*\(\.\*\?\)\{2,\}.*/,
      /.*\(.*\|.*\)\{3,\}.*/,
    ]
    return !dangerousPatterns.some((dangerous) => dangerous.test(pattern))
  } catch {
    return false
  }
}

function validateAndCreateRegex(pattern: string, ignoreCase?: boolean): RegExp {
  if (!validateRegex(pattern)) {
    throw new Error(
      `Potentially dangerous regex pattern rejected: '${pattern}'. Please use a safer pattern.`
    )
  }
  try {
    return new RegExp(pattern, ignoreCase ? 'i' : '')
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    throw new Error(`Invalid regex pattern '${pattern}': ${error}`)
  }
}

function handlePatternRead(
  manager: PTYManager,
  id: string,
  pattern: string,
  ignoreCase: boolean | undefined,
  session: PTYSessionInfo,
  offset: number,
  limit: number
): string {
  const regex = validateAndCreateRegex(pattern, ignoreCase)
  const result = manager.search(id, regex, offset, limit)
  if (!result) throw buildSessionNotFoundError(id)

  if (result.matches.length === 0) {
    return [
      `<pty_output id="${id}" status="${session.status}" pattern="${pattern}">`,
      `No lines matched the pattern '${pattern}'.`,
      `Total lines in buffer: ${result.totalLines}`,
      '</pty_output>',
    ].join('\n')
  }

  const formattedLines = result.matches.map((match) =>
    formatLine(match.text, match.lineNumber, MAX_LINE_LENGTH)
  )
  const paginationMessage = `(${result.matches.length} of ${result.totalMatches} matches shown. Use offset=${offset + result.matches.length} to see more.)`
  const endMessage = `(${result.totalMatches} match${result.totalMatches === 1 ? '' : 'es'} from ${result.totalLines} total lines)`

  return formatPtyOutput(id, session.status, pattern, formattedLines, result.hasMore, paginationMessage, endMessage)
}

function handlePlainRead(
  manager: PTYManager,
  id: string,
  session: PTYSessionInfo,
  offset: number,
  limit: number
): string {
  const result = manager.read(id, offset, limit)
  if (!result) throw buildSessionNotFoundError(id)

  if (result.lines.length === 0) {
    return [
      `<pty_output id="${id}" status="${session.status}">`,
      '(No output available - buffer is empty)',
      `Total lines: ${result.totalLines}`,
      '</pty_output>',
    ].join('\n')
  }

  const formattedLines = result.lines.map((line, index) =>
    formatLine(line, result.offset + index + 1, MAX_LINE_LENGTH)
  )
  const paginationMessage = `(Buffer has more lines. Use offset=${result.offset + result.lines.length} to read beyond line ${result.offset + result.lines.length})`
  const endMessage = `(End of buffer - total ${result.totalLines} lines)`

  return formatPtyOutput(id, session.status, undefined, formattedLines, result.hasMore, paginationMessage, endMessage)
}

export function registerReadTool(pi: ExtensionAPI, manager: PTYManager) {
  pi.registerTool({
    name: 'pty_read',
    label: 'PTY Read',
    description: DESCRIPTION,
    parameters: Type.Object({
      id: Type.String({ description: 'The PTY session ID (e.g., pty_a1b2c3d4)' }),
      offset: Type.Optional(
        Type.Number({
          description: 'Line number to start reading from (0-based, defaults to 0)',
        })
      ),
      limit: Type.Optional(
        Type.Number({ description: 'Number of lines to read (defaults to 500)' })
      ),
      pattern: Type.Optional(
        Type.String({ description: 'Regex pattern to filter lines' })
      ),
      ignoreCase: Type.Optional(
        Type.Boolean({ description: 'Case-insensitive pattern matching (default: false)' })
      ),
    }),

    async execute(_toolCallId, params) {
      const session = manager.get(params.id)
      if (!session) throw buildSessionNotFoundError(params.id)

      const offset = params.offset ?? 0
      const limit = params.limit ?? DEFAULT_READ_LIMIT

      let text: string
      if (params.pattern) {
        text = handlePatternRead(manager, params.id, params.pattern, params.ignoreCase, session, offset, limit)
      } else {
        text = handlePlainRead(manager, params.id, session, offset, limit)
      }

      return {
        content: [{ type: 'text' as const, text }],
        details: {},
      }
    },
  })
}
