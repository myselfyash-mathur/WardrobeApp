import { describe, expect, it } from 'vitest'
import { item, swatchRgb, wardrobe, day } from '../core/fixtures.test-helpers'
import { recommend, outfitProblems } from '../core/recommender'
import type { ColorFamily, Inspiration, StoredRegion } from '../core/types'
import { outfitVsBoard, recreateBoard, recreateLook } from './recreate'

const region = (family: ColorFamily, subtype?: string): StoredRegion => ({ colors: [{ rgb: swatchRgb(family), family, share: 1 }], box: [0, 0, 1, 1], subtype })
const lookOf = (id: string, upper: StoredRegion, lower: StoredRegion, feet: StoredRegion, onePiece = false): Inspiration => ({
  id, boardId: 'b', imageId: 'i', thumbId: 't', colors: [], embedding: [], embeddingModel: 'features-v1', createdAt: 0,
  look: { version: 1, model: 'features-v1', upper, lower, feet, onePiece },
})
const closet = [
  item('white-shirt', 'TOP', { color: 'WHITE', subtype: 'shirt-casual', formality: 2 }),
  item('black-tee', 'TOP', { color: 'BLACK', subtype: 'tshirt', formality: 1 }),
  item('navy-polo', 'TOP', { color: 'NAVY', subtype: 'polo', formality: 2 }),
  item('beige-chinos', 'BOTTOM', { color: 'BEIGE', subtype: 'chinos', formality: 2 }),
  item('blue-jeans', 'BOTTOM', { color: 'BLUE', subtype: 'jeans', formality: 1 }),
  item('black-skirt', 'BOTTOM', { color: 'BLACK', subtype: 'skirt', formality: 2 }),
  item('brown-loafers', 'SHOES', { color: 'BROWN', subtype: 'loafers', formality: 3 }),
  item('white-sneakers', 'SHOES', { color: 'WHITE', subtype: 'sneakers', formality: 1 }),
  item('green-dress', 'DRESS', { color: 'GREEN', subtype: 'dress', formality: 2 }),
]

describe('recreating a pinned look', () => {
  it('picks the matching piece for each part of the photo', () => {
    const r = recreateLook(lookOf('old-money', region('WHITE', 'shirt-casual'), region('BEIGE', 'trousers'), region('BROWN', 'loafers')), closet)!
    expect(r.items.map((i) => i.id).sort()).toEqual(['beige-chinos', 'brown-loafers', 'white-shirt'])
    expect(r.missing).toEqual([])
    expect(r.score).toBeGreaterThan(0.7)
  })
  it('uses garment type, not just colour: black jeans look gets jeans over a black skirt', () => {
    const r = recreateLook(lookOf('street', region('BLACK', 'tshirt'), region('BLUE', 'jeans'), region('WHITE', 'sneakers')), closet)!
    expect(r.items.map((i) => i.id).sort()).toEqual(['black-tee', 'blue-jeans', 'white-sneakers'])
  })
  it('says what is missing for a closer match', () => {
    const r = recreateLook(lookOf('red', region('RED', 'blouse'), region('BEIGE', 'wide-leg'), region('BROWN', 'loafers')), closet)!
    expect(r.missing.map((m) => m.want)).toContain('red blouse')
    expect(r.items).toHaveLength(3)
  })
  it('recreates a one-piece look with a dress', () => {
    const r = recreateLook(lookOf('dress', region('GREEN', 'dress'), region('GREEN', 'dress'), region('WHITE', 'sneakers'), true), closet)!
    expect(r.items.map((i) => i.id).sort()).toEqual(['green-dress', 'white-sneakers'])
  })
  it('always returns complete outfits', () => {
    const looks = [lookOf('a', region('WHITE'), region('BEIGE'), region('BROWN')), lookOf('b', region('PINK'), region('NAVY'), region('BLACK')), lookOf('c', region('GREEN'), region('GREEN'), region('WHITE'), true)]
    for (const r of recreateBoard(looks, closet)) expect(outfitProblems(r.items, { ownsShoes: true, needsOuter: false, ownsOuter: false })).toEqual([])
  })
  it('scores outfits by closeness to the board', () => {
    const looks = [lookOf('a', region('WHITE', 'shirt-casual'), region('BEIGE', 'chinos'), region('BROWN', 'loafers'))]
    const close = outfitVsBoard([closet[0]!, closet[3]!, closet[6]!], looks).score
    const far = outfitVsBoard([closet[1]!, closet[5]!, closet[7]!], looks).score
    expect(close).toBeGreaterThan(far + 0.3)
  })
  it('makes Today follow the active board', () => {
    const looks = [lookOf('a', region('WHITE', 'shirt-casual'), region('BEIGE', 'chinos'), region('BROWN', 'loafers'))]
    const rec = recreateBoard(looks, closet)
    const prefs = { favoriteColors: [], avoidColors: [], styles: [], unit: 'C' as const }
    const res = recommend({
      items: closet, day: day(24), occasion: 'CASUAL', prefs, count: 1,
      styleBoard: { name: 'Old money', weight: 0.8, match: (items) => ({ score: outfitVsBoard(items, looks).score }) },
      extraCandidates: rec.map((r) => ({ items: r.items, boost: 0.25 * r.score, lookId: r.lookId })),
    })
    expect(res.outfits[0]!.items.map((i) => i.id).sort()).toEqual(['beige-chinos', 'brown-loafers', 'white-shirt'])
    expect(res.outfits[0]!.lookId).toBe('a')
  })
  it('fixtures still build complete outfits', () => {
    const prefs = { favoriteColors: [], avoidColors: [], styles: [], unit: 'C' as const }
    expect(recommend({ items: wardrobe(), day: day(20), occasion: 'CASUAL', prefs }).outfits.length).toBeGreaterThan(0)
  })
})
