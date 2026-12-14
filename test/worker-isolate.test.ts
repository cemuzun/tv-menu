import worker, { type WorkerBindings } from '../src/index.worker.js'
import type { D1Like } from '../src/db-d1.js'
import { describe, expect, test } from 'vitest'

function fakeDb(name: string, log: string[], closed: { value: boolean }): D1Like {
  return {
    prepare(sql: string) {
      const statement = {
        bind() {
          return statement
        },
        async all() {
          if (closed.value) throw new Error(`${name} request ended`)
          log.push(`${name}:all:${sql.slice(0, 24)}`)
          return { results: [] }
        },
        async first() {
          if (closed.value) throw new Error(`${name} request ended`)
          log.push(`${name}:first:${sql.slice(0, 24)}`)
          return null
        },
        async run() {
          if (closed.value) throw new Error(`${name} request ended`)
          log.push(`${name}:run:${sql.slice(0, 24)}`)
          return {}
        },
      }
      return statement
    },
    async exec() {
      return {}
    },
  }
}

function envFor(db: D1Like): WorkerBindings {
  return {
    DB: db,
    MEDIA: {
      async put() {
        return {}
      },
      async get() {
        return null
      },
      async delete() {
        return undefined
      },
    },
    ASSETS: {
      async fetch() {
        return new Response('asset')
      },
    },
    SCREEN_HUB: {
      idFromName() {
        return 'hub'
      },
      get() {
        return {
          async fetch() {
            return new Response('ok')
          },
        }
      },
    },
    JWT_SECRET: 'test-secret-which-is-long-enough-for-hmac',
    SEED_DEMO: 'false',
  }
}

describe('worker isolate', () => {
  test('a later request uses its own database binding', async () => {
    const log: string[] = []
    const firstClosed = { value: false }
    const first = await worker.fetch(new Request('https://vitrin.test/api/health'), envFor(fakeDb('first', log, firstClosed)))
    expect(first.status).toBe(200)
    firstClosed.value = true

    const second = await worker.fetch(
      new Request('https://vitrin.test/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.com', password: 'password1' }),
      }),
      envFor(fakeDb('second', log, { value: false })),
    )
    expect(second.status).toBe(401)
    expect(log.some((line) => line.startsWith('second:'))).toBe(true)
    expect(log.some((line) => line.startsWith('first:') && firstClosed.value)).toBe(true)
    expect(log.filter((line) => line.startsWith('first:')).length).toBeGreaterThan(0)
    const afterClose = log.slice(log.findIndex((line) => line.startsWith('second:')))
    expect(afterClose.some((line) => line.startsWith('first:'))).toBe(false)
  })
})
