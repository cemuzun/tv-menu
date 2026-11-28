import type { Hono } from 'hono'
import { createApp } from './app.js'
import { configFromEnv } from './config.js'
import { openD1, type D1Like } from './db-d1.js'
import type { AppVars } from './deps.js'
import { ScreenHub } from './hub.js'
import { R2Media, type R2Like } from './media-r2.js'

interface ObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }
}

export interface WorkerBindings {
  DB: D1Like
  MEDIA: R2Like
  ASSETS: { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }
  SCREEN_HUB: ObjectNamespace
  JWT_SECRET?: string
  SUPER_ADMIN_EMAIL?: string
  SUPER_ADMIN_PASSWORD?: string
  SUPER_ADMIN_NAME?: string
  SEED_DEMO?: string
  PUBLIC_BASE_URL?: string
  R2_PUBLIC_BASE_URL?: string
  POLL_INTERVAL_MS?: string
  HEARTBEAT_MS?: string
  COOKIE_SECURE?: string
}

let app: Hono<{ Variables: AppVars }> | null = null

function hubStub(env: WorkerBindings, publicId: string) {
  return env.SCREEN_HUB.get(env.SCREEN_HUB.idFromName(publicId))
}

function getApp(env: WorkerBindings): Hono<{ Variables: AppVars }> {
  if (!app) {
    app = createApp({
      db: openD1(env.DB),
      media: new R2Media(env.MEDIA),
      config: configFromEnv({
        JWT_SECRET: env.JWT_SECRET,
        SUPER_ADMIN_EMAIL: env.SUPER_ADMIN_EMAIL,
        SUPER_ADMIN_PASSWORD: env.SUPER_ADMIN_PASSWORD,
        SUPER_ADMIN_NAME: env.SUPER_ADMIN_NAME,
        SEED_DEMO: env.SEED_DEMO,
        PUBLIC_BASE_URL: env.PUBLIC_BASE_URL,
        R2_PUBLIC_BASE_URL: env.R2_PUBLIC_BASE_URL,
        POLL_INTERVAL_MS: env.POLL_INTERVAL_MS,
        HEARTBEAT_MS: env.HEARTBEAT_MS,
        COOKIE_SECURE: env.COOKIE_SECURE ?? 'true',
      }),
      notify: async (publicId, command) => {
        await hubStub(env, publicId).fetch('https://screen-hub/notify', {
          method: 'POST',
          headers: command ? { 'content-type': 'application/json' } : undefined,
          body: command ? JSON.stringify(command) : undefined,
        })
      },
      live: (request) => {
        const publicId = new URL(request.url).pathname.split('/').pop() || ''
        return hubStub(env, publicId).fetch(request)
      },
    })
  }
  return app
}

const worker = {
  async fetch(request: Request, env: WorkerBindings): Promise<Response> {
    const path = new URL(request.url).pathname
    if (path.startsWith('/api') || path === '/apk' || path.startsWith('/media/') || path.startsWith('/published/')) {
      return getApp(env).fetch(request, env)
    }
    return env.ASSETS.fetch(request)
  },
}

export { ScreenHub }
export default worker
