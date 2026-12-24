import { Router } from 'express'
import * as walletController from '../controllers/walletController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', walletController.listWallets)
router.post('/', walletController.createWallet)
router.patch('/:id', walletController.updateWallet)
router.post('/:id/reconcile', walletController.reconcileWallet)
router.delete('/:id', walletController.deleteWallet)

export default router
