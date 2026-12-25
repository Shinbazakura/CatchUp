import * as apiTokenModel from '../models/apiTokenModel.js'

export async function requireMcpAuth(req, res, next) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: Bearer API token required' },
      id: null,
    })
  }

  const rawToken = header.slice(7).trim()
  const match = await apiTokenModel.findUserByRawToken(rawToken)
  if (!match) {
    return res.status(401).json({
      jsonrpc: '2.0',
      error: { code: -32001, message: 'Unauthorized: invalid or revoked API token' },
      id: null,
    })
  }

  req.user = match.user
  req.apiTokenId = match.tokenId
  req.apiTokenLabel = match.tokenLabel
  req.apiTokenScope = match.scope || 'read_only'
  return next()
}
