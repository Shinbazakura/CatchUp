import fs from 'fs'
import knexLib from 'knex'
import path from 'path'
import { resolveDbConfig } from './env.js'
import { runMigrations } from './migrations.js'

let knexInstance = null
let activeClient = 'sqlite'
let activeSqlitePath = null

export function nowIso() {
  return new Date().toISOString()
}

export function buildKnexConfig(dbCfg) {
  if (dbCfg.dbClient === 'sqlite') {
    if (dbCfg.dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbCfg.dbPath), { recursive: true })
    }
    return {
      client: 'better-sqlite3',
      connection: {
        filename: dbCfg.dbPath,
      },
      useNullAsDefault: true,
      pool: {
        min: 1,
        max: 1,
        afterCreate(conn, done) {
          try {
            conn.pragma('journal_mode = WAL')
            conn.pragma('foreign_keys = ON')
            done(null, conn)
          } catch (err) {
            done(err, conn)
          }
        },
      },
    }
  }

  if (dbCfg.dbClient === 'postgres') {
    const ssl = dbCfg.dbSsl ? { rejectUnauthorized: dbCfg.dbSslRejectUnauthorized } : false
    const connection = dbCfg.databaseUrl
      ? { connectionString: dbCfg.databaseUrl, ssl }
      : {
          host: dbCfg.dbHost,
          port: dbCfg.dbPort,
          user: dbCfg.dbUser,
          password: dbCfg.dbPassword,
          database: dbCfg.dbName,
          ssl,
        }
    return {
      client: 'pg',
      connection,
      pool: {
        min: dbCfg.poolMin,
        max: dbCfg.poolMax,
      },
    }
  }

  if (dbCfg.dbClient === 'mysql') {
    const ssl = dbCfg.dbSsl ? { rejectUnauthorized: dbCfg.dbSslRejectUnauthorized } : undefined
    const connection = dbCfg.databaseUrl
      ? {
          uri: dbCfg.databaseUrl,
          decimalNumbers: true,
          timezone: 'Z',
          ssl,
        }
      : {
          host: dbCfg.dbHost,
          port: dbCfg.dbPort,
          user: dbCfg.dbUser,
          password: dbCfg.dbPassword,
          database: dbCfg.dbName,
          decimalNumbers: true,
          timezone: 'Z',
          ssl,
        }
    return {
      client: 'mysql2',
      connection,
      pool: {
        min: dbCfg.poolMin,
        max: dbCfg.poolMax,
      },
    }
  }

  throw new Error(`Unsupported database client: ${dbCfg.dbClient}`)
}

export function createKnexInstance(overrides = {}) {
  const dbCfg = resolveDbConfig(overrides)
  const knexConfig = buildKnexConfig(dbCfg)
  return {
    knex: knexLib(knexConfig),
    dbCfg,
  }
}

export function getDB() {
  if (!knexInstance) {
    throw new Error('Database not initialized. Call await initDB() first.')
  }
  return knexInstance
}

export function getDbClient() {
  return activeClient
}

export function getSqliteFilename() {
  return activeClient === 'sqlite' ? activeSqlitePath : null
}

export async function closeDB() {
  if (knexInstance) {
    const toDestroy = knexInstance
    knexInstance = null
    activeSqlitePath = null
    await toDestroy.destroy()
  }
}

export async function pingDB() {
  if (!knexInstance) {
    return { connected: false, client: activeClient, error: 'Database not initialized' }
  }
  try {
    await knexInstance.raw('SELECT 1')
    return { connected: true, client: activeClient }
  } catch (err) {
    return { connected: false, client: activeClient, error: err?.message || 'DB ping failed' }
  }
}

export async function initDB(customArg) {
  await closeDB()

  const overrides =
    typeof customArg === 'string' ? { client: 'sqlite', dbPath: customArg } : customArg || {}

  const { knex, dbCfg } = createKnexInstance(overrides)

  try {
    await runMigrations(knex)
    knexInstance = knex
    activeClient = dbCfg.dbClient
    activeSqlitePath = dbCfg.dbClient === 'sqlite' ? dbCfg.dbPath : null
    return knex
  } catch (err) {
    await knex.destroy().catch(() => {})
    throw err
  }
}
