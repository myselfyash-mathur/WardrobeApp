import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { categoryMismatch } from '../../core/shape'
import { store, useAppState } from '../../data/store'
import type { DuplicateMatch } from '../../core/duplicates'
import {
  CATEGORIES, CATEGORY_DEFAULTS, CATEGORY_KEYS, type Category, type EditableField, COLOR_FAMILIES, COLOR_KEYS, displayName, OCCASION_KEYS, OCCASIONS, PATTERNS, SEASONS, WEATHER_TAGS,
  type ClothingItem, type Pattern, type Season, type WeatherTag,
} from '../../core/types'
import { ChipSet, FilePick, Modal, Photo, toast, toggle } from '../components/Bits'
import { SUBTYPES, subtypesIn } from '../../style/labels'
import { IconBack, IconCamera, IconHeart, IconTrash } from '../components/Icons'

const FORMALITY = ['Athletic', 'Very casual', 'Casual', 'Smart casual', 'Business', 'Formal']
const WARMTH = ['', 'Very light', 'Light', 'Medium', 'Warm', 'Very warm']

export function ItemEditor() {
  const { id } = useParams()
  const nav = useNavigate()
  const s = useAppState()
  const existing = id ? s.items.find((i) => i.id === id) : undefined
  const [draft, setDraft] = useState<ClothingItem | undefined>(existing)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [dup, setDup] = useState<DuplicateMatch>()
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [picked, setPicked] = useState(false)
  const saved = useRef(false)
  const isNew = !id

  const draftRef = useRef(draft)
  draftRef.current = draft
  useEffect(() => { if (existing) setDraft(existing) }, [existing?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Leaving "add" without saving must not leave an encrypted photo behind (runs on unmount only).
  useEffect(() => () => { const d = draftRef.current; if (isNew && d && !saved.current) void store.discardDraft(d) }, [isNew])

  const onFile = async ([file]: File[]) => {
    if (!file) return
    setBusy(true); setError(undefined)
    try {
      if (draft && isNew) await store.discardDraft(draft)
      const r = await store.addItem(file)
      setDraft(r.item); setDup(r.duplicate); setPicked(false)
    } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const set = (p: Partial<ClothingItem>) => setDraft((d) => (d ? { ...d, ...p } : d))
  // Changing an automatic field by hand protects it from later re-analysis.
  const setF = (p: Partial<ClothingItem>, f: EditableField[]) =>
    setDraft((d) => (d ? { ...d, ...p, edited: [...new Set([...(d.edited ?? []), ...f])] } : d))
  const needsPick = isNew && !!draft && !picked && !draft.detected?.confident
  const chooseCategory = (c: Category) => {
    setPicked(true)
    const keepSub = draft?.subtype && SUBTYPES[draft.subtype]?.category === c
    setF(isNew ? { category: c, ...CATEGORY_DEFAULTS[c], subtype: keepSub ? draft?.subtype : undefined } : { category: c, subtype: keepSub ? draft?.subtype : undefined }, ['category'])
  }
  const mismatch = !isNew && draft ? categoryMismatch(draft) : undefined
  const save = async () => { if (!draft) return; saved.current = true; await store.saveItem(draft); toast(isNew ? 'Added to your wardrobe' : 'Saved'); nav('/closet') }

  if (id && !existing) return <div className="page"><p>This piece no longer exists. <Link to="/closet">Back to wardrobe</Link></p></div>

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <header className="page-head">
        <div className="row">
          <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)}><IconBack /></button>
          <h1 className="page-title">{isNew ? 'Add a piece' : draft ? displayName(draft) : ''}</h1>
        </div>
        {draft && !isNew && (
          <button className="icon-btn" aria-label={draft.favorite ? 'Remove from favourites' : 'Mark as favourite'} aria-pressed={draft.favorite} onClick={() => set({ favorite: !draft.favorite })}><IconHeart filled={draft.favorite} /></button>
        )}
      </header>

      {!draft && (
        <div className="sheet ruled tape" style={{ textAlign: 'center', padding: '34px 18px' }}>
          <p className="hand">One piece, plain background, good light.</p>
          <p className="muted">The photo is checked, resized and re-saved on this device so location data and anything hidden in the file is removed. Then it’s encrypted.</p>
          <div className="row" style={{ justifyContent: 'center', marginTop: 14 }}>
            <FilePick className="btn primary" capture onFiles={onFile}><IconCamera /> Take a photo</FilePick>
            <FilePick onFiles={onFile}>Choose from gallery</FilePick>
          </div>
          {busy && <p className="hand" role="status">Looking at the colours…</p>}
          {error && <p role="alert" style={{ color: 'var(--pin)' }}>{error}</p>}
        </div>
      )}

      {draft && (
        <div className="grid2">
          <div>
            <div className="polaroid tape blush" style={{ transform: 'rotate(-1deg)' }}>
              <Photo id={draft.imageId} alt={needsPick ? 'New piece' : displayName(draft)} />
              <div className="cap">{needsPick ? 'New piece' : displayName(draft)}</div>
            </div>
            {isNew && <div style={{ marginTop: 12 }}><FilePick onFiles={onFile}>Use a different photo</FilePick></div>}
          </div>
          <div className="sheet">
            {dup && isNew && (
              <div className="banner" style={{ marginBottom: 14 }}>
                <div>
                  <strong>{dup.kind === 'exact' ? 'You’ve already added this exact photo.' : 'This looks like something you already have.'}</strong>
                  <div className="row" style={{ marginTop: 8 }}>
                    <div style={{ width: 54 }}><Photo id={dup.item.thumbId} alt={displayName(dup.item)} ratio="square" /></div>
                    <button className="btn small" onClick={() => { saved.current = true; void store.discardDraft(draft); nav(`/item/${dup.item.id}`) }}>Open that one</button>
                    <button className="btn small quiet" onClick={() => setDup(undefined)}>Keep both</button>
                  </div>
                </div>
              </div>
            )}
            <div className={`field ${needsPick ? 'attention' : ''}`}><span>What is it?</span>
              <small>{needsPick ? 'Couldn’t tell from the photo. Pick one so outfits come out complete.'
                : isNew && draft.detected?.confident && !picked ? `Looks like ${CATEGORIES[draft.category].label.toLowerCase()} from its shape. Change it if not.` : 'Decides where it goes in an outfit.'}</small>
              <ChipSet single options={CATEGORY_KEYS} selected={needsPick ? [] : [draft.category]} label={(c) => CATEGORIES[c].label} onToggle={chooseCategory} /></div>
            <label className="field"><span>Kind</span>
              <select className="select" value={draft.subtype ?? ''} onChange={(e) => {
                const st = SUBTYPES[e.target.value]
                setF(st ? { subtype: st.id, formality: st.formality, warmth: Math.max(1, st.warmth), occasions: st.occasions } : { subtype: undefined }, ['subtype'])
              }}>
                <option value="">Not sure</option>
                {subtypesIn([draft.category]).map((id) => <option key={id} value={id}>{SUBTYPES[id]!.label}</option>)}
              </select>
              <small>Sets sensible dressiness, warmth and occasions. You can still change them below.</small></label>
            {mismatch && (
              <div className="banner" role="note" style={{ marginBottom: 10 }}>
                <span>This photo looks like <strong>{CATEGORIES[mismatch].label.toLowerCase()}</strong>, but it’s saved as {CATEGORIES[draft.category].label.toLowerCase()}. That can make outfits incomplete.</span>
                <button className="btn small" onClick={() => chooseCategory(mismatch)}>Make it {CATEGORIES[mismatch].label.toLowerCase()}</button>
              </div>
            )}
            <label className="field"><span>Name</span><input className="input" value={draft.name ?? ''} placeholder="Linen shirt, Chelsea boots…" maxLength={120} onChange={(e) => set({ name: e.target.value || undefined })} /></label>
            <div className="field"><span>Colours</span><small>Detected from the photo. Tap to change.</small>
              <ChipSet swatches options={COLOR_KEYS} selected={draft.colors.map((c) => c.family)} label={(c) => COLOR_FAMILIES[c].label}
                onToggle={(c) => setF({ colors: draft.colors.some((x) => x.family === c) ? draft.colors.filter((x) => x.family !== c) : [...draft.colors, { rgb: 0, family: c, share: draft.colors.length ? 0.2 : 1 }] }, ['colors'])} /></div>
            <div className="field"><span>Pattern</span>
              <ChipSet single options={Object.keys(PATTERNS) as Pattern[]} selected={[draft.pattern]} label={(p) => PATTERNS[p]} onToggle={(p) => setF({ pattern: p }, ['pattern'])} /></div>
            <label className="field"><span>How dressy: {FORMALITY[draft.formality]}</span>
              <input className="range" type="range" min={0} max={5} value={draft.formality} onChange={(e) => setF({ formality: Number(e.target.value) }, ['formality'])} /></label>
            <label className="field"><span>How warm: {WARMTH[draft.warmth]}</span>
              <input className="range" type="range" min={1} max={5} value={draft.warmth} onChange={(e) => setF({ warmth: Number(e.target.value) }, ['warmth'])} /></label>
            <label className="switch"><span><strong>Rain-safe</strong><br /><small className="muted">Waterproof coat or shoes, used on rainy days</small></span>
              <input type="checkbox" checked={draft.waterproof} onChange={(e) => set({ waterproof: e.target.checked })} /></label>
            <div className="field"><span>Occasions</span>
              <ChipSet options={OCCASION_KEYS} selected={draft.occasions} label={(o) => OCCASIONS[o].label} onToggle={(o) => setF({ occasions: toggle(draft.occasions, o) }, ['occasions'])} /></div>
            <div className="field"><span>Seasons</span>
              <ChipSet options={Object.keys(SEASONS) as Season[]} selected={draft.seasons} label={(x) => SEASONS[x]} onToggle={(x) => set({ seasons: toggle(draft.seasons, x) })} /></div>
            <div className="field"><span>Good for weather</span>
              <ChipSet options={Object.keys(WEATHER_TAGS) as WeatherTag[]} selected={draft.weather} label={(x) => WEATHER_TAGS[x]} onToggle={(x) => set({ weather: toggle(draft.weather, x) })} /></div>
            <div className="grid2" style={{ gap: 10 }}>
              <label className="field"><span>Brand</span><input className="input" maxLength={80} value={draft.brand ?? ''} onChange={(e) => set({ brand: e.target.value || undefined })} /></label>
              <label className="field"><span>Size</span><input className="input" maxLength={40} value={draft.size ?? ''} onChange={(e) => set({ size: e.target.value || undefined })} /></label>
            </div>
            <label className="field"><span>Material</span><input className="input" maxLength={80} value={draft.material ?? ''} onChange={(e) => setF({ material: e.target.value || undefined }, ['material'])} /></label>
            <label className="field"><span>Notes</span><textarea className="textarea" maxLength={1000} value={draft.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></label>
            <div className="spread" style={{ marginTop: 18 }}>
              {!isNew ? (
                <div className="row">
                  <button className="btn small" onClick={async () => { await store.saveItem({ ...draft, archived: !draft.archived }); toast(draft.archived ? 'Back in your wardrobe' : 'Archived'); nav('/closet') }}>{draft.archived ? 'Unarchive' : 'Archive'}</button>
                  <button className="btn small danger" onClick={() => setConfirmDelete(true)}><IconTrash /> Delete</button>
                </div>
              ) : <span />}
              <button className="btn primary" onClick={save} disabled={needsPick} title={needsPick ? 'Pick what it is first' : undefined}>{isNew ? 'Save to wardrobe' : 'Save changes'}</button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && draft && (
        <Modal title="Delete this piece?" onClose={() => setConfirmDelete(false)}>
          <p>The photo and details are permanently removed from this device.</p>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn" onClick={() => setConfirmDelete(false)}>Keep it</button>
            <button className="btn danger solid" onClick={async () => { saved.current = true; await store.deleteItem(draft.id); toast('Deleted'); nav('/closet') }}>Delete</button>
          </div>
        </Modal>
      )}
    </div>
  )
}
