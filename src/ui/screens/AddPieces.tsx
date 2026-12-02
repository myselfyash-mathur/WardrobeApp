import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { store, useAppState } from '../../data/store'
import type { DuplicateMatch } from '../../core/duplicates'
import {
  CATEGORIES, CATEGORY_KEYS, COLOR_FAMILIES, COLOR_KEYS, displayName, PATTERNS,
  type Category, type ClothingItem, type ColorFamily, type EditableField, type Pattern,
} from '../../core/types'
import type { GarmentDetection } from '../../style/detect'
import { SUBTYPES, subtypesIn } from '../../style/labels'
import { FilePick, Photo, toast } from '../components/Bits'
import { IconBack, IconCamera, IconPlus, IconTrash } from '../components/Icons'

interface Draft { item: ClothingItem; detection: GarmentDetection; duplicate?: DuplicateMatch; confirmed: boolean; edited: Set<EditableField> }

/** Add one or many photos: each is read on this device and shown as a card to check before saving. */
export function AddPieces() {
  const nav = useNavigate()
  const s = useAppState()
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [errors, setErrors] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const live = useRef<Draft[]>([])
  live.current = drafts
  const saved = useRef(false)
  // Leaving without saving deletes the encrypted photos of unsaved drafts.
  useEffect(() => () => { if (!saved.current) for (const d of live.current) void store.discardDraft(d.item) }, [])

  const add = async (files: File[]) => {
    setErrors([])
    const list = files.slice(0, 30)
    if (files.length > 30) setErrors(['Up to 30 photos at a time. The first 30 were added.'])
    for (const [n, f] of list.entries()) {
      setProgress({ done: n, total: list.length })
      try {
        const r = await store.addItem(f)
        setDrafts((ds) => [...ds, { item: r.item, detection: r.detection, duplicate: r.duplicate, confirmed: r.detection.categoryConfident, edited: new Set() }])
      } catch (e) { setErrors((x) => [...x, `${f.name.slice(0, 40)}: ${(e as Error).message}`]) }
    }
    setProgress(undefined)
  }
  const update = (id: string, patch: Partial<ClothingItem>, fields: EditableField[], confirm = false) =>
    setDrafts((ds) => ds.map((d) => (d.item.id === id ? { ...d, item: { ...d.item, ...patch }, confirmed: d.confirmed || confirm, edited: new Set([...d.edited, ...fields]) } : d)))
  const remove = async (d: Draft) => { await store.discardDraft(d.item); setDrafts((ds) => ds.filter((x) => x.item.id !== d.item.id)) }
  const pending = drafts.filter((d) => !d.confirmed).length
  const saveAll = async () => {
    setSaving(true)
    saved.current = true
    for (const d of drafts) await store.saveItem({ ...d.item, edited: [...d.edited] })
    toast(drafts.length === 1 ? 'Added to your wardrobe' : `${drafts.length} pieces added`)
    nav('/closet')
  }

  return (
    <div className="page">
      <header className="page-head">
        <div className="row">
          <button className="icon-btn" aria-label="Back" onClick={() => nav(-1)}><IconBack /></button>
          <div>
            <h1 className="page-title">Add pieces</h1>
            <p className="page-sub">One piece per photo, on a plain background. You can pick many at once.</p>
          </div>
        </div>
      </header>

      {s.model.state === 'loading' && (
        <div className="banner info" role="status" style={{ marginBottom: 14 }}>
          <span>Downloading the style model ({Math.round((100 * s.model.loaded) / s.model.total)}%). Photos added now are re-checked automatically once it’s ready.</span>
        </div>
      )}

      <div className="sheet ruled tape" style={{ textAlign: 'center', padding: drafts.length ? '16px' : '30px 18px' }}>
        {!drafts.length && <p className="hand" style={{ marginTop: 0 }}>Lay each piece flat or hang it, in daylight, on a plain sheet or wall.</p>}
        <div className="row" style={{ justifyContent: 'center' }}>
          <FilePick className="btn primary" multiple onFiles={add}><IconPlus /> {drafts.length ? 'Add more photos' : 'Choose photos'}</FilePick>
          <FilePick capture onFiles={add}><IconCamera /> Take a photo</FilePick>
        </div>
        {progress && (
          <div role="status" style={{ marginTop: 12 }}>
            <p className="hand" style={{ margin: '0 0 6px' }}>Reading photo {progress.done + 1} of {progress.total}…</p>
            <div className="progress"><span style={{ width: `${(100 * progress.done) / progress.total}%` }} /></div>
          </div>
        )}
        {!drafts.length && <p className="muted" style={{ marginBottom: 0 }}>Each photo is checked, re-drawn without location data, and encrypted on this device before anything else happens.</p>}
        {errors.map((e) => <p key={e} role="alert" style={{ color: 'var(--pin)', marginBottom: 0 }}>{e}</p>)}
      </div>

      {drafts.length > 0 && (
        <>
          <div className="review-grid">
            {drafts.map((d) => <DraftCard key={d.item.id} d={d} update={update} remove={() => remove(d)} />)}
          </div>
          <div className="save-bar">
            <span>{pending ? `Pick the type for ${pending} ${pending === 1 ? 'piece' : 'pieces'} to save.` : `${drafts.length} ${drafts.length === 1 ? 'piece' : 'pieces'} ready.`}</span>
            <button className="btn primary" disabled={!!pending || saving || !!progress} onClick={saveAll}>{saving ? 'Saving…' : drafts.length === 1 ? 'Save to wardrobe' : `Save all ${drafts.length}`}</button>
          </div>
        </>
      )}
    </div>
  )
}

