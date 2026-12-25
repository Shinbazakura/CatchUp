import dotenv from 'dotenv'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { createApp } from './app.js'
import { closeDB, getDbClient, initDB } from './config/db.js'
import { getConfig } from './config/env.js'
import { recoverStuckProcessing } from './models/reviewInboxModel.js'
import { waitForIdle } from './services/backlogWorker.js'
import { startScheduler, stopScheduler } from './services/schedulerService.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// Load server/.env first, then fallback to repo root .env
dotenv.config({ path: path.join(__dirname, '.env') })
dotenv.config({ path: path.resolve(__dirname, '..', '.env') })

async function start() {
  const config = getConfig()

  if (
    config.nodeEnv === 'production' &&
    config.jwtSecret === 'catchup-dev-secret-change-in-production'
  ) {
    console.warn('[CatchUp] WARNING: Using default JWT_SECRET in production. Set JWT_SECRET env var!')
  }

  fs.mkdirSync(config.uploadsDir, { recursive: true })
  await initDB()

  const recovered = await recoverStuckProcessing()
  if (recovered > 0) {
    console.log(`[CatchUp] Recovered ${recovered} interrupted inbox photo(s) to failed state`)
  }

  startScheduler()

  const app = createApp()
  const server = app.listen(config.port, () => {
    console.log(
      `[CatchUp] Server v3 (${getDbClient()}) listening on http://localhost:${config.port}`,
    )
  })

  let shuttingDown = false
  const shutdown = async (signal) => {
    if (shuttingDown) return
    shuttingDown = true
    console.log(`[CatchUp] Received ${signal} — shutting down gracefully…`)
    stopScheduler()

    await new Promise((resolve) => {
      server.close(() => resolve())
      setTimeout(resolve, 5000).unref()
    })

    await Promise.race([waitForIdle(), new Promise((resolve) => setTimeout(resolve, 3000))])
    await closeDB()
    process.exit(0)
  }

  process.on('SIGTERM', () => void shutdown('SIGTERM'))
  process.on('SIGINT', () => void shutdown('SIGINT'))
}

start().catch((err) => {
  console.error('[CatchUp] Fatal startup error:', err)
  process.exit(1)
})
