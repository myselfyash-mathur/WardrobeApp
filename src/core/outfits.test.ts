import { describe, expect, it } from 'vitest'
import { day, item, wardrobe } from './fixtures.test-helpers'
import { pairAffinity } from './learner'
import { makeRaster } from './imageMath'
import { formalityCoherence, outfitKey, outfitProblems, recommend } from './recommender'
import { categoryMismatch, guessCategory } from './shape'
import { CATEGORY_KEYS, OCCASION_KEYS, slotOf, type ClothingItem, type FeedbackEntry } from './types'

const prefs = { favoriteColors: [], avoidColors: [], styles: [], unit: 'C' as const }

function rand(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

describe('complete outfits', () => {
  it('never suggests an incomplete outfit, across 300 random wardrobes, weathers and occasions', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = rand(seed)
      const n = 2 + Math.floor(r() * 22)
      const items: ClothingItem[] = Array.from({ length: n }, (_, k) =>
        item(`i${k}`, CATEGORY_KEYS[Math.floor(r() * CATEGORY_KEYS.length)]!, { formality: Math.floor(r() * 6), warmth: 1 + Math.floor(r() * 5), waterproof: r() < 0.2 }))
      const mean = -2 + r() * 38
      const res = recommend({ items, day: day(mean, r() < 0.3 ? 80 : 0), occasion: OCCASION_KEYS[Math.floor(r() * OCCASION_KEYS.length)]!, prefs, seed })
      const ctx = { ownsShoes: items.some((i) => slotOf(i) === 'SHOES'), needsOuter: res.needsOuter, ownsOuter: items.some((i) => slotOf(i) === 'OUTER') }
      for (const o of res.outfits) {
        const core = o.items.filter((i) => slotOf(i) !== 'ACCESSORY')
        expect(outfitProblems(core, ctx), `seed ${seed}: ${o.items.map((i) => i.category).join('+')}`).toEqual([])
      }
    }
  })
  it('names what is wrong with an incomplete outfit', () => {
    const jeans = item('j', 'BOTTOM'), sneakers = item('s', 'SHOES'), jeans2 = item('j2', 'BOTTOM')
    const ctx = { ownsShoes: true, needsOuter: false, ownsOuter: false }
    expect(outfitProblems([jeans, sneakers], ctx)).toEqual(['no top'])
    expect(outfitProblems([jeans, jeans2, item('t', 'TOP'), sneakers], ctx)).toEqual(['more than one bottom'])
    expect(outfitProblems([item('d', 'DRESS'), jeans, sneakers], ctx)).toEqual(['a dress plus separates'])
    expect(outfitProblems([item('t', 'TOP'), jeans], ctx)).toEqual(['no shoes'])
  })
  it('includes shoes whenever you own some, and a layer when the weather needs one', () => {
    const res = recommend({ items: wardrobe(), day: day(8, 85), occasion: 'CASUAL', prefs })
    expect(res.outfits.length).toBeGreaterThan(0)
    for (const o of res.outfits) {
      expect(o.items.some((i) => i.category === 'SHOES')).toBe(true)
      expect(o.items.some((i) => i.category === 'OUTERWEAR')).toBe(true)
    }
  })
  it('suggests adding shoes when there are none', () => {
    const res = recommend({ items: [item('t', 'TOP'), item('b', 'BOTTOM')], day: day(24), occasion: 'CASUAL', prefs })
    expect(res.tips.join(' ')).toMatch(/shoes/)
  })
  it('skips an optional jacket on a hot day', () => {
    const res = recommend({ items: wardrobe(), day: day(32), occasion: 'CASUAL', prefs })
    for (const o of res.outfits) expect(o.items.some((i) => i.category === 'OUTERWEAR')).toBe(false)
  })
})

