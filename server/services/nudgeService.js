import { getConfig } from '../config/env.js'
import * as reviewInboxModel from '../models/reviewInboxModel.js'
import * as userSettingsModel from '../models/userSettingsModel.js'

function parseUtcTimestamp(ts) {
  if (!ts) return null
  const iso = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? null : ms
}

export async function checkAndSendBacklogNudges({ fetchImpl = fetch, nowMs = Date.now() } = {}) {
  const config = getConfig()
  if (!config.nudgeWebhookUrl) return { sent: 0 }

  const staleMs = config.nudgeStaleHours * 60 * 60 * 1000
  const cooldownMs = config.nudgeCooldownHours * 60 * 60 * 1000

  const users = reviewInboxModel.listUsersWithPendingItems()
  let sent = 0

  for (const row of users) {
    const oldestMs = parseUtcTimestamp(row.oldest_created_at)
    if (!oldestMs || nowMs - oldestMs < staleMs) continue

    const settings = userSettingsModel.getSettings(row.user_id)
    const lastSentMs = parseUtcTimestamp(settings.last_nudge_sent_at)
    if (lastSentMs && nowMs - lastSentMs < cooldownMs) continue

    const payload = {
      event: 'catchup.inbox_stale',
      user_id: row.user_id,
      pending_count: row.pending_count,
      oldest_created_at: row.oldest_created_at,
      stale_hours: Math.floor((nowMs - oldestMs) / (60 * 60 * 1000)),
      app_url: config.appPublicUrl || null,
    }

    try {
      const res = await fetchImpl(config.nudgeWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (res.ok) {
        userSettingsModel.updateLastNudgeSentAt(row.user_id, new Date(nowMs).toISOString())
        sent++
      }
    } catch (err) {
      console.warn('[CatchUp] Backlog webhook nudge failed:', err.message)
    }
  }

  return { sent }
}
