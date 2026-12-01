import { parseFeed } from '../core/feeds'
import type { TrendArticle } from '../core/types'
import { safeFetch } from '../security/net'

export const FEED_IDS = { vogue: 'Vogue', gq: 'GQ', bazaar: "Harper's Bazaar", fashionista: 'Fashionista' } as const
export type FeedId = keyof typeof FEED_IDS

export interface FeedResult { articles: TrendArticle[]; failed: string[] }

/** Fetched through the site's own relay (/api/feed), so no third-party host is contacted by the browser. */
export async function fetchTrends(): Promise<FeedResult> {
  const failed: string[] = []
  const articles: TrendArticle[] = []
  for (const [id, name] of Object.entries(FEED_IDS)) {
    try {
      articles.push(...parseFeed(await safeFetch(`/api/feed?src=${id}`, 'Style ideas feed', { maxBytes: 2_000_000 }), name))
    } catch {
      failed.push(name)
    }
  }
  return { articles, failed }
}
