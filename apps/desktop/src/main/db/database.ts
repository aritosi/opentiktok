import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'

import { AppError } from '../../shared/errors'
import { MIGRATIONS } from './migrations'

export class Db {
  readonly raw: DatabaseSync
  readOnly = false
  version = 0
  lastError: string | null = null

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
    this.raw = new DatabaseSync(path)
    try {
      this.raw.exec('PRAGMA journal_mode = WAL;')
      this.raw.exec('PRAGMA foreign_keys = ON;')
      this.raw.exec('PRAGMA busy_timeout = 5000;')
      this.raw.exec('PRAGMA synchronous = NORMAL;')
    } catch (error) {
      this.lastError = String(error)
    }
    this.migrate()
  }

  private migrate(): void {
    const row = this.raw.prepare('PRAGMA user_version').get() as { user_version?: number } | undefined
    this.version = Number(row?.user_version ?? 0)
    for (const migration of MIGRATIONS) {
      if (migration.version <= this.version) continue
      try {
        this.raw.exec('BEGIN IMMEDIATE')
        this.raw.exec(migration.sql)
        this.raw.exec(`PRAGMA user_version = ${migration.version}`)
        this.raw.exec('COMMIT')
        this.version = migration.version
      } catch (error) {
        try {
          this.raw.exec('ROLLBACK')
        } catch {
          // ignore
        }
        this.readOnly = true
        this.lastError = `迁移 ${migration.name} 失败：${error instanceof Error ? error.message : String(error)}`
        break
      }
    }
  }

  transaction<T>(fn: () => T): T {
    if (this.readOnly) throw new AppError('DB_READ_ONLY')
    this.raw.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      this.raw.exec('COMMIT')
      return result
    } catch (error) {
      try {
        this.raw.exec('ROLLBACK')
      } catch {
        // ignore
      }
      throw error
    }
  }

  exec(sql: string): void {
    this.raw.exec(sql)
  }

  prepare(sql: string): StatementSync {
    return this.raw.prepare(sql)
  }

  close(): void {
    try {
      this.raw.close()
    } catch {
      // ignore
    }
  }
}

export function openDatabase(path: string): Db {
  return new Db(path)
}