describe('smarter scoring', () => {
  it('keeps dressiness consistent across pieces', () => {
    expect(formalityCoherence([item('a', 'TOP', { formality: 4 }), item('b', 'SHOES', { formality: 0 })])).toBeLessThan(0.6)
    expect(formalityCoherence([item('a', 'TOP', { formality: 3 }), item('b', 'SHOES', { formality: 3 })])).toBe(1)
    const items = [
      item('blazer-shirt', 'TOP', { formality: 4 }), item('suit-trousers', 'BOTTOM', { formality: 4 }),
      item('oxfords', 'SHOES', { formality: 4 }), item('gym-trainers', 'SHOES', { formality: 0, favorite: true }),
    ]
    const res = recommend({ items, day: day(22), occasion: 'WORK', prefs, count: 1 })
    expect(res.outfits[0]!.items.map((i) => i.id)).toContain('oxfords')
  })
  it('varies the outfits it shows instead of repeating one piece', () => {
    const items = [...['t1', 't2', 't3', 't4'].map((id) => item(id, 'TOP')), ...['b1', 'b2', 'b3'].map((id) => item(id, 'BOTTOM')), item('s1', 'SHOES'), item('s2', 'SHOES')]
    const res = recommend({ items, day: day(24), occasion: 'CASUAL', prefs, count: 4 })
    const tops = new Set(res.outfits.map((o) => o.items.find((i) => i.category === 'TOP')!.id))
    expect(tops.size).toBeGreaterThanOrEqual(3)
  })
  it('learns which pieces you like together', () => {
    const now = 1_800_000_000
    const fb = [
      { id: 'f1', itemIds: ['t1', 'b2', 's2'], kind: 'LIKE', occasion: 'CASUAL', createdAt: now },
      { id: 'f2', itemIds: ['t1', 'b2'], kind: 'WORN', occasion: 'CASUAL', createdAt: now },
      { id: 'f3', itemIds: ['t2', 'b1'], kind: 'DISLIKE', occasion: 'CASUAL', createdAt: now },
    ] as unknown as FeedbackEntry[]
    const pa = pairAffinity(fb, now)
    expect(pa[outfitKey(['t1', 'b2'])]!).toBeGreaterThan(0.5)
    expect(pa[outfitKey(['t2', 'b1'])]!).toBeLessThan(0)
  })
})

describe('garment type from the photo', () => {
  const bg: [number, number, number] = [245, 245, 240], ink: [number, number, number] = [30, 50, 110]
  const shape = (inside: (x: number, y: number) => boolean) => makeRaster(200, 200, (x, y) => (inside(x, y) ? ink : bg))
  it('recognises trousers by their two legs', () => {
    const g = guessCategory(shape((x, y) => y >= 20 && y < 185 && x >= 60 && x < 140 && !(y > 90 && x >= 96 && x < 104)))
    expect(g).toMatchObject({ category: 'BOTTOM', confident: true })
  })
  it('recognises shoes as wide and low', () => {
    expect(guessCategory(shape((x, y) => y >= 110 && y < 160 && x >= 30 && x < 170)).category).toBe('SHOES')
  })
  it('recognises a top by its shoulders and sleeves', () => {
    const g = guessCategory(shape((x, y) => (y >= 40 && y < 80 && x >= 25 && x < 175) || (y >= 40 && y < 160 && x >= 60 && x < 140)))
    expect(g.category).toBe('TOP')
  })
  it('recognises a long dress that widens downwards', () => {
    const g = guessCategory(shape((x, y) => { if (y < 10 || y > 190) return false; const half = 18 + (y - 10) * 0.22; return Math.abs(x - 100) < half }))
    expect(g.category).toBe('DRESS')
  })
  it('flags only mix-ups that break outfits', () => {
    expect(categoryMismatch({ category: 'TOP', detected: { category: 'BOTTOM', confident: true } })).toBe('BOTTOM')
    expect(categoryMismatch({ category: 'OUTERWEAR', detected: { category: 'TOP', confident: true } })).toBeUndefined()
    expect(categoryMismatch({ category: 'TOP', detected: { category: 'SHOES', confident: false } })).toBeUndefined()
  })
  it('admits when it cannot tell', () => {
    expect(guessCategory(makeRaster(100, 100, () => ink)).confident).toBe(false)
  })
})

describe('garment pairing rules', () => {
  const prefs = { favoriteColors: [], avoidColors: [], styles: [], unit: 'C' as const }
  it('avoids gym joggers with heels or a blazer', async () => {
    const { pairingFit } = await import('./recommender')
    expect(pairingFit([item('j', 'BOTTOM', { subtype: 'joggers' }), item('h', 'SHOES', { subtype: 'heels' })])).toBeLessThan(0.7)
    expect(pairingFit([item('k', 'TOP', { subtype: 'kurta' }), item('s', 'BOTTOM', { subtype: 'salwar' })])).toBeGreaterThan(1)
    expect(pairingFit([item('t', 'TOP', { subtype: 'tshirt' }), item('j', 'BOTTOM', { subtype: 'jeans' })])).toBe(1)
  })
  it('pairs a saree with juttis rather than running shoes', () => {
    const items = [
      item('saree', 'DRESS', { subtype: 'saree', formality: 4, color: 'RED' }),
      item('runners', 'SHOES', { subtype: 'sports-shoes', formality: 0, color: 'WHITE', favorite: true }),
      item('juttis', 'SHOES', { subtype: 'juttis', formality: 3, color: 'BEIGE' }),
    ]
    const res = recommend({ items, day: day(24), occasion: 'PARTY', prefs, count: 1 })
    expect(res.outfits[0]!.items.map((i) => i.id)).toContain('juttis')
  })
})