function DraftCard({ d, update, remove }: { d: Draft; update: (id: string, p: Partial<ClothingItem>, f: EditableField[], confirm?: boolean) => void; remove: () => void }) {
  const { item, detection } = d
  const [colours, setColours] = useState(false)
  const subs = subtypesIn([item.category])
  return (
    <article className={`sheet draft ${d.confirmed ? '' : 'needs'}`} aria-label={displayName(item)}>
      <div className="draft-photo"><Photo id={item.thumbId} alt="" ratio="square" /></div>
      <div className="draft-body">
        <div className="spread">
          <strong>{d.confirmed ? displayName(item) : 'What is this?'}</strong>
          <button className="icon-btn" aria-label="Remove this photo" onClick={remove}><IconTrash /></button>
        </div>
        <div className="grid2" style={{ gap: 8 }}>
          <label className="field compact"><span>Type</span>
            <select className="select" value={d.confirmed ? item.category : ''} onChange={(e) => {
              const c = e.target.value as Category
              const keepSub = item.subtype && SUBTYPES[item.subtype]?.category === c
              update(item.id, { category: c, subtype: keepSub ? item.subtype : undefined }, ['category'], true)
            }}>
              {!d.confirmed && <option value="" disabled>Choose…</option>}
              {CATEGORY_KEYS.map((c) => <option key={c} value={c}>{CATEGORIES[c].label}</option>)}
            </select></label>
          <label className="field compact"><span>Kind</span>
            <select className="select" value={item.subtype ?? ''} onChange={(e) => {
              const st = SUBTYPES[e.target.value]
              update(item.id, st ? { subtype: st.id, formality: st.formality, warmth: Math.max(1, st.warmth), occasions: st.occasions, waterproof: !!st.waterproof || item.waterproof } : { subtype: undefined }, ['subtype'], true)
            }}>
              <option value="">Not sure</option>
              {subs.map((id) => <option key={id} value={id}>{SUBTYPES[id]!.label}</option>)}
            </select></label>
        </div>
        <div className="row" style={{ gap: 6, marginTop: 6 }}>
          {item.colors.map((c) => <span key={c.family} className="chip static"><span className="swatch" style={{ background: COLOR_FAMILIES[c.family].swatch }} />{COLOR_FAMILIES[c.family].label}</span>)}
          <button className="btn small quiet" onClick={() => setColours(!colours)} aria-expanded={colours}>{colours ? 'Done' : 'Fix colours'}</button>
          <select className="select inline" aria-label="Pattern" value={item.pattern} onChange={(e) => update(item.id, { pattern: e.target.value as Pattern }, ['pattern'])}>
            {(Object.keys(PATTERNS) as Pattern[]).map((p) => <option key={p} value={p}>{PATTERNS[p]}</option>)}
          </select>
        </div>
        {colours && (
          <div className="chips" style={{ marginTop: 6 }}>
            {COLOR_KEYS.map((c: ColorFamily) => {
              const on = item.colors.some((x) => x.family === c)
              return <button key={c} className="chip" aria-pressed={on} onClick={() => update(item.id, { colors: on ? item.colors.filter((x) => x.family !== c) : [...item.colors, { rgb: 0, family: c, share: item.colors.length ? 0.2 : 1 }] }, ['colors'])}>
                <span className="swatch" style={{ background: COLOR_FAMILIES[c].swatch }} />{COLOR_FAMILIES[c].label}</button>
            })}
          </div>
        )}
        {d.duplicate && <p className="note warn">{d.duplicate.kind === 'exact' ? 'You already added this exact photo.' : 'Looks like something already in your wardrobe.'} <Link to={`/item/${d.duplicate.item.id}`}>See it</Link>, or remove this card.</p>}
        {detection.checks.map((c) => <p key={c.message} className="note">{c.message}</p>)}
        {item.material && <p className="muted" style={{ margin: '6px 0 0', fontSize: '0.85rem' }}>Looks like {item.material.toLowerCase()}.</p>}
      </div>
    </article>
  )
}
