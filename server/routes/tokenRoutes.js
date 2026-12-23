import { Router } from 'express'
import * as tokenController from '../controllers/tokenController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', tokenController.listTokens)
router.post('/', tokenController.createToken)
router.delete('/:id', tokenController.revokeToken)

export default router
