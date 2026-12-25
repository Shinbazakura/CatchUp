import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SERVER_ROOT = path.resolve(__dirname, '..')

export function normalizeDbClient(rawClient, databaseUrl = '') {
  const cleaned = String(rawClient || '').trim().toLowerCase()
  if (cleaned) {
    if (cleaned === 'sqlite' || cleaned === 'sqlite3' || cleaned === 'better-sqlite3') {
      return 'sqlite'
    }
    if (cleaned === 'postgres' || cleaned === 'postgresql' || cleaned === 'pg') {
      return 'postgres'
    }
    if (cleaned === 'mysql' || cleaned === 'mysql2' || cleaned === 'mariadb') {
      return 'mysql'
    }
    throw new Error(
      `Unsupported DB_CLIENT "${rawClient}". Expected one of: sqlite, postgres, mysql.`,
    )
  }

  const url = String(databaseUrl || '').trim().toLowerCase()
  if (url.startsWith('postgres://') || url.startsWith('postgresql://')) {
    return 'postgres'
  }
  if (url.startsWith('mysql://') || url.startsWith('mariadb://')) {
    return 'mysql'
  }
  return 'sqlite'
}

export function parseSqlitePath(databaseUrl, fallbackPath) {
  const raw = String(databaseUrl || '').trim()
  if (!raw) return fallbackPath
  if (raw === ':memory:' || raw === 'sqlite://:memory:') return ':memory:'
  if (raw.startsWith('sqlite:///')) return raw.slice('sqlite://'.length)
  if (raw.startsWith('sqlite://')) return raw.slice('sqlite://'.length)
  if (raw.startsWith('file:')) return raw.slice('file:'.length)
  return raw
}

export function resolveDbConfig(overrides = {}) {
  const databaseUrl =
    overrides.databaseUrl !== undefined
      ? overrides.databaseUrl
      : (process.env.DATABASE_URL || '').trim()

  const rawClient =
    overrides.client !== undefined ? overrides.client : (process.env.DB_CLIENT || '').trim()

  const dbClient = normalizeDbClient(rawClient, databaseUrl)

  const defaultSqlitePath = path.join(SERVER_ROOT, 'data', 'catchup.db')
  const dbPath =
    overrides.dbPath ||
    (dbClient === 'sqlite' && databaseUrl
      ? parseSqlitePath(databaseUrl, defaultSqlitePath)
      : process.env.DB_PATH || defaultSqlitePath)

  const dbHost = (overrides.host ?? process.env.DB_HOST ?? '').trim()
  const dbPort = Number(overrides.port ?? process.env.DB_PORT) || (dbClient === 'postgres' ? 5432 : 3306)
  const dbUser = (overrides.user ?? process.env.DB_USER ?? '').trim()
  const dbPassword = overrides.password ?? process.env.DB_PASSWORD ?? ''
  const dbName = (overrides.database ?? process.env.DB_NAME ?? '').trim()
  const rawSsl = String(overrides.ssl ?? process.env.DB_SSL ?? 'false').trim().toLowerCase()
  const dbSsl = rawSsl === 'true' || rawSsl === '1' || rawSsl === 'require'
  const dbSslRejectUnauthorized =
    String(process.env.DB_SSL_REJECT_UNAUTHORIZED ?? 'false').trim().toLowerCase() === 'true'

  const poolMin = Math.max(0, Number(overrides.poolMin ?? process.env.DB_POOL_MIN) || (dbClient === 'sqlite' ? 1 : 2))
  const poolMax = Math.max(1, Number(overrides.poolMax ?? process.env.DB_POOL_MAX) || (dbClient === 'sqlite' ? 1 : 10))

  if (dbClient !== 'sqlite' && !databaseUrl && (!dbHost || !dbName)) {
    throw new Error(
      `Incomplete ${dbClient} configuration: provide DATABASE_URL or both DB_HOST and DB_NAME.`,
    )
  }

  return {
    dbClient,
    databaseUrl,
    dbPath,
    dbHost,
    dbPort,
    dbUser,
    dbPassword,
    dbName,
    dbSsl,
    dbSslRejectUnauthorized,
    poolMin,
    poolMax,
  }
}

export function getConfig() {
  const currency = (process.env.APP_CURRENCY || 'IDR').trim().toUpperCase()
  const locale = (process.env.APP_LOCALE || (currency === 'IDR' ? 'id-ID' : 'en-US')).trim()
  const allowRegistration = String(process.env.ALLOW_REGISTRATION ?? 'true').toLowerCase() !== 'false'
  const llmApiKey = (process.env.LLM_API_KEY || '').trim()
  const llmMock = String(process.env.LLM_MOCK || 'false').toLowerCase() === 'true'
  const db = resolveDbConfig()

  return {
    port: Number(process.env.PORT) || 5000,
    nodeEnv: process.env.NODE_ENV || 'development',
    jwtSecret: process.env.JWT_SECRET || 'catchup-dev-secret-change-in-production',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    dbClient: db.dbClient,
    dbPath: db.dbPath,
    db,
    uploadsDir: process.env.UPLOADS_DIR || path.join(SERVER_ROOT, 'uploads'),
    clientDistDir: process.env.CLIENT_DIST_DIR || path.resolve(SERVER_ROOT, '..', 'client', 'dist'),
    clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
    appPublicUrl: (process.env.APP_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
    currency,
    locale,
    allowRegistration,
    llmBaseUrl: (process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
    llmApiKey,
    llmModel: (process.env.LLM_MODEL || 'gpt-4o-mini').trim(),
    llmMock,
    llmConfigured: Boolean(llmApiKey) || llmMock,
    llmTimeoutMs: Number(process.env.LLM_TIMEOUT_MS) || 45000,
    llmConcurrency: Math.max(1, Number(process.env.LLM_CONCURRENCY) || 2),
    llmLeaseTimeoutMs: Math.max(30000, Number(process.env.LLM_LEASE_TIMEOUT_MS) || 5 * 60 * 1000),
    nudgeWebhookUrl: (process.env.BACKLOG_NUDGE_WEBHOOK_URL || '').trim(),
    nudgeStaleHours: Math.max(1, Number(process.env.BACKLOG_NUDGE_STALE_HOURS) || 24),
    nudgeCooldownHours: Math.max(1, Number(process.env.BACKLOG_NUDGE_COOLDOWN_HOURS) || 24),
  }
}
