import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { getConfig } from '../config/env.js'
import * as userModel from '../models/userModel.js'

function signUserToken(user) {
  const { jwtSecret, jwtExpiresIn } = getConfig()
  return jwt.sign({ sub: user.id, username: user.username }, jwtSecret, {
    expiresIn: jwtExpiresIn,
  })
}

export async function register(req, res) {
  const { allowRegistration } = getConfig()
  if (!allowRegistration) {
    return res.status(403).json({ error: 'New account registration is disabled on this server' })
  }

  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''

  if (rawUsername.length < 3 || rawUsername.length > 40) {
    return res.status(400).json({ error: 'Username must be between 3 and 40 characters' })
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(rawUsername)) {
    return res
      .status(400)
      .json({ error: 'Username may only contain letters, numbers, dots, underscores, and hyphens' })
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters' })
  }

  const existing = await userModel.findByUsername(rawUsername)
  if (existing) {
    return res.status(409).json({ error: 'Username is already taken' })
  }

  const passwordHash = await bcrypt.hash(password, 10)
  const user = await userModel.createUser({ username: rawUsername, passwordHash })
  const token = signUserToken(user)

  return res.status(201).json({ token, user })
}

export async function login(req, res) {
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : ''
  const password = typeof req.body?.password === 'string' ? req.body.password : ''

  if (!rawUsername || !password) {
    return res.status(400).json({ error: 'Username and password are required' })
  }

  const record = await userModel.findByUsername(rawUsername)
  if (!record) {
    return res.status(401).json({ error: 'Invalid username or password' })
  }

  const valid = await bcrypt.compare(password, record.password_hash)
  if (!valid) {
    return res.status(401).json({ error: 'Invalid username or password' })
  }

  const user = {
    id: record.id,
    username: record.username,
    created_at: record.created_at,
  }
  const token = signUserToken(user)
  return res.json({ token, user })
}

export function me(req, res) {
  return res.json({ user: req.user })
}
