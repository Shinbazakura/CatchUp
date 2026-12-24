import { Router } from 'express'
import * as transactionController from '../controllers/transactionController.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()

router.use(requireAuth)
router.get('/', transactionController.listTransactions)
router.get('/categories', transactionController.listCategories)
router.get('/export', transactionController.exportTransactionsCsv)
router.get('/:id', transactionController.getTransaction)
router.post('/', transactionController.createTransaction)
router.patch('/:id', transactionController.updateTransaction)
router.delete('/:id', transactionController.deleteTransaction)

export default router
