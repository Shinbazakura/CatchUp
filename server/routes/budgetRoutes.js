import { Router } from 'express'
import * as budgetController from '../controllers/budgetController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', budgetController.listBudgets)
router.put('/', budgetController.upsertBudget)
router.delete('/:id', budgetController.deleteBudget)

export default router
