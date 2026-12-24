import { Router } from 'express'
import * as photoController from '../controllers/photoController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', photoController.listInbox)
router.post('/:id/confirm', photoController.confirmInboxItem)
router.post('/:id/discard', photoController.discardInboxItem)
router.post('/:id/retry', photoController.retryInboxItem)

export default router
