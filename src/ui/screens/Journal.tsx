import { useState } from 'react'
import { store, useAppState } from '../../data/store'
import { daysInMonth, epochDayFromYmd, isoDayOfWeek, localToday, monthName, shortDate, systemClock, ymdFromEpochDay } from '../../core/dates'
import { displayName, OCCASION_KEYS, OCCASIONS, type Occasion, type Outfit } from '../../core/types'
import { ChipSet, Empty, FilePick, Modal, Photo, toast } from '../components/Bits'
import { IconBack, IconCamera, IconHeart, IconPlus, IconTrash } from '../components/Icons'

export function Journal() {
  const s = useAppState()
  const today = localToday(systemClock)
  const t = ymdFromEpochDay(today)
  const [ym, setYm] = useState<[number, number]>([t.year, t.month])
  const [picked, setPicked] = useState<number>(today)
  const [logging, setLogging] = useState(false)
  const [tab, setTab] = useState<'calendar' | 'favourites'>('calendar')
  const wornDays = new Set(s.wear.map((w) => w.day))
  const first = epochDayFromYmd(ym[0], ym[1], 1)
  const lead = isoDayOfWeek(first) - 1
  const n = daysInMonth(ym[0], ym[1])
  const entries = s.wear.filter((w) => w.day === picked)
  const outfitOf = (id: string) => s.outfits.find((o) => o.id === id)
  const favs = s.outfits.filter((o) => o.favorite)
  const step = (d: number) => setYm(([y, m]) => (m + d < 1 ? [y - 1, 12] : m + d > 12 ? [y + 1, 1] : [y, m + d]))

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Journal</h1>
          <p className="page-sub">What you wore, and what you’d wear again.</p>
        </div>
        <button className="btn primary" onClick={() => setLogging(true)}><IconPlus /> Log an outfit</button>
      </header>
      <div className="chips" role="tablist">
        <button className="chip" role="tab" aria-selected={tab === 'calendar'} aria-pressed={tab === 'calendar'} onClick={() => setTab('calendar')}>Calendar</button>
        <button className="chip" role="tab" aria-selected={tab === 'favourites'} aria-pressed={tab === 'favourites'} onClick={() => setTab('favourites')}>Favourites ({favs.length})</button>
      </div>

      {tab === 'calendar' ? (
        <div className="grid2" style={{ marginTop: 18 }}>
          <section className="sheet tape" aria-label="Calendar">
            <div className="spread">
              <button className="icon-btn" aria-label="Previous month" onClick={() => step(-1)}><IconBack /></button>
              <p className="hand" style={{ margin: 0 }}>{monthName(ym[1])} {ym[0]}</p>
              <button className="icon-btn" aria-label="Next month" style={{ transform: 'scaleX(-1)' }} onClick={() => step(1)}><IconBack /></button>
            </div>
            <div className="cal">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => <span key={i} className="dow" aria-hidden="true">{d}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: n }, (_, i) => {
                const day = first + i
                return (
                  <button key={day} aria-pressed={picked === day} className={`${wornDays.has(day) ? 'worn' : ''} ${day === today ? 'today' : ''}`}
                    aria-label={`${shortDate(day)}${wornDays.has(day) ? ', outfit logged' : ''}`} onClick={() => setPicked(day)}>{i + 1}</button>
                )
              })}
            </div>
          </section>
          <section>
            <p className="hand" style={{ marginTop: 0 }}>{shortDate(picked)}</p>
            {entries.length === 0 ? <p className="muted">Nothing logged that day.</p> : entries.map((w) => {
              const o = outfitOf(w.outfitId)
              return (
                <div key={w.id} className="sheet" style={{ marginBottom: 14 }}>
                  <div className="spread">
                    <span>{[w.occasion && OCCASIONS[w.occasion].label, w.tempC !== undefined && `${Math.round(w.tempC)}°C`, w.rating && `${w.rating}/5`].filter(Boolean).join(', ')}</span>
                    <button className="icon-btn" aria-label="Remove entry" onClick={async () => { await store.deleteWear(w.id); toast('Entry removed') }}><IconTrash /></button>
                  </div>
                  {o && <OutfitStrip outfit={o} />}
                </div>
              )
            })}
          </section>
        </div>
      ) : favs.length === 0 ? (
        <div style={{ marginTop: 18 }}><Empty title="No favourites yet" body="Tap the heart on a suggested outfit to keep it here." /></div>
      ) : (
        <div className="masonry" style={{ marginTop: 18 }}>
          {favs.map((o) => (
            <div key={o.id} className="sheet tape blush">
              <div className="spread"><span>{o.occasion ? OCCASIONS[o.occasion].label : 'Outfit'}</span>
                <button className="icon-btn" aria-label="Remove from favourites" aria-pressed onClick={() => store.setOutfitFavorite(o.id, false)}><IconHeart filled /></button></div>
              <OutfitStrip outfit={o} />
            </div>
          ))}
        </div>
      )}
      {logging && <LogOutfit onClose={() => setLogging(false)} day={picked <= today ? picked : today} />}
    </div>
  )
}

