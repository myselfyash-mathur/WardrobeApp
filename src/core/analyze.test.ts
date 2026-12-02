import { describe, expect, it } from 'vitest'
import { analyzeGarment, analyzeLook, paletteSimilarity, segment } from './analyze'
import { familyOfLab, rgbToLab } from './color'
import { makeRaster, type Raster } from './imageMath'

type RGB = [number, number, number]
/** Deterministic noise so tests are stable. */
const noise = (x: number, y: number, seed = 1) => { const s = Math.sin(x * 12.9898 + y * 78.233 + seed * 37.719) * 43758.5453; return s - Math.floor(s) }
const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)))
const shade = (c: RGB, k: number): RGB => [clamp(c[0] * k), clamp(c[1] * k), clamp(c[2] * k)]

/**
 * A realistic product-style photo: a T-shirt shape on a bedsheet-like backdrop with uneven light,
 * a soft shadow, fabric folds (sinusoidal shading), sensor noise, and an optional pattern.
 */
function photo(fabric: (x: number, y: number) => RGB, opts: { backdrop?: RGB; w?: number; h?: number; harsh?: boolean } = {}): Raster {
  const W = opts.w ?? 400, H = opts.h ?? 480
  const bd = opts.backdrop ?? [228, 226, 220]
  return makeRaster(W, H, (x, y) => {
    const light = 0.86 + 0.18 * (x / W) - 0.06 * (y / H)                                  // window light from the right
    const inShirt = (y > 70 && y < 140 && x > 40 && x < 360) || (y >= 140 && y < 430 && x > 110 && x < 290)
    const inShadow = ((y > 78 && y < 148 && x > 48 && x < 372) || (y >= 148 && y < 440 && x > 118 && x < 302))
    const n = (noise(x, y) - 0.5) * 10
    if (inShirt) {
      // Creases: a phone exposes for the garment, so typical folds dim it by up to ~20% (harsh: ~35%).
      const depth = opts.harsh ? 0.35 : 0.2
      const fold = 1 - depth / 2 + (depth / 2) * Math.sin(x / 23 + y / 41) * Math.sin(y / 37)
      const c = shade(fabric(x, y), light * fold)
      return [clamp(c[0] + n), clamp(c[1] + n), clamp(c[2] + n)]
    }
    const k = light * (inShadow ? 0.78 : 1)
    return [clamp(bd[0] * k + n), clamp(bd[1] * k + n), clamp(bd[2] * k + n)]
  })
}

const solid = (c: RGB) => () => c

describe('garment colour', () => {
  const cases: [string, RGB, string][] = [
    ['navy shirt', [31, 42, 72], 'NAVY'], ['black tee', [24, 24, 26], 'BLACK'], ['olive tee', [107, 112, 60], 'GREEN'],
    ['maroon kurta', [110, 25, 40], 'RED'], ['mustard top', [210, 170, 40], 'YELLOW'], ['mid-blue denim', [70, 100, 140], 'BLUE'],
    ['blush top', [240, 190, 190], 'PINK'], ['khaki', [195, 176, 145], 'BEIGE'], ['white shirt on grey floor', [246, 246, 242], 'WHITE'],
  ]
  for (const [name, c, fam] of cases) it(`${name} reads as ${fam.toLowerCase()} despite light, shadow and folds`, () => {
    const a = analyzeGarment(photo(solid(c), { backdrop: name.includes('white') ? [150, 152, 155] : undefined }))
    expect(a.colors[0]!.family).toBe(fam)
    expect(a.pattern).toBe('SOLID')
  })
  it('names reference colours correctly', () => {
    const ref: [RGB, string][] = [[[40, 50, 75], 'NAVY'], [[242, 232, 208], 'BEIGE'], [[120, 80, 50], 'BROWN'], [[190, 170, 220], 'PURPLE'], [[0, 128, 128], 'TEAL'], [[200, 30, 40], 'RED'], [[62, 62, 64], 'GREY']]
    for (const [c, fam] of ref) expect(familyOfLab(rgbToLab(...c))).toBe(fam)
  })
  it('does not count the backdrop or its shadow as a garment colour', () => {
    const a = analyzeGarment(photo(solid([200, 30, 40]), { backdrop: [235, 233, 228] }))
    expect(a.colors.map((c) => c.family)).toEqual(['RED'])
    expect(a.mask.reliable).toBe(true)
  })
})

