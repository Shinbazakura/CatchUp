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
