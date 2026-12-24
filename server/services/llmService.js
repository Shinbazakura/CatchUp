import fs from 'fs'
import path from 'path'
import { PRESET_CATEGORIES } from '../config/constants.js'
import { getConfig } from '../config/env.js'
import { extractFilename, getSafeUploadPath } from './fileService.js'

const EXT_TO_MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
}

function getTodayDateString() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function normalizeDate(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null
  const parsed = new Date(`${trimmed}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return null
  return trimmed
}

function normalizeCategory(value, type) {
  if (type === 'transfer') return 'Transfer'
  if (typeof value !== 'string' || !value.trim()) return 'Other'
  const cleaned = value.trim().slice(0, 60)
  const preset = PRESET_CATEGORIES.find((c) => c.toLowerCase() === cleaned.toLowerCase())
  return preset || cleaned
}

function normalizeNumber(value, { allowZero = false } = {}) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    if (allowZero ? value >= 0 : value > 0) return Math.round(value * 100) / 100
    return null
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.,-]/g, '').trim()
    if (!cleaned) return null
    let numericStr = cleaned
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      numericStr = cleaned.replace(/\./g, '')
    } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
      numericStr = cleaned.replace(/,/g, '')
    } else if (cleaned.includes(',') && !cleaned.includes('.')) {
      numericStr = cleaned.replace(',', '.')
    }
    const parsed = Number(numericStr)
    if (!Number.isFinite(parsed)) return null
    if (allowZero ? parsed >= 0 : parsed > 0) return Math.round(parsed * 100) / 100
    return null
  }
  return null
}

function parseJsonFromContent(content) {
  if (typeof content !== 'string') return null
  const trimmed = content.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim())
      } catch {
        // continue
      }
    }
    const firstBrace = trimmed.indexOf('{')
    const lastBrace = trimmed.lastIndexOf('}')
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function cleanHint(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().slice(0, 60)
  return trimmed || null
}

function buildNormalizedResult(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: 'Could not parse structured JSON from LLM response',
    }
  }

  const amount = normalizeNumber(raw.amount, { allowZero: false })
  const rawType = typeof raw.type === 'string' ? raw.type.trim().toLowerCase() : ''
  const type = rawType === 'income' ? 'income' : rawType === 'transfer' ? 'transfer' : 'expense'
  const transferFee =
    type === 'transfer' ? normalizeNumber(raw.transfer_fee, { allowZero: true }) || 0 : 0
  const category = normalizeCategory(raw.category, type)
  const note =
    typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 300) : null
  const date = normalizeDate(raw.date)
  const sourceWalletHint = type === 'transfer' ? cleanHint(raw.source_wallet_hint) : null
  const destinationWalletHint = type === 'transfer' ? cleanHint(raw.destination_wallet_hint) : null

  let confidence =
    raw.confidence === 'high' || raw.confidence === 'medium' || raw.confidence === 'low'
      ? raw.confidence
      : amount
        ? 'medium'
        : 'low'

  if (!amount) {
    confidence = 'low'
  }

  if (confidence === 'low') {
    return {
      parse_status: 'ready',
      confidence: 'low',
      extracted: null,
      error: null,
    }
  }

  return {
    parse_status: 'ready',
    confidence,
    extracted: {
      amount,
      type,
      transfer_fee: transferFee,
      category,
      note,
      date: date || getTodayDateString(),
      source_wallet_hint: sourceWalletHint,
      destination_wallet_hint: destinationWalletHint,
    },
    error: null,
  }
}

async function callOpenAICompatible(config, dataUrl, useResponseFormat) {
  const systemPrompt = [
    'You are a receipt and financial screenshot parsing assistant for a personal finance app.',
    `Target currency is ${config.currency}.`,
    `Preferred categories for expenses/incomes: ${PRESET_CATEGORIES.join(', ')}. Use one when applicable, or a concise custom category.`,
    'You may receive either a purchase receipt OR a bank transfer / e-wallet top-up / ATM withdrawal screenshot.',
    'Return ONLY a valid JSON object with keys:',
    '- amount: positive number representing the main transaction or transfer principal (exclude admin/transfer fee if shown separately), or null if unreadable',
    '- type: "expense", "income", or "transfer" (use "transfer" for bank-to-bank transfers, e-wallet top-ups like BCA->GoPay/OVO/Dana, or ATM withdrawals)',
    '- transfer_fee: non-negative number for admin/BI-FAST/top-up fee if type is "transfer" (otherwise 0)',
    '- category: string (use "Transfer" when type is "transfer")',
    '- note: short merchant name / summary or transfer description (string or null)',
    '- date: transaction date in YYYY-MM-DD format, or null if unreadable',
    '- source_wallet_hint: short source bank/e-wallet name if type is "transfer" (e.g. "BCA", "Mandiri"), else null',
    '- destination_wallet_hint: short destination bank/e-wallet/cash name if type is "transfer" (e.g. "GoPay", "Cash"), else null',
    '- confidence: "high", "medium", or "low" (use "low" if the image is not a receipt/transfer or amount cannot be determined reliably)',
  ].join('\n')

  const body = {
    model: config.llmModel,
    temperature: 0.1,
    messages: [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'Extract the transaction or transfer details from this image as JSON.',
          },
          {
            type: 'image_url',
            image_url: { url: dataUrl },
          },
        ],
      },
    ],
  }

  if (useResponseFormat) {
    body.response_format = { type: 'json_object' }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.llmTimeoutMs)

  try {
    const response = await fetch(`${config.llmBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.llmApiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    })

    const text = await response.text()
    let data = null
    try {
      data = JSON.parse(text)
    } catch {
      // non-JSON response
    }

    return { ok: response.ok, status: response.status, data, text }
  } finally {
    clearTimeout(timeout)
  }
}