describe('colour names', () => {
  const ref: [string, [number, number, number], string[]][] = [
    ['jeans mid blue', [70, 100, 140], ['BLUE']], ['dark denim', [40, 50, 75], ['NAVY']], ['light wash denim', [150, 175, 200], ['BLUE']],
    ['black', [22, 22, 24], ['BLACK']], ['charcoal', [62, 62, 64], ['GREY']], ['heather grey', [160, 160, 158], ['GREY']],
    ['white', [246, 246, 242], ['WHITE']], ['off-white', [238, 235, 225], ['WHITE', 'BEIGE']], ['cream', [242, 232, 208], ['BEIGE']],
    ['khaki', [195, 176, 145], ['BEIGE']], ['camel', [193, 154, 107], ['BEIGE', 'BROWN']], ['tan', [160, 120, 80], ['BROWN']],
    ['chocolate', [90, 55, 35], ['BROWN']], ['olive', [107, 112, 60], ['GREEN']], ['bottle green', [25, 80, 55], ['GREEN']],
    ['mint', [170, 230, 200], ['GREEN', 'TEAL']], ['teal', [0, 128, 128], ['TEAL']], ['sky', [135, 190, 230], ['BLUE']],
    ['royal blue', [40, 80, 200], ['BLUE']], ['navy', [31, 42, 72], ['NAVY']], ['maroon', [110, 25, 40], ['RED']],
    ['burgundy', [128, 0, 32], ['RED']], ['red', [200, 30, 40], ['RED']], ['rust', [183, 65, 14], ['ORANGE', 'RED', 'BROWN']],
    ['orange', [235, 120, 30], ['ORANGE']], ['mustard', [210, 170, 40], ['YELLOW']], ['lemon', [250, 235, 90], ['YELLOW']],
    ['lavender', [190, 170, 220], ['PURPLE']], ['purple', [110, 50, 140], ['PURPLE']], ['blush', [240, 190, 190], ['PINK']],
    ['hot pink', [230, 60, 140], ['PINK', 'PURPLE', 'RED']], ['dusty rose', [200, 140, 150], ['PINK']], ['plum', [90, 40, 70], ['PURPLE', 'RED']],
    ['peach', [250, 200, 160], ['ORANGE', 'PINK', 'BEIGE']], ['shaded white fold', [200, 200, 196], ['GREY', 'WHITE']], ['dark green', [30, 60, 40], ['GREEN']],
  ]
  it('names 36 everyday garment colours as people would', () => {
    for (const [n, c, ok] of ref) expect(ok, n).toContain(familyOfLab(rgbToLab(...c)))
  })
})

describe('garment pattern', () => {
  it('horizontal stripes', () => {
    const a = analyzeGarment(photo((_, y) => (Math.floor(y / 14) % 2 ? [245, 245, 240] : [31, 42, 72])))
    expect(a.pattern).toBe('STRIPED')
  })
  it('vertical stripes', () => {
    const a = analyzeGarment(photo((x) => (Math.floor(x / 12) % 2 ? [240, 240, 236] : [200, 30, 40])))
    expect(a.pattern).toBe('STRIPED')
  })
  it('checks', () => {
    const a = analyzeGarment(photo((x, y) => ((Math.floor(x / 16) + Math.floor(y / 16)) % 2 ? [200, 30, 40] : [30, 30, 32])))
    expect(a.pattern).toBe('CHECKED')
  })
  it('an all-over print', () => {
    const a = analyzeGarment(photo((x, y) => {
      const v = noise(Math.floor(x / 9), Math.floor(y / 9), 3)
      return v < 0.4 ? [240, 200, 210] : v < 0.7 ? [60, 120, 70] : [250, 245, 235]
    }))
    expect(a.pattern).toBe('PRINTED')
  })
  it('deep creases still read as the right colour family', () => {
    for (const [c, fam] of [[[70, 100, 140], 'BLUE'], [[200, 30, 40], 'RED'], [[195, 176, 145], 'BEIGE'], [[60, 120, 70], 'GREEN']] as [RGB, string][]) {
      const a = analyzeGarment(photo(solid(c), { harsh: true }))
      expect(a.colors[0]!.family).toBe(fam)
      expect(a.pattern).toBe('SOLID')
    }
  })
  it('creases and shadows on a plain fabric stay solid', () => {
    for (const c of [[70, 100, 140], [245, 245, 240], [24, 24, 26], [190, 170, 220]] as RGB[]) expect(analyzeGarment(photo(solid(c), { backdrop: c[0] > 200 ? [120, 120, 125] : undefined })).pattern).toBe('SOLID')
  })
})

