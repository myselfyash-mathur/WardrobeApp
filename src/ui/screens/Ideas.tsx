import { useEffect, useMemo, useState } from 'react'
import { store, useAppState } from '../../data/store'
import { localToday, shortDate, systemClock } from '../../core/dates'
import { cleanUrl, hostOf, rankArticles, trendKeywords } from '../../core/feeds'
import { rainLikely, summarizeDay } from '../../core/weather'
import { Empty, Modal } from '../components/Bits'
import { IconExternal, IconIdeas } from '../components/Icons'

export function Ideas() {
  const s = useAppState()
  const [open, setOpen] = useState<string>()
  useEffect(() => { if (s.prefs.trendsEnabled && !s.trends.fetchedAt && !s.trends.loading) void store.refreshTrends() }, [s.prefs.trendsEnabled]) // eslint-disable-line react-hooks/exhaustive-deps
  const ranked = useMemo(() => {
    const today = localToday(systemClock)
    const d = s.forecast ? summarizeDay(s.forecast, today) : undefined
    // Ranking uses your season and today's rain on this device; none of it is sent anywhere.
    return rankArticles(s.trends.articles, trendKeywords(today, s.forecast?.lat ?? 20, !!d && rainLikely(d)), systemClock.now()).slice(0, 40)
  }, [s.trends.articles, s.forecast])

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Style ideas</h1>
          <p className="page-sub">From public fashion sites. External content, matched to your season on this device.</p>
        </div>
        {s.prefs.trendsEnabled && <button className="btn small" disabled={s.trends.loading} onClick={() => store.refreshTrends()}>Refresh</button>}
      </header>
      {!s.prefs.trendsEnabled ? (
        <Empty title="Style ideas are off" body="Turn this on to read public fashion feeds. The site downloads them for you; nothing about your wardrobe, taste or location is sent." action={<button className="btn primary" onClick={() => store.updatePrefs({ trendsEnabled: true })}><IconIdeas /> Turn on style ideas</button>} />
      ) : s.trends.loading ? <p className="hand">Fetching the feeds…</p>
        : ranked.length === 0 ? (
          <Empty title="Nothing relevant right now" body={s.trends.failed.length ? `Couldn’t reach ${s.trends.failed.join(', ')}. The feed relay runs only when the site is hosted on Cloudflare Pages.` : 'Try again later.'} />
        ) : (
          <div className="masonry">
            {ranked.map((a, i) => (
              <article key={a.url} className={`sheet ${i % 4 === 0 ? 'ruled' : ''}`}>
                <p className="muted" style={{ margin: 0, fontSize: '0.82rem' }}>{a.source}{a.publishedAt ? `, ${shortDate(Math.floor(a.publishedAt / 86400))}` : ''}</p>
                <h3 style={{ margin: '4px 0 6px', fontSize: '1.05rem' }}>{a.title}</h3>
                {a.summary && <p style={{ margin: 0 }}>{a.summary}</p>}
                <button className="btn small quiet" style={{ marginTop: 8, paddingLeft: 0 }} onClick={() => setOpen(a.url)}><IconExternal /> Read on {hostOf(a.url)}</button>
              </article>
            ))}
          </div>
        )}
      {open && (
        <Modal title="Leave Wardrobe?" onClose={() => setOpen(undefined)}>
          <p>This opens {hostOf(open)} in a new tab. That site may use its own tracking. Wardrobe sends it nothing about you.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setOpen(undefined)}>Stay</button>
            <button className="btn primary" onClick={() => { const u = cleanUrl(open); if (u) window.open(u, '_blank', 'noopener,noreferrer'); setOpen(undefined) }}>Open site</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
