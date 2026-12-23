import { Router } from 'express'
import * as photoController from '../controllers/photoController.js'
import { requireAuth } from '../middleware/auth.js'
import { uploadReceiptPhotos } from '../middleware/upload.js'

const router = Router()

router.use(requireAuth)
router.post('/', uploadReceiptPhotos, photoController.uploadPhotos)
router.get('/backlog', photoController.listBacklog)
router.post('/backlog/:id/confirm', photoController.confirmBacklogItem)
router.post('/backlog/:id/discard', photoController.discardBacklogItem)
router.post('/backlog/:id/retry', photoController.retryBacklogItem)

export default router
