import { epochDayFromYmd, season, ymdFromEpochDay } from './dates'
import type { TrendArticle } from './types'

/**
 * Feed content is untrusted. Everything leaving this module is plain text, and links are
 * https-only with trackers removed. Nothing here ever produces HTML.
 */
const DROP_BLOCKS = /<(script|style|iframe|object|embed|noscript|svg|template)\b[\s\S]*?<\/\1\s*>/gi
const TAGS = /<[^>]*>/g
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…' }

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s
  return s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (m, body: string) => {
    let cp: number | undefined
    if (/^#x/i.test(body)) cp = parseInt(body.slice(2), 16)
    else if (body.startsWith('#')) cp = parseInt(body.slice(1), 10)
    else return NAMED[body.toLowerCase()] ?? m
    if (!Number.isFinite(cp) || cp! > 0x10ffff || (cp! < 0x20 && cp !== 10)) return ''
    return String.fromCodePoint(cp!)
  })
}

export function plainText(raw: string, maxLen: number): string {
  let s = raw.replace(/^<!\[CDATA\[/, '').replace(/\]\]>$/, '')
  s = decodeEntities(s).replace(DROP_BLOCKS, ' ').replace(TAGS, ' ')
  s = decodeEntities(s).replace(DROP_BLOCKS, ' ').replace(TAGS, ' ')
  // eslint-disable-next-line no-control-regex
  s = s.replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim()
  return s.length <= maxLen ? s : s.slice(0, maxLen - 1).trimEnd() + '…'
}

const TRACKING = new Set(['fbclid', 'gclid', 'dclid', 'mc_cid', 'mc_eid', 'igshid', 'yclid', '_hsenc', '_hsmi', 'mkt_tok', 'ref', 'ref_src'])

/** A safe https URL, or undefined. Rejects other schemes, credentials, odd characters, IP-less hosts. */
export function cleanUrl(raw: string): string | undefined {
  const s = raw.trim()
  if (!/^https:\/\//i.test(s)) return undefined
  if (/[\s"<>\\`\u0000-\u001f]/.test(s)) return undefined
  let u: URL
  try { u = new URL(s) } catch { return undefined }
  if (u.protocol !== 'https:' || u.username || u.password) return undefined
  const host = u.hostname.toLowerCase()
  if (!host.includes('.') || host.startsWith('.') || host.endsWith('.')) return undefined
  u.hash = ''
  for (const k of [...u.searchParams.keys()]) if (k.toLowerCase().startsWith('utm_') || TRACKING.has(k.toLowerCase())) u.searchParams.delete(k)
  return u.toString().replace(/\?$/, '')
}
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' } }

function blocks(xml: string, tag: string): string[] {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'gi')
  return [...xml.matchAll(re)].map((m) => m[1]!)
}
function first(block: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(block)
  if (!m) return undefined
  let inner = m[1]!.trim()
  if (inner.startsWith('<![CDATA[')) inner = inner.slice(9).replace(/\]\]>$/, '')
  return inner
}
function atomLink(block: string): string | undefined {
  const links = [...block.matchAll(/<link\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi)]
  const alt = links.find((l) => /rel=["']alternate["']/.test(l[0]) || !/rel=/.test(l[0]))
  return (alt ?? links[0])?.[1]
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
function offsetSeconds(z?: string): number {
  if (!z || /^(z|gmt|ut|utc)$/i.test(z)) return 0
  const named: Record<string, number> = { EST: -5, EDT: -4, CST: -6, CDT: -5, MST: -7, MDT: -6, PST: -8, PDT: -7 }
  if (z.toUpperCase() === 'IST') return 19800
  if (named[z.toUpperCase()] !== undefined) return named[z.toUpperCase()]! * 3600
  const d = z.replace(':', '')
  if (d.length !== 5) return 0
  return (d[0] === '-' ? -1 : 1) * (parseInt(d.slice(1, 3), 10) * 3600 + parseInt(d.slice(3, 5), 10) * 60)
}

/** RFC 822 or ISO 8601 → epoch seconds. */
export function parseFeedDate(raw: string): number | undefined {
  const s = raw.trim()
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?/.exec(s)
  if (m) {
    const day = epochDayFromYmd(+m[1]!, +m[2]!, +m[3]!)
    return day * 86400 + (+(m[4] ?? 0)) * 3600 + (+(m[5] ?? 0)) * 60 + (+(m[6] ?? 0)) - offsetSeconds(m[7])
  }
  m = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{2,4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([A-Za-z]+|[+-]\d{4})?/.exec(s)
  if (m) {
    const month = MONTHS.indexOf(m[2]!.toLowerCase()) + 1
    if (!month) return undefined
    let y = +m[3]!; if (y < 100) y += 2000
    return epochDayFromYmd(y, month, +m[1]!) * 86400 + +m[4]! * 3600 + +m[5]! * 60 + +(m[6] ?? 0) - offsetSeconds(m[7])
  }
  return undefined
}

export function parseFeed(xml: string, fallbackSource: string): TrendArticle[] {
  if (xml.length > 3_000_000) return []
  const head = xml.split(/<item[\s>]|<entry[\s>]/i)[0] ?? ''
  const source = plainText(first(head, 'title') ?? '', 60) || fallbackSource
  const items = blocks(xml, 'item')
  const list = items.length ? items : blocks(xml, 'entry')
  return list.slice(0, 40).flatMap((b) => {
    const title = plainText(first(b, 'title') ?? '', 200)
    const link = first(b, 'link') || atomLink(b)
    const url = link ? cleanUrl(decodeEntities(link)) : undefined
    if (!title || !url) return []
    const date = first(b, 'pubDate') ?? first(b, 'published') ?? first(b, 'updated') ?? first(b, 'dc:date')
    const summary = plainText(first(b, 'description') ?? first(b, 'summary') ?? first(b, 'content') ?? '', 280)
    return [{ url, title, source, publishedAt: date ? parseFeedDate(date) : undefined, summary }]
  })
}

export function trendKeywords(day: number, lat: number, rainy: boolean): Record<string, number> {
  const out: Record<string, number> = {}
  for (const k of ['trend', 'trends', 'outfit', 'outfits', 'style', 'styling', 'how to wear', 'palette', 'color', 'colour', 'street style', 'wardrobe']) out[k] = 1
  const words = { SPRING: ['spring', 'transitional'], SUMMER: ['summer', 'linen', 'lightweight'], AUTUMN: ['autumn', 'fall', 'layering'], WINTER: ['winter', 'coat', 'knit', 'layering'] }[season(day, lat)]
  for (const k of words) out[k] = 2
  out[String(ymdFromEpochDay(day).year)] = 1.5
  if (rainy) for (const k of ['rain', 'rainy', 'monsoon', 'trench', 'waterproof', 'boots']) out[k] = 2
  return out
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export function rankArticles(articles: TrendArticle[], kw: Record<string, number>, now: number): TrendArticle[] {
  const seen = new Set<string>()
  return articles.filter((a) => (seen.has(a.url) ? false : (seen.add(a.url), true))).map((a) => {
    const text = `${a.title} ${a.summary}`.toLowerCase()
    const rel = Object.entries(kw).reduce((acc, [k, w]) => acc + (new RegExp(`\\b${esc(k)}\\b`).test(text) ? w : 0), 0)
    const age = a.publishedAt ? (now - a.publishedAt) / 86400 : 30
    return [a, rel, rel + 3 / (1 + Math.max(0, age) / 7)] as const
  }).filter((x) => x[1] >= 1).sort((a, b) => b[2] - a[2]).map((x) => x[0])
}
