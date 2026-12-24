import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createApp } from './app.js'
import { initDB } from './config/db.js'
import { getConfig } from './config/env.js'
import { recoverStuckProcessing } from './models/reviewInboxModel.js'
import { startScheduler } from './services/schedulerService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Load server/.env first, then fallback to repo root .env
dotenv.config({ path: path.join(__dirname, '.env') })
dotenv.config({ path: path.resolve(__dirname, '..', '.env') })

const config = getConfig()

if (
  config.nodeEnv === 'production' &&
  config.jwtSecret === 'catchup-dev-secret-change-in-production'
) {
  console.warn('[CatchUp] WARNING: Using default JWT_SECRET in production. Set JWT_SECRET env var!')
}

fs.mkdirSync(config.uploadsDir, { recursive: true })
initDB(config.dbPath)

const recovered = recoverStuckProcessing()
if (recovered > 0) {
  console.log(`[CatchUp] Recovered ${recovered} interrupted inbox photo(s) to failed state`)
}

startScheduler()

const app = createApp()

app.listen(config.port, () => {
  console.log(`[CatchUp] Server v2 listening on http://localhost:${config.port}`)
})
