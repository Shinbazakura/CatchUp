import * as apiTokenModel from '../models/apiTokenModel.js'

export function listTokens(req, res) {
  const tokens = apiTokenModel.listByUser(req.user.id)
  return res.json({ tokens })
}

export function createToken(req, res) {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
  if (!label) {
    return res.status(400).json({ error: 'Token label is required' })
  }
  if (label.length > 60) {
    return res.status(400).json({ error: 'Token label must be 60 characters or fewer' })
  }

  const { token, rawToken } = apiTokenModel.createToken({ userId: req.user.id, label })
  return res.status(201).json({ token, raw_token: rawToken })
}

export function revokeToken(req, res) {
  const deleted = apiTokenModel.revokeToken(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'API token not found' })
  }
  return res.json({ deleted: true, id: req.params.id })
}
