import { Router } from 'express'
import { pingDB } from '../config/db.js'
import * as backupController from '../controllers/backupController.js'
import * as configController from '../controllers/configController.js'
import * as photoController from '../controllers/photoController.js'
import { requireAuth } from '../middleware/auth.js'
import analyticsRoutes from './analyticsRoutes.js'
import authRoutes from './authRoutes.js'
import budgetRoutes from './budgetRoutes.js'
import inboxRoutes from './inboxRoutes.js'
import photoRoutes from './photoRoutes.js'
import recurringRoutes from './recurringRoutes.js'
import tokenRoutes from './tokenRoutes.js'
import transactionRoutes from './transactionRoutes.js'
import walletRoutes from './walletRoutes.js'

const router = Router()

router.get('/health', async (_req, res) => {
  const db = await pingDB()
  if (!db.connected) {
    return res.status(503).json({
      status: 'degraded',
      db: { client: db.client, connected: false },
    })
  }
  return res.json({
    status: 'ok',
    db: { client: db.client, connected: true },
  })
})

router.get('/config', configController.getPublicConfig)
router.use('/auth', authRoutes)
router.use('/wallets', walletRoutes)
router.use('/transactions', transactionRoutes)
router.use('/photos', photoRoutes)
router.use('/inbox', inboxRoutes)
router.use('/analytics', analyticsRoutes)
router.use('/budgets', budgetRoutes)
router.use('/recurring', recurringRoutes)
router.use('/tokens', tokenRoutes)

// Backup & Portable Restore
router.get('/backup/db', requireAuth, backupController.downloadDbBackup)
router.get('/backup/export', requireAuth, backupController.exportPortableBackup)
router.post(
  '/backup/restore/preview',
  requireAuth,
  backupController.uploadBackupFile,
  backupController.previewRestore,
)
router.post(
  '/backup/restore',
  requireAuth,
  backupController.uploadBackupFile,
  backupController.applyRestore,
)

router.get('/uploads/:filename', requireAuth, photoController.serveUploadedImage)

export default router
