import jwt from 'jsonwebtoken'
import { getConfig } from '../config/env.js'
import * as userModel from '../models/userModel.js'

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || ''
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' })
  }

  const token = header.slice(7).trim()
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' })
  }

  try {
    const { jwtSecret } = getConfig()
    const payload = jwt.verify(token, jwtSecret)
    const user = await userModel.findById(payload.sub)
    if (!user) {
      return res.status(401).json({ error: 'Invalid session' })
    }
    req.user = user
    return next()
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' })
  }
}