function OutfitStrip({ outfit }: { outfit: Outfit }) {
  const s = useAppState()
  const items = outfit.itemIds.map((id) => s.items.find((i) => i.id === id)).filter((x) => !!x)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(70px, 1fr))', gap: 6, marginTop: 8 }}>
      {outfit.photoId && <Photo id={outfit.photoId} alt="Outfit photo" ratio="square" />}
      {items.map((i) => <Photo key={i!.id} id={i!.thumbId} alt={displayName(i!)} ratio="square" />)}
    </div>
  )
}

function LogOutfit({ onClose, day }: { onClose: () => void; day: number }) {
  const s = useAppState()
  const [sel, setSel] = useState<string[]>([])
  const [occasion, setOccasion] = useState<Occasion>(s.prefs.defaultOccasion)
  const [rating, setRating] = useState<number>()
  const [photo, setPhoto] = useState<File>()
  const [busy, setBusy] = useState(false)
  return (
    <Modal title={`Log an outfit for ${shortDate(day)}`} onClose={onClose}>
      <div className="row"><FilePick onFiles={([f]) => setPhoto(f)}><IconCamera /> {photo ? 'Change photo' : 'Add a photo (optional)'}</FilePick>{photo && <span className="muted">{photo.name.slice(0, 30)}</span>}</div>
      <div className="field"><span>Occasion</span><ChipSet single options={OCCASION_KEYS} selected={[occasion]} label={(o) => OCCASIONS[o].label} onToggle={setOccasion} /></div>
      <div className="field"><span>How did it feel?</span>
        <div className="chips">{[1, 2, 3, 4, 5].map((r) => <button key={r} className="chip" aria-pressed={rating === r} onClick={() => setRating(rating === r ? undefined : r)}>{r}</button>)}</div></div>
      <div className="field"><span>What you wore ({sel.length})</span>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(84px, 1fr))', gap: 8 }}>
          {s.items.filter((i) => !i.archived).map((i) => (
            <button key={i.id} type="button" aria-pressed={sel.includes(i.id)} aria-label={displayName(i)} onClick={() => setSel(sel.includes(i.id) ? sel.filter((x) => x !== i.id) : [...sel, i.id])}
              style={{ padding: 0, border: sel.includes(i.id) ? '3px solid var(--pin)' : '3px solid transparent', borderRadius: 4, background: 'none', cursor: 'pointer' }}>
              <Photo id={i.thumbId} alt="" ratio="square" />
            </button>
          ))}
        </div></div>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={busy || (!sel.length && !photo)} onClick={async () => {
          setBusy(true)
          try { await store.logOutfit({ itemIds: sel, day, occasion, rating, photo }); toast('Saved to your journal'); onClose() } catch (e) { toast((e as Error).message) } finally { setBusy(false) }
        }}>Save to journal</button>
      </div>
    </Modal>
  )
}
