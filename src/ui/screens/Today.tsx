import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { categoryMismatch } from '../../core/shape'
import { store, useAppState } from '../../data/store'
import { longDate } from '../../core/dates'
import { orderForDisplay, type Recommendation } from '../../core/recommender'
import { CATEGORIES, displayName, OCCASION_KEYS, OCCASIONS, type ClothingItem, type FeedbackKind, type Occasion } from '../../core/types'
import { describeCode, fmtTemp, rainWindowLabel, uvLabel } from '../../core/weather'
import { Empty, MatchMark, Photo, toast } from '../components/Bits'
import { IconCheck, IconDown, IconHeart, IconMore, IconRain, IconSettings, IconShuffle, IconUmbrella, IconUp } from '../components/Icons'

const FEEDBACK_TOAST: Record<FeedbackKind, string> = {
  WORN: 'Logged in your journal', LIKE: 'Noted. More like this.', DISLIKE: 'Noted. Fewer like this.',
  TOO_HOT: 'You’ll get lighter layers', TOO_COLD: 'You’ll get warmer layers', NOT_MY_STYLE: 'These pieces will show up less',
}

export function Today() {
  const s = useAppState()
  const [occasion, setOccasion] = useState<Occasion>(s.prefs.defaultOccasion)
  const [rainReady, setRainReady] = useState(false)
  const [seed, setSeed] = useState(0)
  const [exclude, setExclude] = useState<string[]>([])
  const [swaps, setSwaps] = useState<Record<number, Recommendation>>({})
  const boardId = s.prefs.activeBoardId && s.boards.some((b) => b.id === s.prefs.activeBoardId) ? s.prefs.activeBoardId : undefined

  const plan = useMemo(
    () => store.plan({ occasion, rainReady, seed, exclude, boardId }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [s.items, s.feedback, s.wear, s.forecast, s.inspirations, s.embeddingModel, s.prefs, occasion, rainReady, seed, exclude, boardId],
  )
  const outfits = plan.result.outfits.map((o, i) => swaps[i] ?? o)
  const favKeys = new Set(s.outfits.filter((o) => o.favorite).map((o) => [...o.itemIds].sort().join('|')))
  const [given, setGiven] = useState<Record<string, FeedbackKind>>({})
  const f = s.forecast
  const d = plan.day
  const isTomorrow = f && d && d.day !== Math.floor((Date.now() / 1000 + f.offsetSec) / 86400)

  const reset = () => { setExclude([]); setSwaps({}); setSeed(0) }
  const feedback = async (rec: Recommendation, kind: FeedbackKind) => {
    await store.feedbackOn(rec, kind, occasion, d)
    setGiven((g) => ({ ...g, [rec.key]: kind }))
    toast(FEEDBACK_TOAST[kind])
  }
  const swap = (index: number, rec: Recommendation, item: ClothingItem) => {
    const keep = rec.items.filter((i) => i.id !== item.id && i.category !== 'ACCESSORY' && i.category !== 'BAG').map((i) => i.id)
    const alt = store.plan({ occasion, rainReady, seed: seed + 100 + index, exclude: [...exclude, rec.key], mustInclude: keep, boardId, count: 1 }).result.outfits
      .find((o) => !o.items.some((i) => i.id === item.id))
    if (alt) { setSwaps((x) => ({ ...x, [index]: alt })); toast(`Swapped the ${displayName(item).toLowerCase()}`) }
    else toast(`Nothing else in your wardrobe fits in place of the ${displayName(item).toLowerCase()}`)
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">{d ? longDate(d.day) : 'Today'}</h1>
          <p className="page-sub">{isTomorrow ? 'It’s late, so these are for tomorrow.' : 'What to wear, from what you own.'}</p>
        </div>
        <Link to="/settings" className="icon-btn" aria-label="Settings and privacy"><IconSettings /></Link>
      </header>

      <section className="sheet ruled tape blue" aria-label="Weather">
        {f && d ? (
          <div className="forecast-card">
            <span className="big-temp">{fmtTemp(f.current.tempC, s.prefs.unit)}</span>
            <div>
              <strong>{describeCode(f.current.code)}</strong> in {f.locationName ?? 'your area'}
              <div className="muted">
                {fmtTemp(d.minTempC, s.prefs.unit)} to {fmtTemp(d.maxTempC, s.prefs.unit)}, wind {Math.round(d.maxWindKph)} km/h, UV {Math.round(d.maxUv)} ({uvLabel(d.maxUv).toLowerCase()})
              </div>
            </div>
            {d.rainWindows[0] && (
              <span className="stamp" style={{ gridColumn: '1 / -1', justifySelf: 'start', marginTop: 6 }}>
                <IconRain /> Rain {rainWindowLabel(d.rainWindows[0])}, {d.rainWindows[0].maxProb}%
              </span>
            )}
          </div>
        ) : (
          <div className="spread">
            <span>{s.weather.kind === 'loading' ? 'Checking the weather…' : s.weather.message ?? 'Add your city for weather-aware outfits.'}</span>
            <Link className="btn small" to="/weather">{s.locations.length ? 'Open weather' : 'Add city'}</Link>
          </div>
        )}
        {s.weather.kind === 'offline' && f && <p className="muted" style={{ marginBottom: 0 }}>{s.weather.message}</p>}
      </section>
      {(() => {
        const odd = s.items.filter((i) => !i.archived && !!categoryMismatch(i))
        return odd.length > 0 && (
          <div className="banner" role="note" style={{ marginTop: 12 }}>
            <span>{odd.length === 1 ? `“${displayName(odd[0]!)}” looks like ${CATEGORIES[categoryMismatch(odd[0]!)!].label.toLowerCase()} in its photo but is saved as ${CATEGORIES[odd[0]!.category].label.toLowerCase()}.` : `${odd.length} pieces look different from their saved type.`} Fixing this keeps outfits complete.</span>
            <Link className="btn small" to={odd.length === 1 ? `/item/${odd[0]!.id}` : '/closet?check=1'}>Check</Link>
          </div>
        )
      })()}
      {plan.result.tips.slice(0, 1).map((t) => <div key={t} className="banner" role="note" style={{ marginTop: 12 }}>{t}</div>)}
      {plan.alerts.slice(0, 2).map((a) => (
        <div key={a.event} className="banner" style={{ marginTop: 12 }} role="note"><strong>{a.event}.</strong>&nbsp;{a.description}</div>
      ))}

      <div style={{ marginTop: 18 }} className="chips scroll" role="radiogroup" aria-label="Occasion">
        {OCCASION_KEYS.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={occasion === o} className="chip" aria-pressed={occasion === o} onClick={() => { setOccasion(o); reset() }}>{OCCASIONS[o].label}</button>
        ))}
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" className="chip" aria-pressed={rainReady || plan.result.rainMode} onClick={() => { setRainReady(!rainReady); reset() }}>
          <IconUmbrella /> Rain-ready{plan.result.rainMode && !rainReady ? ' (on: rain likely)' : ''}
        </button>
        {s.boards.length > 0 && (
          <label className="row" style={{ gap: 6 }}>
            <span className="muted">Style board</span>
            <select className="select" style={{ minHeight: 36, width: 'auto' }} value={boardId ?? ''} onChange={(e) => { void store.updatePrefs({ activeBoardId: e.target.value || undefined }); reset() }}>
              <option value="">None</option>
              {s.boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        )}
      </div>

      <div style={{ marginTop: 22 }}>
        {s.items.filter((i) => !i.archived).length === 0 ? (
          <Empty title="Your wardrobe is empty" body="Photograph a few tops, bottoms and shoes. Photos are encrypted on this device." action={<Link className="btn primary" to="/item/new">Add clothes</Link>} />
        ) : plan.result.missing.length ? (
          <Empty title="Almost there" body={`Add ${plan.result.missing.map((m) => (m === 'TOP' ? 'a top' : 'a bottom')).join(' and ')} (or a dress) to get complete outfits.`} action={<Link className="btn primary" to="/item/new">Add item</Link>} />
        ) : outfits.length === 0 ? (
          <Empty title="That’s every combination" body="You’ve seen all the outfits for this occasion." action={<button className="btn" onClick={reset}>Start over</button>} />
        ) : (
          <div className="masonry outfits settle" key={`${occasion}-${seed}-${exclude.length}-${boardId}`}>
            {outfits.map((rec, i) => (
              <OutfitSheet key={rec.key} index={i} rec={rec} favorite={favKeys.has(rec.key)} given={given[rec.key]}
                onFeedback={(k) => feedback(rec, k)} onSwap={(item) => swap(i, rec, item)}
                onFavorite={async () => toast((await store.toggleFavoriteOutfit(rec, occasion)) ? 'Saved to favourites' : 'Removed from favourites')} />
            ))}
          </div>
        )}
        {outfits.length > 0 && (
          <div className="row" style={{ justifyContent: 'center', marginTop: 6 }}>
            <button className="btn" onClick={() => { setSeed(seed + 1); setSwaps({}) }}><IconShuffle /> Reshuffle</button>
            <button className="btn" onClick={() => { setExclude([...exclude, ...outfits.map((o) => o.key)]); setSwaps({}) }}>Show other outfits</button>
          </div>
        )}
      </div>
      {s.prefs.trendsEnabled && <p style={{ textAlign: 'center', marginTop: 24 }}><Link to="/ideas" className="btn quiet">Browse style ideas from the web</Link></p>}
    </div>
  )
}

