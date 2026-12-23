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

function normalizeCategory(value) {
  if (typeof value !== 'string' || !value.trim()) return 'Other'
  const cleaned = value.trim().slice(0, 60)
  const preset = PRESET_CATEGORIES.find((c) => c.toLowerCase() === cleaned.toLowerCase())
  return preset || cleaned
}

function normalizeAmount(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null
  }
  if (typeof value === 'string') {
    const cleaned = value.replace(/[^0-9.,-]/g, '').trim()
    if (!cleaned) return null
    // Handle thousand separators like 50.000 or 50,000 heuristically
    let numericStr = cleaned
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
      numericStr = cleaned.replace(/\./g, '')
    } else if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) {
      numericStr = cleaned.replace(/,/g, '')
    } else if (cleaned.includes(',') && !cleaned.includes('.')) {
      numericStr = cleaned.replace(',', '.')
    }
    const parsed = Number(numericStr)
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) / 100 : null
  }
  return null
}

function parseJsonFromContent(content) {
  if (typeof content !== 'string') return null
  const trimmed = content.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    // Strip markdown code fences if present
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

function buildNormalizedResult(raw) {
  if (!raw || typeof raw !== 'object') {
    return {
      parse_status: 'failed',
      confidence: null,
      extracted: null,
      error: 'Could not parse structured JSON from LLM response',
    }
  }

  const amount = normalizeAmount(raw.amount)
  const type = raw.type === 'income' ? 'income' : 'expense'
  const category = normalizeCategory(raw.category)
  const note =
    typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 300) : null
  const date = normalizeDate(raw.date)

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
      category,
      note,
      date: date || getTodayDateString(),
    },
    error: null,
  }
}

async function callOpenAICompatible(config, dataUrl, useResponseFormat) {
  const systemPrompt = [
    'You are a receipt parsing assistant for a personal finance app.',
    `Target currency is ${config.currency}.`,
    `Preferred categories: ${PRESET_CATEGORIES.join(', ')}. Use one of these when applicable, or a concise custom category if none fit.`,
    'Return ONLY a valid JSON object with keys:',
    '- amount: positive number representing the receipt grand total (no currency symbols or thousand separators), or null if unreadable',
    '- type: "expense" or "income" (receipts are almost always "expense")',
    '- category: string',
    '- note: short merchant name and brief summary of items (string or null)',
    '- date: receipt date in YYYY-MM-DD format, or null if unreadable',
    '- confidence: "high", "medium", or "low" (use "low" if the image is not a receipt or amount cannot be determined reliably)',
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
            text: 'Extract the transaction details from this receipt image as JSON.',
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
    return {
      parse_status: 'ready',
      confidence: 'high',
      extracted: {
        amount: config.currency === 'IDR' ? 45000 : 12.5,
        type: 'expense',
        category: 'Food',
        note: 'Coffee & Pastry Receipt',
        date: getTodayDateString(),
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

    // Fallback without response_format for providers/models that reject json_object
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
