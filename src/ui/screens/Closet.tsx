import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { categoryMismatch } from '../../core/shape'
import { store, useAppState } from '../../data/store'
import { duplicateGroups } from '../../core/duplicates'
import { CATEGORIES, CATEGORY_KEYS, COLOR_FAMILIES, COLOR_KEYS, displayName, type Category, type ColorFamily, type ClothingItem } from '../../core/types'
import { Chip, ChipSet, Empty, Modal, Photo, toast, toggle } from '../components/Bits'
import { IconHeart, IconPlus, IconSearch } from '../components/Icons'

export function Closet() {
  const s = useAppState()
  const [q, setQ] = useState('')
  const [cats, setCats] = useState<Category[]>([])
  const [colors, setColors] = useState<ColorFamily[]>([])
  const [favOnly, setFavOnly] = useState(false)
  const [archived, setArchived] = useState(false)
  const [dupes, setDupes] = useState<ClothingItem[][]>()
  const [params] = useSearchParams()
  const [check, setCheck] = useState(params.get('check') === '1')
  const isOdd = (i: ClothingItem) => !!!!categoryMismatch(i)
  const oddCount = s.items.filter((i) => !i.archived && isOdd(i)).length

  const shown = useMemo(() => s.items.filter((i) => {
    if (i.archived !== archived) return false
    if (favOnly && !i.favorite) return false
    if (check && !isOdd(i)) return false
    if (cats.length && !cats.includes(i.category)) return false
    if (colors.length && !i.colors.some((c) => colors.includes(c.family))) return false
    if (q.trim()) {
      const hay = [displayName(i), i.brand, i.material, i.notes, i.size, CATEGORIES[i.category].label, ...i.colors.map((c) => COLOR_FAMILIES[c.family].label)].join(' ').toLowerCase()
      if (!q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w))) return false
    }
    return true
  }), [s.items, q, cats, colors, favOnly, archived, check])

  const count = s.items.filter((i) => !i.archived).length
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-title">Wardrobe</h1>
          <p className="page-sub">{count} {count === 1 ? 'piece' : 'pieces'}, encrypted on this device</p>
        </div>
        <button className="btn small" onClick={() => setDupes(duplicateGroups(s.items.filter((i) => !i.archived)))}>Find duplicates</button>
      </header>

      <label className="field" style={{ marginTop: 0 }}>
        <span className="sr-only">Search</span>
        <div style={{ position: 'relative' }}>
          <span style={{ position: 'absolute', left: 12, top: 12, width: 20, color: 'var(--graphite)' }}><IconSearch /></span>
          <input className="input" style={{ paddingLeft: 40 }} placeholder="Search name, brand, colour, notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </label>
      <ChipSet scroll options={CATEGORY_KEYS} selected={cats} label={(c) => CATEGORIES[c].label} onToggle={(c) => setCats(toggle(cats, c))} />
      <div className="chips scroll" style={{ marginTop: 8 }}>
        {(oddCount > 0 || check) && <Chip on={check} onClick={() => setCheck(!check)}>Needs a check ({oddCount})</Chip>}
        <Chip on={favOnly} onClick={() => setFavOnly(!favOnly)}>Favourites</Chip>
        <Chip on={archived} onClick={() => setArchived(!archived)}>Archived</Chip>
        {COLOR_KEYS.map((c) => <Chip key={c} on={colors.includes(c)} swatch={c} onClick={() => setColors(toggle(colors, c))}>{COLOR_FAMILIES[c].label}</Chip>)}
      </div>

      <div style={{ marginTop: 20 }}>
        {s.items.length === 0 ? (
          <Empty title="Nothing here yet" body="Photograph one piece on a plain background, or pick from your gallery. Location data is removed and the photo is encrypted." action={<Link className="btn primary" to="/item/new">Add your first piece</Link>} />
        ) : shown.length === 0 ? (
          <Empty title="No matches" body="Try fewer filters." action={<button className="btn" onClick={() => { setQ(''); setCats([]); setColors([]); setFavOnly(false); setArchived(false); setCheck(false) }}>Clear filters</button>} />
        ) : (
          <div className="masonry dense">
            {shown.map((i) => (
              <Link key={i.id} to={`/item/${i.id}`} className="polaroid">
                <Photo id={i.thumbId} alt="" ratio={i.category === 'SHOES' || i.category === 'BAG' || i.category === 'ACCESSORY' ? 'square' : 'tall'} />
                <div className="cap">{displayName(i)}</div>
                <div className="meta">
                  {i.colors.slice(0, 3).map((c) => <span key={c.family} className="swatch" style={{ background: COLOR_FAMILIES[c.family].swatch }} />)}
                  <span>{CATEGORIES[i.category].label}</span>
                  {isOdd(i) && <span className="flag inline" title={`Photo looks like ${CATEGORIES[categoryMismatch(i)!].label.toLowerCase()}`}>?</span>}
                  {i.favorite && <span style={{ marginLeft: 'auto', width: 16, color: 'var(--pin)' }} aria-label="Favourite"><IconHeart filled /></span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
      <Link to="/item/new" className="btn primary fab"><IconPlus /> Add pieces</Link>

      {dupes && (
        <Modal title="Possible duplicates" onClose={() => setDupes(undefined)}>
          {dupes.length === 0 ? <p>No duplicates found.</p> : dupes.map((g) => g.slice(1).map((other) => (
            <div key={other.id} className="row" style={{ borderTop: '1px solid var(--rule)', padding: '12px 0' }}>
              <div style={{ width: 72 }}><Photo id={g[0]!.thumbId} alt={displayName(g[0]!)} ratio="square" /></div>
              <div style={{ width: 72 }}><Photo id={other.thumbId} alt={displayName(other)} ratio="square" /></div>
              <div className="row" style={{ flex: 1, justifyContent: 'flex-end' }}>
                <button className="btn small" onClick={async () => { await store.mergeItems(g[0]!.id, other.id); setDupes(undefined); toast('Merged') }}>Merge</button>
                <button className="btn small danger" onClick={async () => { await store.deleteItem(other.id); setDupes(undefined); toast('Deleted the copy') }}>Delete copy</button>
              </div>
            </div>
          )))}
        </Modal>
      )}
    </div>
  )
}
