import { Router } from 'express'
import * as configController from '../controllers/configController.js'
import * as photoController from '../controllers/photoController.js'
import { requireAuth } from '../middleware/auth.js'
import authRoutes from './authRoutes.js'
import photoRoutes from './photoRoutes.js'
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
router.use('/tokens', tokenRoutes)
router.get('/uploads/:filename', requireAuth, photoController.serveUploadedImage)

export default router
