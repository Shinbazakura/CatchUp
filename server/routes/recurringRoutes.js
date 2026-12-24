import { Router } from 'express'
import * as recurringController from '../controllers/recurringController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', recurringController.listRules)
router.post('/', recurringController.createRule)
router.patch('/:id', recurringController.updateRule)
router.delete('/:id', recurringController.deleteRule)
router.post('/:id/run-now', recurringController.runRuleNow)

export default router
