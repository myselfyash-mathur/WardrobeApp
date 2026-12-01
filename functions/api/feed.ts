/**
 * Optional feed relay for the Style ideas page (Cloudflare Pages Function).
 *
 * Browsers can't read most fashion RSS feeds directly (no CORS headers), so this tiny function
 * fetches ONLY the public feeds listed below, by id, and returns the raw XML. It receives no
 * personal data (no cookies, no query besides the feed id), logs nothing, and cannot be used as
 * an open proxy. The browser still sanitises everything it returns.
 */

const FEEDS: Record<string, string> = {
  vogue: 'https://www.vogue.com/feed/rss',
  gq: 'https://www.gq.com/feed/rss',
  bazaar: 'https://www.harpersbazaar.com/rss/all.xml/',
  fashionista: 'https://fashionista.com/.rss/full/',
}
const MAX_BYTES = 2_000_000

export const onRequestGet = async ({ request }: { request: Request }): Promise<Response> => {
  const src = new URL(request.url).searchParams.get('src') ?? ''
  const target = Object.hasOwn(FEEDS, src) ? FEEDS[src] : undefined
  if (!target) return new Response('Unknown feed', { status: 404 })
  const upstream = await fetch(target, { headers: { 'User-Agent': 'WardrobeFeedRelay/1.0', Accept: 'application/rss+xml, application/atom+xml, text/xml' }, redirect: 'follow', cf: { cacheTtl: 3600 } } as RequestInit)
  if (!upstream.ok) return new Response('Feed unavailable', { status: 502 })
  const type = upstream.headers.get('content-type') ?? ''
  if (!/xml|rss|atom/i.test(type)) return new Response('Not a feed', { status: 502 })
  const text = await upstream.text()
  if (text.length > MAX_BYTES) return new Response('Feed too large', { status: 502 })
  return new Response(text, {
    headers: {
      // Served as inert text: the browser never renders it as a document.
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cache-Control': 'public, max-age=3600',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })
}
