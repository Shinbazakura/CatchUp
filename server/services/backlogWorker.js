import { getConfig } from '../config/env.js'
import * as photoBacklogModel from '../models/photoBacklogModel.js'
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

async function processItem(backlogId) {
  try {
    const item = photoBacklogModel.findById(backlogId)
    if (!item || item.status !== 'pending') return

    const result = await extractReceiptFromImage(item.image_url)

    // Re-check status in case the user discarded or manually confirmed while LLM was running
    const latest = photoBacklogModel.findById(backlogId)
    if (!latest || latest.status !== 'pending') return

    photoBacklogModel.updateLlmResult(backlogId, result)
  } catch (err) {
    const latest = photoBacklogModel.findById(backlogId)
    if (latest && latest.status === 'pending') {
      photoBacklogModel.updateLlmResult(backlogId, {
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

export function enqueueBacklogItem(backlogId) {
  photoBacklogModel.updateLlmResult(backlogId, {
    parse_status: 'processing',
    confidence: null,
    extracted: null,
    error: null,
  })
  if (!queue.includes(backlogId)) {
    queue.push(backlogId)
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