function OutfitSheet({ index, rec, favorite, given, onFeedback, onSwap, onFavorite }: {
  index: number; rec: Recommendation; favorite: boolean; given?: FeedbackKind
  onFeedback: (k: FeedbackKind) => void; onSwap: (i: ClothingItem) => void; onFavorite: () => void
}) {
  const [more, setMore] = useState(false)
  const items = orderForDisplay(rec.items)
  const look = useAppState().inspirations.find((x) => x.id === rec.lookId)
  const tapes = ['', 'blush', 'blue']
  return (
    <article className={`sheet outfit tape ${tapes[index % 3]}`} aria-label={`Outfit ${index + 1}, ${rec.confidence}% match`}>
      <MatchMark value={rec.confidence} />
      <h3>{rec.items.find((i) => i.category === 'DRESS' || i.category === 'TOP' || i.category === 'OUTERWEAR') ? `With the ${displayName(orderForDisplay(rec.items)[0]!).toLowerCase()}` : 'Outfit'}</h3>
      <div className={`outfit-grid ${items.length === 3 ? 'n3' : ''}`}>
        {items.map((it) => (
          <button key={it.id} type="button" onClick={() => onSwap(it)} aria-label={`${displayName(it)}. Swap for another`}>
            <Photo id={it.thumbId} alt="" ratio="square" />
            <span className="label"><small>{CATEGORIES[it.category].label}</small>{displayName(it)}</span>
            {!!categoryMismatch(it) && <span className="flag" title={`Photo looks like ${CATEGORIES[categoryMismatch(it)!].label.toLowerCase()}`}>?</span>}
          </button>
        ))}
      </div>
      <ul className="notes">{rec.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {look && <div className="inspired"><div className="thumb"><Photo id={look.thumbId} alt="" /></div><span>Your version of a look you pinned</span></div>}
      <div className="actions">
        <button className="btn small primary" onClick={() => onFeedback('WORN')} disabled={given === 'WORN'}><IconCheck /> {given === 'WORN' ? 'Worn today' : 'Wear this'}</button>
        <button className="icon-btn" aria-label="Like" aria-pressed={given === 'LIKE'} onClick={() => onFeedback('LIKE')}><IconUp /></button>
        <button className="icon-btn" aria-label="Dislike" aria-pressed={given === 'DISLIKE'} onClick={() => onFeedback('DISLIKE')}><IconDown /></button>
        <button className="icon-btn" aria-label={favorite ? 'Remove from favourites' : 'Save to favourites'} aria-pressed={favorite} onClick={onFavorite}><IconHeart filled={favorite} /></button>
        <button className="icon-btn" aria-label="More feedback" aria-expanded={more} onClick={() => setMore(!more)}><IconMore /></button>
      </div>
      {more && (
        <div className="chips" style={{ marginTop: 6 }}>
          {(['TOO_HOT', 'TOO_COLD', 'NOT_MY_STYLE'] as const).map((k) => (
            <button key={k} className="chip" aria-pressed={given === k} onClick={() => { onFeedback(k); setMore(false) }}>{{ TOO_HOT: 'Too hot', TOO_COLD: 'Too cold', NOT_MY_STYLE: 'Not my style' }[k]}</button>
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: '0.8rem', margin: '8px 0 0' }}>Tap a piece to swap it.</p>
    </article>
  )
}
