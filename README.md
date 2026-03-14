# pi-pty

A [Pi](https://github.com/badlogic/pi) extension for interactive PTY (pseudo-terminal) management. Gives the AI agent full control over background terminal sessions — like tabs in a terminal app.

Ported from [opencode-pty](https://github.com/shekohex/opencode-pty).

## Why?

Pi's built-in `bash` tool runs commands synchronously. This works for quick commands, but not for:

- **Dev servers** (`npm run dev`, `cargo watch`)
- **Watch modes** (`npm test -- --watch`)
- **Long-running processes** (database servers, tunnels)
- **Interactive programs** (REPLs, prompts)

This extension gives the agent multiple persistent terminal sessions it can spawn, read, write to, and kill independently.

## Setup

Clone into your Pi extensions directory:

```bash
cd ~/.pi/agent/extensions
git clone https://github.com/YOUR_USER/pi-pty.git
cd pi-pty
npm install
npm run build:web
```

Pi auto-discovers the extension on next launch via the `pi` field in `package.json`.

## Tools

| Tool | Description |
|------|-------------|
| `pty_spawn` | Create a new PTY session (command, args, workdir, env, title, notifyOnExit) |
| `pty_write` | Send input to a PTY (text, escape sequences like `\x03` for Ctrl+C) |
| `pty_read` | Read output buffer with pagination and optional regex filtering |
| `pty_list` | List all PTY sessions with status, PID, line count |
| `pty_kill` | Terminate a PTY, optionally cleanup the buffer |

## Commands

| Command | Description |
|---------|-------------|
| `/pty` | Start the web server and open the PTY monitor UI in your browser |
| `/pty-url` | Show the URL of the running PTY web server |

## Web UI

A React + xterm.js web interface for monitoring and interacting with PTY sessions in real-time.

- **Session sidebar** — see all active/exited sessions
- **Live terminal** — real-time output via WebSocket
- **Interactive input** — type into running sessions from the browser
- **Kill sessions** — stop processes directly from the UI

Run `/pty` in Pi to open it.

## Usage Examples

### Start a dev server
```
pty_spawn: command="npm", args=["run", "dev"], title="Dev Server", description="Vite dev server"
```

### Check output
```
pty_read: id="pty_a1b2c3d4", limit=50
```

### Filter for errors
```
pty_read: id="pty_a1b2c3d4", pattern="error|ERROR", ignoreCase=true
```

### Send Ctrl+C
```
pty_write: id="pty_a1b2c3d4", data="\x03"
```

### Kill and cleanup
```
pty_kill: id="pty_a1b2c3d4", cleanup=true
```

### Exit notifications
```
pty_spawn: command="npm", args=["run", "build"], notifyOnExit=true
```
The agent receives a message when the process exits — no polling needed.

## REST API

The web server exposes a REST API when running:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/sessions` | List all sessions |
| `POST` | `/api/sessions` | Create a session |
| `GET` | `/api/sessions/:id` | Get session details |
| `POST` | `/api/sessions/:id/input` | Send input |
| `DELETE` | `/api/sessions/:id` | Kill a session |
| `DELETE` | `/api/sessions/:id/cleanup` | Kill and cleanup |
| `GET` | `/api/sessions/:id/buffer/raw` | Raw output buffer |
| `GET` | `/api/sessions/:id/buffer/plain` | ANSI-stripped output |
| `GET` | `/health` | Server health |

WebSocket at `/ws` for real-time updates (`session_list`, `session_update`, `raw_data`).

## Development

```bash
npm install
npm run build:web        # Build React app to dist/web/
npm run build:web:dev    # Development build
npm run typecheck        # TypeScript check
```

## License

MIT
