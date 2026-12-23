import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { getConfig } from '../config/env.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'

function createMcpServerForUser(user) {
  const config = getConfig()
  const server = new McpServer({
    name: 'catchup-mcp',
    version: '1.0.0',
  })

  server.tool(
    'list_wallets',
    'List all wallets for the authenticated user with computed net balance (income minus expense) and transaction count.',
    {},
    async () => {
      const wallets = walletModel.listByUser(user.id)
      const totalBalance = wallets.reduce((acc, w) => acc + Number(w.balance || 0), 0)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                currency: config.currency,
                locale: config.locale,
                total_balance: totalBalance,
                wallets,
              },
              null,
              2,
            ),
          },
        ],
      }
    },
  )

  server.tool(
    'list_transactions',
    'List logged transactions (newest first) with optional filtering by wallet, category, type, date range, and note/category keyword search.',
    {
      wallet_id: z.string().optional().describe('Filter by wallet UUID'),
      category: z.string().optional().describe('Filter by category name (case-insensitive)'),
      type: z.enum(['expense', 'income']).optional().describe('Filter by transaction type'),
      date_from: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Start date inclusive (YYYY-MM-DD)'),
      date_to: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('End date inclusive (YYYY-MM-DD)'),
      search: z.string().optional().describe('Keyword search against transaction note or category'),
      limit: z.number().int().min(1).max(100).optional().describe('Max results (default 25, max 100)'),
      offset: z.number().int().min(0).optional().describe('Pagination offset (default 0)'),
    },
    async (args) => {
      const result = transactionModel.listByUser(user.id, args)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                currency: config.currency,
                ...result,
              },
              null,
              2,
            ),
          },
        ],
      }
    },
  )

  server.tool(
    'get_transaction',
    'Fetch detailed information for a single transaction by its UUID.',
    {
      id: z.string().min(1).describe('Transaction UUID'),
    },
    async ({ id }) => {
      const tx = transactionModel.findByIdForUser(id, user.id)
      if (!tx) {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: 'Transaction not found' }) }],
        }
      }
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ currency: config.currency, transaction: tx }, null, 2),
          },
        ],
      }
    },
  )

  server.tool(
    'get_summary',
    'Get aggregated income, expense, net total, and breakdowns grouped by category and wallet for an optional date range or wallet.',
    {
      wallet_id: z.string().optional().describe('Optional wallet UUID to scope the summary'),
      date_from: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Start date inclusive (YYYY-MM-DD)'),
      date_to: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('End date inclusive (YYYY-MM-DD)'),
    },
    async (args) => {
      const summary = transactionModel.getSummaryByUser(user.id, args)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                currency: config.currency,
                locale: config.locale,
                filters: args,
                ...summary,
              },
              null,
              2,
            ),
          },
        ],
      }
    },
  )

  return server
}

export async function handleMcpPost(req, res) {
  const server = createMcpServerForUser(req.user)
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  })

  res.on('close', () => {
    transport.close().catch(() => {})
    server.close().catch(() => {})
  })

  try {
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  } catch (err) {
    console.error('MCP request error:', err)
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      })
    }
  }
}

export function handleMcpMethodNotAllowed(_req, res) {
  res.status(405).json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed. Use stateless POST /mcp.' },
    id: null,
  })
}
