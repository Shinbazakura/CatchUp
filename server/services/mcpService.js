import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { getConfig } from '../config/env.js'
import * as budgetModel from '../models/budgetModel.js'
import * as recurringRuleModel from '../models/recurringRuleModel.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import * as transactionModel from '../models/transactionModel.js'
import * as walletModel from '../models/walletModel.js'
import { enqueueBacklogItem } from './backlogWorker.js'
import { saveBase64Image } from './fileService.js'
import { getTodayDateString, processDueRecurringRules } from './schedulerService.js'

function requireDraftScope(scope) {
  if (scope !== 'read_and_draft') {
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            error:
              'Forbidden: this API token has read_only scope. Create a token with read_and_draft scope in CatchUp Settings to submit Review Inbox drafts.',
          }),
        },
      ],
    }
  }
  return null
}

function createMcpServerForUser(user, { scope = 'read_only', tokenLabel = 'MCP Agent' } = {}) {
  const config = getConfig()
  const server = new McpServer({
    name: 'catchup-mcp',
    version: '3.0.0',
  })

  server.tool(
    'list_wallets',
    'List all wallets for the authenticated user with opening balance, accurate computed balance (including transfers & fees), and transaction count.',
    {},
    async () => {
      await processDueRecurringRules({ userId: user.id })
      const wallets = await walletModel.listByUser(user.id)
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
    'List logged transactions (newest first) including expenses, incomes, and wallet-to-wallet transfers, with optional filtering.',
    {
      wallet_id: z
        .string()
        .optional()
        .describe('Filter by wallet UUID (matches source OR destination wallet for transfers)'),
      category: z.string().optional().describe('Filter by category name (case-insensitive)'),
      type: z
        .enum(['expense', 'income', 'transfer'])
        .optional()
        .describe('Filter by transaction type'),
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
      include_adjustments: z
        .boolean()
        .optional()
        .describe('Include balance reconciliation adjustments (default true)'),
      search: z.string().optional().describe('Keyword search against transaction note or category'),
      limit: z.number().int().min(1).max(100).optional().describe('Max results (default 25, max 100)'),
      offset: z.number().int().min(0).optional().describe('Pagination offset (default 0)'),
    },
    async (args) => {
      await processDueRecurringRules({ userId: user.id })
      const result = await transactionModel.listByUser(user.id, args)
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
    'Fetch detailed information for a single transaction (including transfer fields) by its UUID.',
    {
      id: z.string().min(1).describe('Transaction UUID'),
    },
    async ({ id }) => {
      const tx = await transactionModel.findByIdForUser(id, user.id)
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
    'Get aggregated income, expense (including transfer fees, excluding transfer principal), net cashflow, transfer volume, and breakdowns by category and wallet.',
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
      include_adjustments: z
        .boolean()
        .optional()
        .describe('Include balance reconciliation adjustments (default true)'),
    },
    async (args) => {
      await processDueRecurringRules({ userId: user.id })
      const summary = await transactionModel.getSummaryByUser(user.id, args)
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

  server.tool(
    'get_budget_status',
    'Get monthly budget limits and current spending utilization (ok / warning >= 80% / over >= 100%) for a month (YYYY-MM).',
    {
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional()
        .describe('Target month in YYYY-MM format (defaults to current month)'),
      include_adjustments: z
        .boolean()
        .optional()
        .describe('Include reconciliation adjustments in spent totals (default true)'),
    },
    async (args) => {
      await processDueRecurringRules({ userId: user.id })
      const status = await budgetModel.getBudgetStatusForMonth(user.id, args)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ currency: config.currency, ...status }, null, 2),
          },
        ],
      }
    },
  )

  server.tool(
    'list_recurring_rules',
    'List configured recurring/scheduled transaction rules, their cadences, execution modes (auto_log vs queue_inbox), and next run dates.',
    {},
    async () => {
      await processDueRecurringRules({ userId: user.id })
      const rules = await recurringRuleModel.listByUser(user.id)
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ currency: config.currency, rules }, null, 2),
          },
        ],
      }
    },
  )

  server.tool(
    'list_review_inbox',
    'List items in the user Review Inbox (photo receipts, agent drafts, and due recurring items).',
    {
      status: z
        .enum(['pending', 'confirmed', 'discarded', 'all'])
        .optional()
        .describe('Filter by status (default pending)'),
      source: z
        .enum(['photo', 'mcp_agent', 'recurring', 'all'])
        .optional()
        .describe('Filter by source (default all)'),
    },
    async (args) => {
      await processDueRecurringRules({ userId: user.id })
      const [items, pendingCount, oldestPending] = await Promise.all([
        reviewInboxModel.listByUser(user.id, {
          status: args.status || 'pending',
          source: args.source || 'all',
        }),
        reviewInboxModel.countPendingByUser(user.id),
        reviewInboxModel.getOldestPendingCreatedAt(user.id),
      ])
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                pending_count: pendingCount,
                oldest_pending_created_at: oldestPending,
                items,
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
    'submit_transaction_draft',
    'Submit an expense, income, or transfer draft into the user Review Inbox for human confirmation (requires read_and_draft token scope; never mutates balances directly).',
    {
      type: z.enum(['expense', 'income', 'transfer']).describe('Transaction type'),
      amount: z.number().positive().describe('Positive transaction amount'),
      transfer_fee: z
        .number()
        .min(0)
        .optional()
        .describe('Optional transfer fee when type is transfer (default 0)'),
      wallet_id: z.string().optional().describe('Optional source wallet UUID'),
      to_wallet_id: z
        .string()
        .optional()
        .describe('Optional destination wallet UUID (for transfers)'),
      category: z.string().max(60).optional().describe('Category name (defaults to Other or Transfer)'),
      note: z.string().max(500).optional().describe('Transaction note / merchant description'),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('Date YYYY-MM-DD (defaults to today)'),
      agent_note: z
        .string()
        .max(240)
        .optional()
        .describe('Context note explaining where this draft came from'),
    },
    async (args) => {
      const denied = requireDraftScope(scope)
      if (denied) return denied

      if (args.wallet_id && !(await walletModel.findByIdForUser(args.wallet_id, user.id))) {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: 'wallet_id not found' }) }],
        }
      }
      if (args.to_wallet_id && !(await walletModel.findByIdForUser(args.to_wallet_id, user.id))) {
        return {
          isError: true,
          content: [{ type: 'text', text: JSON.stringify({ error: 'to_wallet_id not found' }) }],
        }
      }
      if (args.type === 'transfer' && args.wallet_id && args.wallet_id === args.to_wallet_id) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: 'Source and destination wallets must be different' }),
            },
          ],
        }
      }

      const item = await reviewInboxModel.createInboxItem({
        userId: user.id,
        source: 'mcp_agent',
        imageUrl: null,
        llmResult: null,
        draftPayload: {
          wallet_id: args.wallet_id || null,
          to_wallet_id: args.type === 'transfer' ? args.to_wallet_id || null : null,
          type: args.type,
          amount: Math.round(args.amount * 100) / 100,
          transfer_fee:
            args.type === 'transfer' ? Math.round((args.transfer_fee || 0) * 100) / 100 : 0,
          category:
            args.type === 'transfer' ? 'Transfer' : (args.category || '').trim() || 'Other',
          note: args.note?.trim() || null,
          date: args.date || getTodayDateString(),
        },
        sourceMetadata: {
          token_label: tokenLabel,
          agent_note: args.agent_note?.trim() || null,
        },
      })

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                queued: true,
                message: 'Draft queued in Review Inbox awaiting user confirmation.',
                inbox_item: item,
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
    'submit_receipt_photo_draft',
    'Submit a base64-encoded receipt or bank-transfer screenshot image into the user Review Inbox and enqueue vision LLM extraction (requires read_and_draft token scope).',
    {
      image_base64: z.string().min(1).describe('Base64-encoded image bytes (or data:image/... URL)'),
      mime_type: z
        .string()
        .optional()
        .describe('MIME type (e.g. image/jpeg, image/png, image/webp) — optional if data URL'),
      filename: z.string().max(80).optional().describe('Optional original filename hint'),
      agent_note: z
        .string()
        .max(240)
        .optional()
        .describe('Optional context note from the agent (e.g. forwarded from Telegram)'),
    },
    async (args) => {
      const denied = requireDraftScope(scope)
      if (denied) return denied

      try {
        const saved = saveBase64Image({
          base64Data: args.image_base64,
          mimeType: args.mime_type,
          filenameHint: args.filename || '',
        })

        const item = await reviewInboxModel.createInboxItem({
          userId: user.id,
          source: 'mcp_agent',
          imageUrl: saved.imageUrl,
          llmResult: {
            parse_status: 'processing',
            confidence: null,
            extracted: null,
            error: null,
          },
          draftPayload: null,
          sourceMetadata: {
            token_label: tokenLabel,
            agent_note: args.agent_note?.trim() || null,
            filename: args.filename || null,
          },
        })

        await enqueueBacklogItem(item.id)
        const latest = await reviewInboxModel.findByIdForUser(item.id, user.id)

        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  queued: true,
                  message: 'Receipt image saved and queued for LLM extraction in Review Inbox.',
                  inbox_item: latest,
                },
                null,
                2,
              ),
            },
          ],
        }
      } catch (err) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: err?.message || 'Failed to save receipt photo' }),
            },
          ],
        }
      }
    },
  )

  return server
}

export async function handleMcpPost(req, res) {
  const server = createMcpServerForUser(req.user, {
    scope: req.apiTokenScope,
    tokenLabel: req.apiTokenLabel,
  })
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
