const ZERO_DECIMAL_CURRENCIES = new Set(['IDR', 'JPY', 'KRW', 'VND'])

export function formatCurrency(amount: number, currency = 'IDR', locale = 'id-ID'): string {
  const zeroDecimal = ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      minimumFractionDigits: zeroDecimal ? 0 : 2,
      maximumFractionDigits: zeroDecimal ? 0 : 2,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toLocaleString(locale)}`
  }
}

export function formatCompactCurrency(amount: number, currency = 'IDR', locale = 'id-ID'): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currency.toUpperCase(),
      notation: 'compact',
      maximumFractionDigits: 1,
    }).format(amount)
  } catch {
    return formatCurrency(amount, currency, locale)
  }
}

export function formatDate(dateStr: string, locale = 'id-ID'): string {
  if (!dateStr) return ''
  const parsed = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return dateStr
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(parsed)
  } catch {
    return dateStr
  }
}

export function formatMonth(monthStr: string, locale = 'id-ID'): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return monthStr
  const parsed = new Date(`${monthStr}-01T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return monthStr
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'long',
      year: 'numeric',
    }).format(parsed)
  } catch {
    return monthStr
  }
}

export function formatShortMonth(monthStr: string, locale = 'id-ID'): string {
  if (!/^\d{4}-\d{2}$/.test(monthStr)) return monthStr
  const parsed = new Date(`${monthStr}-01T00:00:00`)
  if (Number.isNaN(parsed.getTime())) return monthStr
  try {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      year: '2-digit',
    }).format(parsed)
  } catch {
    return monthStr
  }
}

export function getCurrentMonthString(): string {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

export function shiftMonth(monthStr: string, delta: number): string {
  const y = Number(monthStr.slice(0, 4))
  const m = Number(monthStr.slice(5, 7))
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function formatTimestamp(ts: string | null, locale = 'id-ID'): string {
  if (!ts) return 'Never'
  const iso = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ts
  try {
    return new Intl.DateTimeFormat(locale, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed)
  } catch {
    return ts
  }
}

export function getAgeHours(ts: string | null): number {
  if (!ts) return 0
  const iso = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return 0
  return Math.max(0, (Date.now() - ms) / (1000 * 60 * 60))
}

export function formatRelativeAge(ts: string | null): string {
  const hours = getAgeHours(ts)
  if (hours < 1) return 'less than an hour ago'
  if (hours < 24) {
    const h = Math.floor(hours)
    return `${h} hour${h === 1 ? '' : 's'} ago`
  }
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

export function getTodayDateString(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getFilenameFromImageUrl(imageUrl: string | null | undefined): string | null {
  if (!imageUrl) return null
  const parts = imageUrl.replace(/\\/g, '/').split('/')
  return parts[parts.length - 1] || null
}
