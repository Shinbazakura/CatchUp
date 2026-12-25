import crypto from 'crypto'
import { getConfig } from '../config/env.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import { extractReceiptFromImage } from './llmService.js'

const INSTANCE_ID = `worker-${crypto.randomUUID().slice(0, 12)}`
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
    const { llmLeaseTimeoutMs } = getConfig()
    const staleCutoff = new Date(Date.now() - llmLeaseTimeoutMs).toISOString()

    // Atomically claim the DB lease so multiple instances never double-parse the same photo
    const claimed = await reviewInboxModel.claimForProcessing(inboxId, INSTANCE_ID, staleCutoff)
    if (!claimed) return

    const item = await reviewInboxModel.findById(inboxId)
    if (!item || item.status !== 'pending' || !item.image_url) return

    const result = await extractReceiptFromImage(item.image_url)

    const latest = await reviewInboxModel.findById(inboxId)
    if (!latest || latest.status !== 'pending') return

    await reviewInboxModel.updateLlmResult(inboxId, result, { clearLease: true })
  } catch (err) {
    try {
      const latest = await reviewInboxModel.findById(inboxId)
      if (latest && latest.status === 'pending') {
        await reviewInboxModel.updateLlmResult(
          inboxId,
          {
            parse_status: 'failed',
            confidence: null,
            extracted: null,
            error: err?.message || 'Unexpected worker error',
          },
          { clearLease: true },
        )
      }
    } catch {
      // ignore if DB already closed during shutdown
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

export async function enqueueBacklogItem(inboxId) {
  await reviewInboxModel.updateLlmResult(
    inboxId,
    {
      parse_status: 'processing',
      confidence: null,
      extracted: null,
      error: null,
    },
    { clearLease: true },
  )
  if (!queue.includes(inboxId)) {
    queue.push(inboxId)
  }
  setImmediate(drainQueue)
}

export async function sweepStalePhotoLeases() {
  const { llmLeaseTimeoutMs } = getConfig()
  const staleCutoff = new Date(Date.now() - llmLeaseTimeoutMs).toISOString()
  return reviewInboxModel.recoverStuckProcessing(staleCutoff)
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
