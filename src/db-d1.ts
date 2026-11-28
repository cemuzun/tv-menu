import type { Db, SqlParam } from './db.js'

export interface D1Prepared {
  bind(...values: SqlParam[]): D1Prepared
  all<T>(): Promise<{ results?: T[] }>
  first<T>(): Promise<T | null>
  run(): Promise<unknown>
}

export interface D1Like {
  prepare(sql: string): D1Prepared
  exec(sql: string): Promise<unknown>
}

export function openD1(database: D1Like): Db {
  return {
    exec: async (sql) => {
      const compact = sql.replace(/\s+/g, ' ').trim().replace(/;+\s*$/, '')
      if (!compact) return
      await database.prepare(compact).run()
    },
    all: async <T>(sql: string, params: SqlParam[] = []) => {
      const statement = params.length > 0 ? database.prepare(sql).bind(...params) : database.prepare(sql)
      const result = await statement.all<T>()
      return result.results ?? []
    },
    get: async <T>(sql: string, params: SqlParam[] = []) => {
      const statement = params.length > 0 ? database.prepare(sql).bind(...params) : database.prepare(sql)
      const row = await statement.first<T>()
      return row ?? undefined
    },
    run: async (sql, params = []) => {
      const statement = params.length > 0 ? database.prepare(sql).bind(...params) : database.prepare(sql)
      await statement.run()
    },
  }
}
