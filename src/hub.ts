import type { D1Like } from './db-d1.js'

type TaggedSocket = WebSocket & {
  serializeAttachment?: (value: unknown) => void
  deserializeAttachment?: () => unknown
}

declare const WebSocketPair: {
  new (): { 0: WebSocket; 1: TaggedSocket }
}

export interface HubState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void
  getWebSockets(tag?: string): TaggedSocket[]
}

export interface HubEnv {
  DB?: D1Like
}

export function socketMessage(type: 'manifest' | 'presence', online?: boolean): string {
  if (type === 'presence') return JSON.stringify({ type, online: Boolean(online) })
  return JSON.stringify({ type: 'manifest' })
}

export class ScreenHub {
  constructor(
    private ctx: HubState,
    private env: HubEnv,
  ) {}

  async fetch(request: Request): Promise<Response> {
    if (request.method === 'POST') {
      const command = await readCommand(request)
      if (command.type === 'manifest') this.broadcast(socketMessage('manifest'))
      else this.broadcast(JSON.stringify(command), 'player')
      return new Response('ok')
    }
    const upgrade = request.headers.get('Upgrade')
    if (!upgrade || upgrade.toLowerCase() !== 'websocket') {
      return new Response('Expected websocket', { status: 426 })
    }
    const url = new URL(request.url)
    const role = url.searchParams.get('role') === 'panel' ? 'panel' : 'player'
    const publicId = url.searchParams.get('screen') || publicIdFromPath(url.pathname)
    const pair = new WebSocketPair()
    pair[1].serializeAttachment?.({ role, publicId })
    this.ctx.acceptWebSocket(pair[1], [role])
    if (role === 'player' && publicId) await setConnected(this.env, publicId, true)
    const online = this.ctx.getWebSockets('player').length > 0 || role === 'player'
    this.broadcast(socketMessage('presence', online))
    const init = { status: 101, webSocket: pair[0] } as ResponseInit
    return new Response(null, init)
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const attachment = attachmentOf(ws as TaggedSocket)
    const players = this.ctx.getWebSockets('player')
    if (attachment.role === 'player' && attachment.publicId) {
      await setConnected(this.env, attachment.publicId, players.length > 0)
    }
    this.broadcast(socketMessage('presence', players.length > 0))
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws)
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (message === 'ping') ws.send('pong')
  }

  private broadcast(message: string, role?: string): void {
    const sockets = role ? this.ctx.getWebSockets(role) : this.ctx.getWebSockets()
    for (const socket of sockets) {
      try {
        socket.send(message)
      } catch {
        // A closing socket is dropped on the next hibernation cycle.
      }
    }
  }
}

async function readCommand(request: Request): Promise<{ type: 'manifest' } | { type: 'showCode'; seconds: number } | { type: 'credentials'; password: string }> {
  try {
    const body = (await request.json()) as { type?: unknown; seconds?: unknown; password?: unknown }
    if (body.type === 'showCode') {
      const seconds = Number(body.seconds)
      return { type: 'showCode', seconds: Number.isFinite(seconds) ? Math.min(180, Math.max(10, Math.round(seconds))) : 150 }
    }
    if (body.type === 'credentials' && typeof body.password === 'string' && /^\d{4}$/.test(body.password)) {
      return { type: 'credentials', password: body.password }
    }
  } catch {
    // An empty notify stays a manifest refresh.
  }
  return { type: 'manifest' }
}

function publicIdFromPath(pathname: string): string {
  const match = pathname.match(/(\d{4})\/?$/)
  return match?.[1] ?? ''
}

function attachmentOf(ws: TaggedSocket): { role?: string; publicId?: string } {
  if (!ws.deserializeAttachment) return {}
  const value = ws.deserializeAttachment()
  if (!value || typeof value !== 'object') return {}
  return value as { role?: string; publicId?: string }
}

async function setConnected(env: HubEnv, publicId: string, online: boolean): Promise<void> {
  if (!env.DB || !publicId) return
  try {
    await env.DB.prepare('UPDATE screens SET connected = ?, last_seen_at = ? WHERE public_id = ?')
      .bind(online ? 1 : 0, new Date().toISOString(), publicId)
      .run()
  } catch {
    // The column is added on the first Worker request. A race must not drop the socket.
  }
}
