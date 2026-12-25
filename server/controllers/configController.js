import { PRESET_CATEGORIES } from '../config/constants.js'
import { getDbClient } from '../config/db.js'
import { getConfig } from '../config/env.js'

export function getPublicConfig(_req, res) {
  const config = getConfig()
  return res.json({
    currency: config.currency,
    locale: config.locale,
    allowRegistration: config.allowRegistration,
    llmConfigured: config.llmConfigured,
    presetCategories: PRESET_CATEGORIES,
    nudgeStaleHours: config.nudgeStaleHours,
    webhookConfigured: Boolean(config.nudgeWebhookUrl),
    dbClient: getDbClient(),
  })
}
