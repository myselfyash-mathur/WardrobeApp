import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { store, useAppState } from '../../data/store'
import { orderForDisplay } from '../../core/recommender'
import { CATEGORIES, COLOR_FAMILIES, displayName, OCCASION_KEYS, OCCASIONS, type ColorFamily, type Occasion } from '../../core/types'
import { FEATURE_MODEL } from '../../style/engine'
import { Empty, FilePick, MatchMark, Modal, Photo, toast } from '../components/Bits'
import { IconBack, IconPlus, IconSpark, IconTrash } from '../components/Icons'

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
  const [progress, setProgress] = useState<string>()
  const [occasion, setOccasion] = useState<Occasion>(s.prefs.defaultOccasion)
  const [explore, setExplore] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [remove, setRemove] = useState<string>()

  const profile = useMemo(() => (board ? store.boardProfile(board.id) : undefined), [board, s.inspirations, s.embeddingModel]) // eslint-disable-line react-hooks/exhaustive-deps
  const gaps = useMemo(() => (board ? store.boardGaps(board.id) : []), [board, s.inspirations, s.items, s.embeddingModel]) // eslint-disable-line react-hooks/exhaustive-deps
  const looks = useMemo(() => {
    if (!board || !profile) return []
    const worn = new Set(s.wear.flatMap((w) => s.outfits.find((o) => o.id === w.outfitId)?.itemIds.map((x) => x) ?? []))
    const res = store.plan({ occasion, rainReady: false, seed: explore ? 7 : 0, exclude: [], boardId: board.id, count: 4 }).result.outfits
    // Explore: favour combinations built from pieces you haven't worn recently.
    return explore ? [...res].sort((a, b) => a.items.filter((i) => worn.has(i.id)).length - b.items.filter((i) => worn.has(i.id)).length) : res
  }, [board, profile, occasion, explore, s.items, s.feedback, s.wear, s.outfits])

  if (!board) return <div className="page"><p>This board no longer exists. <Link to="/boards">Back to boards</Link></p></div>
  const staleModel = pics.some((p) => p.embeddingModel !== (s.embeddingModel ?? FEATURE_MODEL))
  const add = async (files: File[]) => {
    setProgress(`Reading 0 of ${files.length}…`)
    const errors = await store.addInspirations(board.id, files, (n) => setProgress(`Reading ${n} of ${files.length}…`))
    setProgress(undefined)
    toast(errors.length ? `${files.length - errors.length} added. ${errors[0]}` : `${files.length} ${files.length === 1 ? 'look' : 'looks'} added`)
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
          <IconSpark /> {s.prefs.activeBoardId === board.id ? 'Dressing you today' : 'Use on Today'}
        </button>
        {progress && <span className="hand" role="status">{progress}</span>}
      </div>

      {pics.length === 0 ? (
        <div style={{ marginTop: 20 }}><Empty title="Add a few looks" body="5 or more photos give a clearer picture of the style. Full outfits work best." /></div>
      ) : (
        <>
          {profile && (
            <section className="sheet ruled tape blush" style={{ marginTop: 20 }} aria-label="What this style is made of">
              <p className="hand" style={{ marginTop: 0 }}>What this style is made of</p>
              <div className="row" style={{ alignItems: 'flex-end', gap: 12 }}>
                {Object.entries(profile.palette).slice(0, 6).map(([f, share]) => (
                  <div key={f} style={{ textAlign: 'center' }}>
                    <div className="paint" style={{ background: COLOR_FAMILIES[f as ColorFamily].swatch, height: 30 + Math.round((share ?? 0) * 60) }} />
                    <small>{COLOR_FAMILIES[f as ColorFamily].label}</small>
                  </div>
                ))}
              </div>
              {profile.tags.length > 0 && <p>Feels: {profile.tags.map((t) => t.label).join(', ')}</p>}
              <p className="muted" style={{ marginBottom: 0 }}>
                Learned from {profile.size} {profile.size === 1 ? 'look' : 'looks'}, grouped into {profile.centroids.length} {profile.centroids.length === 1 ? 'theme' : 'themes'}
                {s.embeddingModel === FEATURE_MODEL ? ' using colour and texture.' : ' with the on-device vision model.'}
                {staleModel && ' Re-reading older photos with the new model…'}
              </p>
              {gaps.length > 0 && (
                <p style={{ marginBottom: 0 }}><strong>Gap in your wardrobe:</strong> this style leans on {gaps.map((g) => COLOR_FAMILIES[g.family].label.toLowerCase()).join(' and ')}, and you don’t own a piece in {gaps.length === 1 ? 'that colour' : 'those colours'} yet.</p>
              )}
            </section>
          )}

          <h2 className="section-title">Dress me like this</h2>
          <div className="chips scroll" role="radiogroup" aria-label="Occasion">
            {OCCASION_KEYS.map((o) => <button key={o} type="button" role="radio" aria-checked={occasion === o} aria-pressed={occasion === o} className="chip" onClick={() => setOccasion(o)}>{OCCASIONS[o].label}</button>)}
            <button type="button" className="chip" aria-pressed={explore} onClick={() => setExplore(!explore)}><IconSpark /> Explore new combinations</button>
          </div>
          <div className="masonry outfits" style={{ marginTop: 16 }}>
            {looks.length === 0 && <p className="muted">Add tops, bottoms and shoes to your wardrobe to see looks in this style.</p>}
            {looks.map((rec, i) => (
              <article key={rec.key} className={`sheet outfit tape ${['', 'blush', 'blue'][i % 3]}`}>
                <MatchMark value={Math.round((rec.styleScore ?? 0) * 100)} />
                <h3>With the {displayName(orderForDisplay(rec.items)[0]!).toLowerCase()}</h3>
                <div className={`outfit-grid ${rec.items.length === 3 ? 'n3' : ''}`}>
                  {orderForDisplay(rec.items).map((it) => <div key={it.id} className="piece"><Photo id={it.thumbId} alt="" ratio="square" /><span className="label"><small>{CATEGORIES[it.category].label}</small>{displayName(it)}</span></div>)}
                </div>
                <ul className="notes">{rec.reasons.slice(0, 2).map((r) => <li key={r}>{r}</li>)}</ul>
              </article>
            ))}
          </div>

          <h2 className="section-title">The looks you pinned</h2>
          <div className="masonry dense">
            {pics.map((p) => (
              <button key={p.id} className="polaroid" style={{ border: 'none', cursor: 'pointer', textAlign: 'left' }} onClick={() => setRemove(p.id)} aria-label="Pinned look. Remove">
                <Photo id={p.thumbId} alt="" />
                <div className="meta" style={{ paddingTop: 6 }}>{p.colors.slice(0, 4).map((c) => <span key={c.family} className="swatch" style={{ background: COLOR_FAMILIES[c.family].swatch }} />)}</div>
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
