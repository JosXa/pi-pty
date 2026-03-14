export const routes = {
  websocket: { path: '/ws' },
  health: { path: '/health' },
  sessions: { path: '/api/sessions' },
  session: {
    path: '/api/sessions/:id',
    input: { path: '/api/sessions/:id/input' },
    cleanup: { path: '/api/sessions/:id/cleanup' },
    buffer: {
      raw: { path: '/api/sessions/:id/buffer/raw' },
      plain: { path: '/api/sessions/:id/buffer/plain' },
    },
  },
} as const
