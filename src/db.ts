export type SqlParam = string | number | null

export interface Db {
  exec(sql: string): Promise<void>
  all<T>(sql: string, params?: SqlParam[]): Promise<T[]>
  get<T>(sql: string, params?: SqlParam[]): Promise<T | undefined>
  run(sql: string, params?: SqlParam[]): Promise<void>
}
