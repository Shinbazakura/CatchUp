import { Router } from 'express'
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

router.get('/health', (_req, res) => {
  res.json({ status: 'ok' })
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
router.get('/backup/db', requireAuth, backupController.downloadDbBackup)
router.get('/uploads/:filename', requireAuth, photoController.serveUploadedImage)

export default router