describe('photo checks', () => {
  it('flags a dark photo', () => {
    const a = analyzeGarment(photo(solid([31, 42, 72]), { backdrop: [30, 30, 30] }))
    expect(a.checks.map((c) => c.kind)).toContain('dark')
  })
  it('passes a good photo', () => {
    expect(analyzeGarment(photo(solid([200, 30, 40]))).checks).toEqual([])
  })
  it('finds the garment outline on a plain backdrop', () => {
    const m = segment(photo(solid([200, 30, 40])))
    expect(m.reliable).toBe(true)
    expect(m.share).toBeGreaterThan(0.3)
    expect(m.share).toBeLessThan(0.7)
  })
})

describe('outfit photos for style boards', () => {
  /** A full-length "person": skin head and arms, a top, trousers and shoes, on a slightly busy wall. */
  function person(top: RGB, bottom: RGB, shoes: RGB): Raster {
    const W = 360, H = 800, skin: RGB = [224, 180, 150]
    return makeRaster(W, H, (x, y) => {
      const n = (noise(x, y) - 0.5) * 8, cx = W / 2
      let c: RGB = noise(Math.floor(x / 40), Math.floor(y / 40), 7) > 0.85 ? [180, 175, 165] : [205, 200, 192]
      if (Math.hypot(x - cx, y - 110) < 45) c = skin
      if (y > 160 && y < 390 && Math.abs(x - cx) < 85) c = top
      if (y > 170 && y < 380 && Math.abs(x - cx) >= 85 && Math.abs(x - cx) < 105) c = skin
      if (y >= 390 && y < 700 && Math.abs(x - cx) < 75 && Math.abs(x - cx) > 4) c = bottom
      if (y >= 700 && y < 740 && Math.abs(x - cx) < 80 && Math.abs(x - cx) > 4) c = shoes
      return [clamp(c[0] + n), clamp(c[1] + n), clamp(c[2] + n)]
    })
  }
  it('reads the top, bottom and shoe colours separately', () => {
    const l = analyzeLook(person([245, 245, 240], [195, 176, 145], [120, 80, 50]))
    expect(l.upper.colors[0]!.family).toBe('WHITE')
    expect(l.lower.colors[0]!.family).toBe('BEIGE')
    expect(l.feet.colors[0]!.family).toBe('BROWN')
    expect(l.onePiece).toBe(false)
  })
  it('spots a one-piece', () => {
    expect(analyzeLook(person([60, 120, 70], [60, 120, 70], [24, 24, 26])).onePiece).toBe(true)
  })
  it('compares palettes', () => {
    const navy = [{ rgb: 0x1f2a48, family: 'NAVY' as const, share: 1 }]
    const darkNavy = [{ rgb: 0x182038, family: 'NAVY' as const, share: 1 }]
    const red = [{ rgb: 0xb8323a, family: 'RED' as const, share: 1 }]
    expect(paletteSimilarity(navy, darkNavy)).toBeGreaterThan(0.8)
    expect(paletteSimilarity(navy, red)).toBeLessThan(0.2)
  })
})
