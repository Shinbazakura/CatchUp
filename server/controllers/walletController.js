import * as walletModel from '../models/walletModel.js'

export function listWallets(req, res) {
  const wallets = walletModel.listByUser(req.user.id)
  return res.json({ wallets })
}

export function createWallet(req, res) {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
  if (!label) {
    return res.status(400).json({ error: 'Wallet label is required' })
  }
  if (label.length > 60) {
    return res.status(400).json({ error: 'Wallet label must be 60 characters or fewer' })
  }

  const duplicate = walletModel.findByLabelForUser(label, req.user.id)
  if (duplicate) {
    return res.status(409).json({ error: `A wallet named "${duplicate.label}" already exists` })
  }

  const wallet = walletModel.createWallet({ userId: req.user.id, label })
  return res.status(201).json({ wallet })
}

export function renameWallet(req, res) {
  const { id } = req.params
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
  if (!label) {
    return res.status(400).json({ error: 'Wallet label is required' })
  }
  if (label.length > 60) {
    return res.status(400).json({ error: 'Wallet label must be 60 characters or fewer' })
  }

  const existing = walletModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Wallet not found' })
  }

  const duplicate = walletModel.findByLabelForUser(label, req.user.id, id)
  if (duplicate) {
    return res.status(409).json({ error: `A wallet named "${duplicate.label}" already exists` })
  }

  const wallet = walletModel.renameWallet(id, req.user.id, label)
  return res.json({ wallet })
}

export function deleteWallet(req, res) {
  const { id } = req.params
  const existing = walletModel.findByIdForUser(id, req.user.id)
  if (!existing) {
    return res.status(404).json({ error: 'Wallet not found' })
  }

  if (existing.transaction_count > 0) {
    const noun = existing.transaction_count === 1 ? 'transaction' : 'transactions'
    return res.status(409).json({
      error: `Cannot delete "${existing.label}" because it still has ${existing.transaction_count} ${noun}. Move or delete those transactions first.`,
      transaction_count: existing.transaction_count,
    })
  }

  walletModel.deleteWallet(id, req.user.id)
  return res.json({ deleted: true, id })
}
