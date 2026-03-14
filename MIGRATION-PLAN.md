# Migration Plan: opencode-pty → pi-pty

Port [shekohex/opencode-pty](https://github.com/shekohex/opencode-pty) from an OpenCode plugin (Bun runtime) to a Pi extension (Node.js runtime).

## Source Architecture

The original has three layers:

1. **Plugin layer** (`src/plugin/`) — 5 LLM tools (`pty_spawn`, `pty_write`, `pty_read`, `pty_list`, `pty_kill`), 2 slash commands, permission system, PTY manager with ring buffer
2. **Web server** (`src/web/server/`) — Bun.serve HTTP + WebSocket server with REST API and pub/sub for live session updates
3. **Web client** (`src/web/client/`) — React + xterm.js SPA with sidebar, live terminal rendering, WebSocket hooks

## Key Differences: OpenCode Plugin → Pi Extension

| Aspect | OpenCode Plugin | Pi Extension |
|--------|----------------|--------------|
| Runtime | Bun | Node.js |
| PTY library | `bun-pty` | `node-pty` |
| Tool definition | `tool()` from `@opencode-ai/plugin` with Zod-like schema | `pi.registerTool()` with TypeBox schema |
| Tool descriptions | `.txt` files imported at build time | Inline `description` string on tool definition |
| Slash commands | `config` hook + `command.execute.before` event | `pi.registerCommand()` |
| Exit notifications | `client.session.promptAsync()` (OpenCode SDK) | `pi.sendMessage()` with `triggerTurn: true` |
| Session cleanup | `event.type === 'session.deleted'` | `pi.on("session_shutdown")` |
| Permissions | Custom OpenCode config-based system | Omit (Pi has its own permission gate for bash) |
| HTTP server | `Bun.serve()` with routes + built-in WebSocket | `http.createServer()` + `ws` npm package |
| Static files | Vite build → `Bun.file()` in memory | Vite build → `node:fs` serve from `dist/` |
| Web client build | Vite (works as-is, framework-agnostic) | Vite (works as-is) |

## Migration Steps

### Phase 1: Scaffold & Core PTY Manager (no web, no tools yet)

- [x] `MIGRATION-PLAN.md`
- [x] `package.json` with deps: `node-pty`, `ws`, `open`, `@sinclair/typebox`; devDeps: `typescript`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-serialize`
- [x] `tsconfig.json`
- [x] Directory structure: `src/pty/`, `src/web/`, `src/extension/`
- [x] Port `RingBuffer` (pure JS, trivial)
- [x] Port types (`PTYSession`, `PTYSessionInfo`, `SpawnOptions`, etc.)
- [x] Port `SessionLifecycleManager` — replace `bun-pty` spawn with `node-pty` spawn
- [x] Port `OutputManager` (pure logic, trivial)
- [x] Port `PTYManager` (singleton, callbacks)
- [x] Port formatters + constants

### Phase 2: Pi Extension Entry Point & Tools

- [x] `src/extension/index.ts` — default export function receiving `ExtensionAPI`
- [x] Port `pty_spawn` tool → `pi.registerTool()` with TypeBox params
- [x] Port `pty_write` tool
- [x] Port `pty_read` tool
- [x] Port `pty_list` tool
- [x] Port `pty_kill` tool
- [x] Port exit notification → `pi.sendMessage()` with `triggerTurn`
- [x] Port session cleanup → `pi.on("session_shutdown")`

### Phase 3: Web Server & Slash Commands

- [x] Port HTTP server — `node:http` + `ws` WebSocket library
- [x] Port REST handlers (sessions CRUD, buffer, health)
- [x] Port WebSocket handler (subscribe, raw_data, session_update pub/sub)
- [x] Port `CallbackManager` (bridges PTY manager events → WebSocket broadcasts)
- [x] Port static file serving (serve pre-built Vite output from `dist/web/`)
- [x] Register `/pty` command → starts server + opens browser
- [x] Register `/pty-url` command → shows server URL

### Phase 4: Web Client (Vite + React)

- [x] Port `index.html`, `main.tsx`, `index.css`
- [x] Port `App`, `Sidebar`, `TerminalRenderer`, `ErrorBoundary` components
- [x] Port hooks (`useWebSocket`, `useSessionManager`)
- [x] Port shared types, routes, api-client, route-builder, constants
- [x] `vite.config.ts` for building to `dist/web/`
- [x] Remove `opencode-pty/*` import aliases → use relative imports

### Phase 5: Polish & Test

- [x] Smoke test: spawn, read, write, kill, list (all pass via `pi -e -p`)
- [x] Pattern filtering in pty_read (tested with `pattern='beta'`)
- [x] Interactive pty_write + pty_read round-trip
- [x] pty_kill with cleanup=true removes session from pty_list
- [ ] Manual smoke test: web UI live streaming (requires interactive `/pty` command)
- [x] README.md

## Dropped Features

- **Permission system** — Pi has its own tool_call permission gate; no need to reimplement OpenCode's `permission.bash` wildcard matching
- **`moment` dependency** — use `new Date().toISOString()` instead
- **Bun-specific APIs** — `Bun.serve()`, `Bun.file()`, `Bun.inspect()`, `Bun.stripANSI()`
- **`bun-pty` monkey-patch** — not needed with `node-pty`

## File Mapping

```
opencode-pty                          →  pi-pty
─────────────────────────────────────────────────────
index.ts (export)                     →  (not needed, pi discovers index.ts)
src/plugin.ts                         →  src/extension/index.ts
src/plugin/types.ts                   →  (inlined in extension/index.ts)
src/plugin/constants.ts               →  src/pty/constants.ts
src/shared/constants.ts               →  src/pty/constants.ts (merged)
src/plugin/pty/types.ts               →  src/pty/types.ts
src/plugin/pty/buffer.ts              →  src/pty/buffer.ts
src/plugin/pty/session-lifecycle.ts   →  src/pty/session-lifecycle.ts
src/plugin/pty/output-manager.ts      →  src/pty/output-manager.ts
src/plugin/pty/notification-manager.ts→  src/pty/notification-manager.ts
src/plugin/pty/manager.ts             →  src/pty/manager.ts
src/plugin/pty/formatters.ts          →  src/pty/formatters.ts
src/plugin/pty/utils.ts               →  src/pty/utils.ts
src/plugin/pty/permissions.ts         →  DROPPED
src/plugin/pty/wildcard.ts            →  DROPPED
src/plugin/pty/tools/spawn.ts         →  src/extension/tools/spawn.ts
src/plugin/pty/tools/write.ts         →  src/extension/tools/write.ts
src/plugin/pty/tools/read.ts          →  src/extension/tools/read.ts
src/plugin/pty/tools/list.ts          →  src/extension/tools/list.ts
src/plugin/pty/tools/kill.ts          →  src/extension/tools/kill.ts
src/plugin/pty/tools/*.txt            →  (inlined in tool descriptions)
src/web/server/server.ts              →  src/web/server/server.ts
src/web/server/callback-manager.ts    →  src/web/server/callback-manager.ts
src/web/server/handlers/*             →  src/web/server/handlers/*
src/web/shared/*                      →  src/web/shared/*
src/web/client/*                      →  src/web/client/*
```
