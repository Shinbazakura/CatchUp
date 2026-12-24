import cors from 'cors'
import express from 'express'
import fs from 'fs'
import path from 'path'
import { getConfig } from './config/env.js'
import { requireMcpAuth } from './middleware/mcpAuth.js'
import apiRouter from './routes/index.js'
import { handleMcpMethodNotAllowed, handleMcpPost } from './services/mcpService.js'

export function createApp() {
  const config = getConfig()
  const app = express()

  app.use(
    cors({
      origin: config.clientOrigin === '*' ? true : config.clientOrigin.split(',').map((s) => s.trim()),
      credentials: false,
    }),
  )

  // Allow up to 16 MB on /mcp for base64 receipt image submissions (10 MB raw ~ 13.4 MB base64)
  app.use('/mcp', express.json({ limit: '16mb' }))
  app.use(express.json({ limit: '2mb' }))

  app.use('/api', apiRouter)

  // Stateless Streamable HTTP MCP server endpoint (v2: read + scoped human-in-the-loop drafts)
  app.post('/mcp', requireMcpAuth, handleMcpPost)
  app.get('/mcp', requireMcpAuth, handleMcpMethodNotAllowed)
  app.delete('/mcp', requireMcpAuth, handleMcpMethodNotAllowed)

  // Serve built React frontend in single-container production mode
  const indexHtml = path.join(config.clientDistDir, 'index.html')
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDistDir))
    app.get('/{*splat}', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/mcp')) {
        return next()
      }
      return res.sendFile(indexHtml)
    })
  }

  // Fallback 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' })
  })

  // Centralized error handler
  app.use((err, _req, res, _next) => {
    console.error('Unhandled server error:', err)
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ error: 'Invalid JSON request body' })
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload too large' })
    }
    return res.status(500).json({ error: 'Internal server error' })
  })

  return app
}