export async function extractReceiptFromImage(imageUrl) {
  const config = getConfig()
  const filename = extractFilename(imageUrl)
  if (!filename) {
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: 'Invalid image path',
    }
  }

  const fullPath = getSafeUploadPath(filename)
  if (!fullPath || !fs.existsSync(fullPath)) {
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: 'Receipt image file not found on disk',
    }
  }

  if (config.llmMock) {
    const lower = filename.toLowerCase()
    if (lower.includes('mock-fail')) {
      return {
        parse_status: 'failed',
        confidence: null,
        extracted: null,
        error: 'Mock LLM extraction failure',
      }
    }
    if (lower.includes('mock-low')) {
      return {
        parse_status: 'ready',
        confidence: 'low',
        extracted: null,
        error: null,
      }
    }
    if (lower.includes('mock-transfer')) {
      return {
        parse_status: 'ready',
        confidence: 'high',
        extracted: {
          amount: config.currency === 'IDR' ? 200000 : 50,
          type: 'transfer',
          transfer_fee: config.currency === 'IDR' ? 2500 : 1,
          category: 'Transfer',
          note: 'Top up e-wallet via BI-FAST',
          date: getTodayDateString(),
          source_wallet_hint: 'BCA',
          destination_wallet_hint: 'Cash',
        },
        error: null,
      }
    }
    return {
      parse_status: 'ready',
      confidence: 'high',
      extracted: {
        amount: config.currency === 'IDR' ? 45000 : 12.5,
        type: 'expense',
        transfer_fee: 0,
        category: 'Food',
        note: 'Coffee & Pastry Receipt',
        date: getTodayDateString(),
        source_wallet_hint: null,
        destination_wallet_hint: null,
      },
      error: null,
    }
  }

  if (!config.llmApiKey) {
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: 'LLM API key is not configured — enter details manually or set LLM_API_KEY',
    }
  }

  const buffer = fs.readFileSync(fullPath)
  const ext = path.extname(filename).toLowerCase()
  const mime = EXT_TO_MIME[ext] || 'image/jpeg'
  const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`

  try {
    let result = await callOpenAICompatible(config, dataUrl, true)

    if (!result.ok && (result.status === 400 || result.status === 422)) {
      result = await callOpenAICompatible(config, dataUrl, false)
    }

    if (!result.ok) {
      const msg =
        result.data?.error?.message ||
        result.data?.message ||
        `LLM API request failed (HTTP ${result.status})`
      return {
        parse_status: 'failed',
        confidence: null,
        extracted: null,
        error: String(msg).slice(0, 240),
      }
    }

    const messageContent = result.data?.choices?.[0]?.message?.content
    const contentText = Array.isArray(messageContent)
      ? messageContent.map((part) => part?.text || '').join('\n')
      : messageContent

    const parsed = parseJsonFromContent(contentText)
    return buildNormalizedResult(parsed)
  } catch (err) {
    const errorMessage =
      err?.name === 'AbortError'
        ? 'LLM request timed out — tap Retry or fill manually'
        : err?.message || 'Unexpected error calling LLM provider'
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: String(errorMessage).slice(0, 240),
    }
  }
}
