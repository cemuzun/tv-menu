import { DatabaseSync } from 'node:sqlite'
import type { Db, SqlParam } from './db.js'

export function openNodeDb(filename: string): Db {
  const database = new DatabaseSync(filename)
  database.exec('PRAGMA foreign_keys = ON')
  if (filename !== ':memory:') {
    database.exec('PRAGMA journal_mode = WAL')
  }
  return {
    exec: async (sql) => {
      database.exec(sql)
    },
    all: async <T>(sql: string, params: SqlParam[] = []) => {
      return database.prepare(sql).all(...params) as T[]
    },
    get: async <T>(sql: string, params: SqlParam[] = []) => {
      const row = database.prepare(sql).get(...params)
      if (row === undefined || row === null) return undefined
      return row as T
    },
    run: async (sql, params = []) => {
      database.prepare(sql).run(...params)
    },
  }
}
