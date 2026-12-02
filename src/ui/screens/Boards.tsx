import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { store, useAppState } from '../../data/store'
import { COLOR_FAMILIES, displayName, OCCASION_KEYS, OCCASIONS, type ClothingItem, type ColorFamily, type Inspiration, type Occasion, type StoredRegion } from '../../core/types'
import { SUBTYPES } from '../../style/labels'
import type { Part } from '../../style/recreate'
import { Empty, FilePick, MatchMark, Modal, Photo, toast } from '../components/Bits'
import { IconBack, IconCheck, IconDown, IconPlus, IconSpark, IconTrash, IconUp } from '../components/Icons'

export function Boards() {
  const s = useAppState()
  const nav = useNavigate()
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Style boards</h1>
          <p className="page-sub">Pin looks you love. Wardrobe learns the style and dresses you in it, from your own clothes.</p>
        </div>
        <button className="btn primary" onClick={() => setCreating(true)}><IconPlus /> New board</button>
      </header>
      {s.boards.length === 0 ? (
        <Empty title="Collect a look" body="Make a board like “Old-money summer” and add 5 to 30 photos of outfits you like: screenshots from Pinterest or Instagram work. The photos are analysed and encrypted on this device." action={<button className="btn primary" onClick={() => setCreating(true)}>Make my first board</button>} />
      ) : (
        <div className="masonry">
          {s.boards.map((b, i) => {
            const pics = s.inspirations.filter((x) => x.boardId === b.id)
            return (
              <Link key={b.id} to={`/boards/${b.id}`} className={`polaroid tape ${['', 'blush', 'blue'][i % 3]}`} style={{ paddingTop: 14 }}>
                <div className="board-cover">
                  {[0, 1, 2].map((k) => <Photo key={k} id={pics[k]?.thumbId} alt="" />)}
                </div>
                <div className="cap">{b.name}</div>
                <div className="meta">{pics.length} {pics.length === 1 ? 'look' : 'looks'}{s.prefs.activeBoardId === b.id ? ', dressing you today' : ''}</div>
              </Link>
            )
          })}
        </div>
      )}
      {creating && (
        <Modal title="New style board" onClose={() => setCreating(false)}>
          <label className="field"><span>Name</span><input className="input" autoFocus maxLength={60} value={name} placeholder="Old-money summer" onChange={(e) => setName(e.target.value)} /></label>
          <label className="field"><span>Note (optional)</span><input className="input" maxLength={500} value={note} placeholder="Where it’s from, what you like about it" onChange={(e) => setNote(e.target.value)} /></label>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setCreating(false)}>Cancel</button>
            <button className="btn primary" disabled={!name.trim()} onClick={async () => { const b = await store.createBoard(name, note || undefined); setCreating(false); setName(''); setNote(''); nav(`/boards/${b.id}`) }}>Create board</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function BoardDetail() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const s = useAppState()
  const board = s.boards.find((b) => b.id === id)
  const pics = s.inspirations.filter((x) => x.boardId === id)
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [occasion, setOccasion] = useState<Occasion | undefined>(undefined)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [remove, setRemove] = useState<string>()
  const [given, setGiven] = useState<Record<string, string>>({})

  const recs = useMemo(() => (board ? store.recreations(board.id, occasion) : []), [board, s.inspirations, s.items, s.forecast, occasion]) // eslint-disable-line react-hooks/exhaustive-deps
  const summary = useMemo(() => summarise(pics), [pics])
  const wants = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of recs) for (const x of r.missing) m.set(x.want, (m.get(x.want) ?? 0) + 1)
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)
  }, [recs])

  if (!board) return <div className="page"><p>This board no longer exists. <Link to="/boards">Back to boards</Link></p></div>
  const reading = pics.filter((p) => !p.look).length
  const add = async (files: File[]) => {
    setProgress({ done: 0, total: files.length })
    const errors = await store.addInspirations(board.id, files, (n) => setProgress({ done: n, total: files.length }))
    setProgress(undefined)
    const ok = Math.min(files.length, 40) - errors.length
    toast(errors.length ? `${ok} added. ${errors[0]}` : `${ok} ${ok === 1 ? 'look' : 'looks'} added`)
  }
  const counts = { tops: s.items.filter((i) => !i.archived && i.category === 'TOP').length, bottoms: s.items.filter((i) => !i.archived && i.category === 'BOTTOM').length, dresses: s.items.filter((i) => !i.archived && i.category === 'DRESS').length, shoes: s.items.filter((i) => !i.archived && i.category === 'SHOES').length }
  const act = async (lookItems: ClothingItem[], kind: 'WORN' | 'LIKE' | 'DISLIKE', key: string) => {
    const rec = store.evaluate(lookItems, occasion ?? s.prefs.defaultOccasion, board.id)
    if (!rec) return toast('Couldn’t score this outfit right now')
    await store.feedbackOn(rec, kind, occasion ?? s.prefs.defaultOccasion, undefined)
    setGiven((g) => ({ ...g, [key]: kind }))
    toast(kind === 'WORN' ? 'Logged in your journal' : kind === 'LIKE' ? 'Noted. More like this.' : 'Noted. Fewer like this.')
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="row">
          <button className="icon-btn" aria-label="Back to boards" onClick={() => nav('/boards')}><IconBack /></button>
          <div>
            <h1 className="page-title">{board.name}</h1>
            {board.note && <p className="page-sub">{board.note}</p>}
          </div>
        </div>
        <button className="icon-btn" aria-label="Delete board" onClick={() => setConfirmDelete(true)}><IconTrash /></button>
      </header>

      <div className="row">
        <FilePick multiple className="btn primary" onFiles={add}><IconPlus /> Add looks</FilePick>
        <button className="btn" aria-pressed={s.prefs.activeBoardId === board.id}
          onClick={() => { void store.updatePrefs({ activeBoardId: s.prefs.activeBoardId === board.id ? undefined : board.id }); toast(s.prefs.activeBoardId === board.id ? 'Today is back to your usual style' : `Today will dress you in “${board.name}”`) }}>
          <IconSpark /> {s.prefs.activeBoardId === board.id ? 'Dressing you on Today' : 'Use on Today'}
        </button>
      </div>
      {progress && (
        <div role="status" style={{ marginTop: 12 }}>
          <p className="hand" style={{ margin: '0 0 6px' }}>Reading look {Math.min(progress.done + 1, progress.total)} of {progress.total}: finding the top, bottom and shoes…</p>
          <div className="progress"><span style={{ width: `${(100 * progress.done) / progress.total}%` }} /></div>
        </div>
      )}
      {reading > 0 && !progress && <p className="muted" role="status">Reading {reading} older {reading === 1 ? 'look' : 'looks'} in the background…</p>}

      {pics.length === 0 ? (
        <div style={{ marginTop: 20 }}><Empty title="Pin a few looks" body="Screenshots of full outfits work best: one person, head to toe. Add 5 or more and each one is recreated from your own clothes." /></div>
      ) : (
        <>
          {summary && (
            <section className="sheet ruled tape blush" style={{ marginTop: 20 }} aria-label="What this style is made of">
              <p className="hand" style={{ marginTop: 0 }}>What this style is made of</p>
              <dl className="style-parts">
                {summary.parts.map((p) => (
                  <div key={p.label}><dt>{p.label}</dt><dd>{p.colours.map((c) => <span key={c} className="chip static"><span className="swatch" style={{ background: COLOR_FAMILIES[c].swatch }} />{COLOR_FAMILIES[c].label}</span>)}{p.kinds.length > 0 && <span className="muted"> {p.kinds.join(', ').toLowerCase()}</span>}</dd></div>
                ))}
              </dl>
              {summary.styles.length > 0 && <p>Feels: {summary.styles.join(', ')}</p>}
              {wants.length > 0 && (
                <p style={{ marginBottom: 0 }}><strong>To get closer:</strong> {wants.map(([w, n]) => `${w}${n > 1 ? ` (${n} looks)` : ''}`).join('; ')}.</p>
              )}
            </section>
          )}

          <h2 className="section-title">Your version of each look</h2>
          <div className="chips scroll" role="radiogroup" aria-label="Occasion">
            <button type="button" role="radio" aria-checked={!occasion} aria-pressed={!occasion} className="chip" onClick={() => setOccasion(undefined)}>Any occasion</button>
            {OCCASION_KEYS.map((o) => <button key={o} type="button" role="radio" aria-checked={occasion === o} aria-pressed={occasion === o} className="chip" onClick={() => setOccasion(o)}>{OCCASIONS[o].label}</button>)}
          </div>
          {recs.length === 0 ? (
            <p className="muted" style={{ marginTop: 14 }}>
              {counts.tops + counts.dresses === 0 || counts.bottoms + counts.dresses === 0
                ? `To recreate these looks, add ${[counts.tops + counts.dresses === 0 && 'tops', counts.bottoms + counts.dresses === 0 && 'bottoms', counts.shoes === 0 && 'shoes'].filter(Boolean).join(', ')} to your wardrobe.`
                : reading ? 'Reading the looks…' : 'None of these looks can be put together from your wardrobe yet.'}
            </p>
          ) : (
            <div className="recreations">
              {recs.map((r, i) => {
                const look = pics.find((p) => p.id === r.lookId)
                const key = r.items.map((x) => x.id).sort().join('|')
                return (
                  <article key={r.lookId} className={`sheet recreation tape ${['', 'blush', 'blue'][i % 3]}`}>
                    <MatchMark value={Math.round(r.score * 100)} />
                    <div className="pair">
                      <figure><Photo id={look?.thumbId} alt="The look you pinned" /><figcaption className="hand">The look</figcaption></figure>
                      <figure>
                        <div className="mine">
                          {r.pieces.map((p) => (
                            <div key={p.item.id} className="piece">
                              <Photo id={p.item.thumbId} alt="" ratio="square" />
                              <span className="label"><small>{PART_LABEL[p.part]} {p.match >= 0.3 ? `${Math.round(p.match * 100)}%` : "(closest)"}</small>{displayName(p.item)}</span>
                            </div>
                          ))}
                        </div>
                        <figcaption className="hand">From your wardrobe</figcaption>
                      </figure>
                    </div>
                    {r.missing.length > 0 && <p className="note">Closest you have. For a nearer match: {r.missing.map((m) => m.want).join(', ')}.</p>}
                    <div className="actions">
                      <button className="btn small primary" disabled={given[key] === 'WORN'} onClick={() => act(r.items, 'WORN', key)}><IconCheck /> {given[key] === 'WORN' ? 'Worn today' : 'Wear this'}</button>
                      <button className="icon-btn" aria-label="Like" aria-pressed={given[key] === 'LIKE'} onClick={() => act(r.items, 'LIKE', key)}><IconUp /></button>
                      <button className="icon-btn" aria-label="Dislike" aria-pressed={given[key] === 'DISLIKE'} onClick={() => act(r.items, 'DISLIKE', key)}><IconDown /></button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          <h2 className="section-title">The looks you pinned</h2>
          <div className="masonry dense">
            {pics.map((p) => (
              <button key={p.id} className="polaroid" style={{ border: 'none', cursor: 'pointer', textAlign: 'left' }} onClick={() => setRemove(p.id)} aria-label="Pinned look. Remove">
                <Photo id={p.thumbId} alt="" />
                <div className="meta" style={{ paddingTop: 6 }}>
                  {p.look ? [p.look.upper, p.look.lower, p.look.feet].map((r, k) => r.colors[0] && <span key={k} className="swatch" title={['Top', 'Bottom', 'Shoes'][k]} style={{ background: COLOR_FAMILIES[r.colors[0].family].swatch }} />) : <span className="muted">Reading…</span>}
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {remove && (
        <Modal title="Remove this look?" onClose={() => setRemove(undefined)}>
          <p>It’s deleted from this device and the style is re-learned without it.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setRemove(undefined)}>Keep</button>
            <button className="btn danger solid" onClick={async () => { await store.removeInspiration(remove); setRemove(undefined) }}>Remove</button>
          </div>
        </Modal>
      )}
      {confirmDelete && (
        <Modal title={`Delete “${board.name}”?`} onClose={() => setConfirmDelete(false)}>
          <p>The board and all its photos are permanently removed from this device. Your clothes are not affected.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
            <button className="btn danger solid" onClick={async () => { await store.deleteBoard(board.id); nav('/boards') }}>Delete board</button>
          </div>
        </Modal>
      )}
    </div>
  )
}

const PART_LABEL: Record<Part, string> = { top: 'Top', bottom: 'Bottom', dress: 'Dress', shoes: 'Shoes', layer: 'Layer' }

/** Board summary from the clothes in the photos (not their backgrounds): colours and kinds per part, and styles. */
function summarise(pics: Inspiration[]) {
  const looks = pics.map((p) => p.look).filter((l): l is NonNullable<typeof l> => !!l)
  if (!looks.length) return undefined
  const part = (label: string, pick: (l: (typeof looks)[number]) => StoredRegion, only?: (l: (typeof looks)[number]) => boolean) => {
    const cs = new Map<ColorFamily, number>(), ks = new Map<string, number>()
    for (const l of looks) {
      if (only && !only(l)) continue
      const r = pick(l)
      for (const c of r.colors) cs.set(c.family, (cs.get(c.family) ?? 0) + c.share)
      if (r.subtype) ks.set(SUBTYPES[r.subtype]!.label, (ks.get(SUBTYPES[r.subtype]!.label) ?? 0) + 1)
    }
    return { label, colours: [...cs.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c]) => c), kinds: [...ks.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k) }
  }
  const onePieces = looks.filter((l) => l.onePiece).length
  const parts = [
    part('Tops', (l) => l.upper, (l) => !l.onePiece),
    part('Bottoms', (l) => l.lower, (l) => !l.onePiece),
    ...(onePieces ? [part('Dresses', (l) => l.upper, (l) => l.onePiece)] : []),
    part('Shoes', (l) => l.feet),
  ].filter((p) => p.colours.length)
  const st = new Map<string, number>()
  for (const l of looks) for (const x of l.styles ?? []) st.set(x.id, (st.get(x.id) ?? 0) + x.p)
  return { parts, styles: [...st.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k) }
}
