import { getConfig } from '../config/env.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import { extractReceiptFromImage } from './llmService.js'

const queue = []
let activeCount = 0
const idleResolvers = []

function notifyIfIdle() {
  if (activeCount === 0 && queue.length === 0) {
    while (idleResolvers.length > 0) {
      const resolve = idleResolvers.shift()
      resolve()
    }
  }
}

async function processItem(inboxId) {
  try {
    const item = reviewInboxModel.findById(inboxId)
    if (!item || item.status !== 'pending' || !item.image_url) return

    const result = await extractReceiptFromImage(item.image_url)

    const latest = reviewInboxModel.findById(inboxId)
    if (!latest || latest.status !== 'pending') return

    reviewInboxModel.updateLlmResult(inboxId, result)
  } catch (err) {
    const latest = reviewInboxModel.findById(inboxId)
    if (latest && latest.status === 'pending') {
      reviewInboxModel.updateLlmResult(inboxId, {
        parse_status: 'failed',
        confidence: null,
        extracted: null,
        error: err?.message || 'Unexpected worker error',
      })
    }
  }
}

function drainQueue() {
  const { llmConcurrency } = getConfig()
  while (activeCount < llmConcurrency && queue.length > 0) {
    const nextId = queue.shift()
    activeCount++
    Promise.resolve()
      .then(() => processItem(nextId))
      .finally(() => {
        activeCount--
        drainQueue()
        notifyIfIdle()
      })
  }
}

export function enqueueBacklogItem(inboxId) {
  reviewInboxModel.updateLlmResult(inboxId, {
    parse_status: 'processing',
    confidence: null,
    extracted: null,
    error: null,
  })
  if (!queue.includes(inboxId)) {
    queue.push(inboxId)
  }
  setImmediate(drainQueue)
}

export function waitForIdle() {
  if (activeCount === 0 && queue.length === 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    idleResolvers.push(resolve)
  })
}

export function resetWorkerQueue() {
  queue.length = 0
}
