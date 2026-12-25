import { TOKEN_SCOPES } from '../config/constants.js'
import * as apiTokenModel from '../models/apiTokenModel.js'

export async function listTokens(req, res) {
  const tokens = await apiTokenModel.listByUser(req.user.id)
  return res.json({ tokens })
}

export async function createToken(req, res) {
  const label = typeof req.body?.label === 'string' ? req.body.label.trim() : ''
  if (!label) {
    return res.status(400).json({ error: 'Token label is required' })
  }
  if (label.length > 60) {
    return res.status(400).json({ error: 'Token label must be 60 characters or fewer' })
  }

  const rawScope =
    typeof req.body?.scope === 'string' ? req.body.scope.trim().toLowerCase() : 'read_only'
  if (!TOKEN_SCOPES.includes(rawScope)) {
    return res.status(400).json({ error: 'Token scope must be "read_only" or "read_and_draft"' })
  }

  const { token, rawToken } = await apiTokenModel.createToken({
    userId: req.user.id,
    label,
    scope: rawScope,
  })
  return res.status(201).json({ token, raw_token: rawToken })
}

export async function revokeToken(req, res) {
  const deleted = await apiTokenModel.revokeToken(req.params.id, req.user.id)
  if (!deleted) {
    return res.status(404).json({ error: 'API token not found' })
  }
  return res.json({ deleted: true, id: req.params.id })
}
