import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const SERVER_ROOT = path.resolve(__dirname, '..')

export function getConfig() {
  const currency = (process.env.APP_CURRENCY || 'IDR').trim().toUpperCase()
  const locale = (process.env.APP_LOCALE || (currency === 'IDR' ? 'id-ID' : 'en-US')).trim()
  const allowRegistration = String(process.env.ALLOW_REGISTRATION ?? 'true').toLowerCase() !== 'false'
  const llmApiKey = (process.env.LLM_API_KEY || '').trim()
  const llmMock = String(process.env.LLM_MOCK || 'false').toLowerCase() === 'true'

  return {
    port: Number(process.env.PORT) || 5000,
    nodeEnv: process.env.NODE_ENV || 'development',
    jwtSecret: process.env.JWT_SECRET || 'catchup-dev-secret-change-in-production',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
    dbPath: process.env.DB_PATH || path.join(SERVER_ROOT, 'data', 'catchup.db'),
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
    nudgeWebhookUrl: (process.env.BACKLOG_NUDGE_WEBHOOK_URL || '').trim(),
    nudgeStaleHours: Math.max(1, Number(process.env.BACKLOG_NUDGE_STALE_HOURS) || 24),
    nudgeCooldownHours: Math.max(1, Number(process.env.BACKLOG_NUDGE_COOLDOWN_HOURS) || 24),
  }
}
