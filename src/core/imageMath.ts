import type { ColorFamily, ColorSwatch, Pattern } from './types'

/** RGBA pixels, same layout as ImageData. Pure math only: decoding happens in the browser layer. */
export interface Raster { width: number; height: number; data: Uint8ClampedArray }

export const rgb = (r: number, g: number, b: number) => ((r & 255) << 16) | ((g & 255) << 8) | (b & 255)
export const rOf = (c: number) => (c >> 16) & 255
export const gOf = (c: number) => (c >> 8) & 255
export const bOf = (c: number) => c & 255
export const hex = (c: number) => '#' + (c & 0xffffff).toString(16).padStart(6, '0')

export function makeRaster(width: number, height: number, fill: (x: number, y: number) => [number, number, number]): Raster {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = fill(x, y)
    const o = (y * width + x) * 4
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = 255
  }
  return { width, height, data }
}

const lumaAt = (r: Raster, i: number) => (299 * r.data[i * 4]! + 587 * r.data[i * 4 + 1]! + 114 * r.data[i * 4 + 2]!) / 1000

/** Box-filter resize (good for downscaling). */
export function resize(src: Raster, w: number, h: number): Raster {
  const out = new Uint8ClampedArray(w * h * 4)
  const sx = src.width / w, sy = src.height / h
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(src.height, Math.floor((y + 1) * sy)))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(src.width, Math.floor((x + 1) * sx)))
      let r = 0, g = 0, b = 0, n = 0
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
        const o = (yy * src.width + xx) * 4
        r += src.data[o]!; g += src.data[o + 1]!; b += src.data[o + 2]!; n++
      }
      const o = (y * w + x) * 4
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255
    }
  }
  return { width: w, height: h, data: out }
}

export function fitWithin(src: Raster, maxEdge: number): Raster {
  const long = Math.max(src.width, src.height)
  if (long <= maxEdge) return src
  const s = maxEdge / long
  return resize(src, Math.max(1, Math.round(src.width * s)), Math.max(1, Math.round(src.height * s)))
}

/** 64-bit difference hash as 16 hex chars. Robust to re-encoding and rescaling. */
export function dHash(src: Raster): string {
  const s = resize(src, 9, 8)
  let hi = 0, lo = 0
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const bit = y * 8 + x
    if (lumaAt(s, y * 9 + x) > lumaAt(s, y * 9 + x + 1)) {
      if (bit < 32) lo |= 1 << bit
      else hi |= 1 << (bit - 32)
    }
  }
  return (hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0')
}

const popcount = (n: number) => { n = n - ((n >>> 1) & 0x55555555); n = (n & 0x33333333) + ((n >>> 2) & 0x33333333); return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24 }
export function hamming(a: string, b: string): number {
  return popcount((parseInt(a.slice(0, 8), 16) ^ parseInt(b.slice(0, 8), 16)) >>> 0) + popcount((parseInt(a.slice(8), 16) ^ parseInt(b.slice(8), 16)) >>> 0)
}

export function hsv(r: number, g: number, b: number): [number, number, number] {
  const rf = r / 255, gf = g / 255, bf = b / 255
  const mx = Math.max(rf, gf, bf), mn = Math.min(rf, gf, bf), d = mx - mn
  let h = d === 0 ? 0 : mx === rf ? 60 * (((gf - bf) / d) % 6) : mx === gf ? 60 * ((bf - rf) / d + 2) : 60 * ((rf - gf) / d + 4)
  if (h < 0) h += 360
  return [h, mx === 0 ? 0 : d / mx, mx]
}

export function colorFamily(c: number): ColorFamily {
  const [h, s, v] = hsv(rOf(c), gOf(c), bOf(c))
  if (v < 0.18) return 'BLACK'
  if (s < 0.12) return v > 0.85 ? 'WHITE' : 'GREY'
  if (h >= 15 && h <= 55 && s < 0.45) return v > 0.6 ? 'BEIGE' : 'BROWN'
  if (h >= 10 && h <= 40 && v < 0.55) return 'BROWN'
  if (h >= 200 && h <= 250 && v < 0.45) return 'NAVY'
  if (h < 12 || h >= 345) return 'RED'
  if (h < 40) return 'ORANGE'
  if (h < 68) return 'YELLOW'
  if (h < 160) return 'GREEN'
  if (h < 190) return 'TEAL'
  if (h < 255) return 'BLUE'
  if (h < 295) return 'PURPLE'
  return 'PINK'
}

/** Median colour of the outer border: the photo's background (wall, bed, floor). */
export function borderColor(src: Raster): number {
  const s = fitWithin(src, 64)
  const rs: number[] = [], gs: number[] = [], bs: number[] = []
  const push = (x: number, y: number) => { const o = (y * s.width + x) * 4; rs.push(s.data[o]!); gs.push(s.data[o + 1]!); bs.push(s.data[o + 2]!) }
  for (let x = 0; x < s.width; x++) { push(x, 0); push(x, s.height - 1) }
  for (let y = 1; y < s.height - 1; y++) { push(0, y); push(s.width - 1, y) }
  const med = (a: number[]) => a.sort((p, q) => p - q)[Math.floor(a.length / 2)]!
  return rgb(med(rs), med(gs), med(bs))
}

const colorDist = (a: number, b: number) => Math.hypot(rOf(a) - rOf(b), gOf(a) - gOf(b), bOf(a) - bOf(b))

/**
 * Colours of the garment itself: dominant colours with the background (estimated from the border)
 * removed, so a white wall never becomes part of a style's palette.
 */
export function garmentColors(src: Raster): ColorSwatch[] {
  const bg = borderColor(src)
  const all = dominantColors(src, 4)
  const kept = all.filter((s) => colorDist(s.rgb, bg) > 40)
  const list = kept.length ? kept : all
  const total = list.reduce((a, s) => a + s.share, 0) || 1
  return list.map((s) => ({ ...s, share: s.share / total }))
}

/** Dominant colours by deterministic k-means on the central 70% of a 48 px thumbnail. */
export function dominantColors(src: Raster, k = 3, iterations = 12, centreOnly = true): ColorSwatch[] {
  const s = fitWithin(src, 48)
  const mx = centreOnly ? Math.floor(s.width * 0.15) : 0, my = centreOnly ? Math.floor(s.height * 0.15) : 0
  const pts: [number, number, number][] = []
  for (let y = my; y < s.height - my; y++) for (let x = mx; x < s.width - mx; x++) {
    const o = (y * s.width + x) * 4
    pts.push([s.data[o]!, s.data[o + 1]!, s.data[o + 2]!])
  }
  if (pts.length === 0) return []
  const d2 = (p: [number, number, number], c: number[]) => (p[0] - c[0]!) ** 2 + (p[1] - c[1]!) ** 2 + (p[2] - c[2]!) ** 2
  const mean = (idx: number[]) => [0, 1, 2].map((ch) => idx.reduce((a, i) => a + pts[i]![ch]!, 0) / idx.length)
  const centers: number[][] = [mean(pts.map((_, i) => i))]
  while (centers.length < k) {
    let best = -1, bestD = -1
    pts.forEach((p, i) => { const d = Math.min(...centers.map((c) => d2(p, c))); if (d > bestD) { bestD = d; best = i } })
    if (bestD < 1) break
    centers.push([...pts[best]!])
  }
  const assign = new Array<number>(pts.length).fill(0)
  for (let it = 0; it < iterations; it++) {
    pts.forEach((p, i) => { let bi = 0, bd = Infinity; centers.forEach((c, ci) => { const d = d2(p, c); if (d < bd) { bd = d; bi = ci } }); assign[i] = bi })
    centers.forEach((_, ci) => { const m = assign.flatMap((a, i) => (a === ci ? [i] : [])); if (m.length) centers[ci] = mean(m) })
  }
  const counts = centers.map((_, ci) => assign.filter((a) => a === ci).length)
  const swatches = centers.map((c, i) => { const col = rgb(Math.round(c[0]!), Math.round(c[1]!), Math.round(c[2]!)); return { rgb: col, family: colorFamily(col), share: counts[i]! / pts.length } })
    .filter((s) => s.share >= 0.08).sort((a, b) => b.share - a.share)
  const merged = new Map<ColorFamily, ColorSwatch>()
  for (const sw of swatches) {
    const e = merged.get(sw.family)
    merged.set(sw.family, e ? { ...e, share: e.share + sw.share } : sw)
  }
  return [...merged.values()].sort((a, b) => b.share - a.share)
}

/** Gradient statistics on a 64 px thumbnail. A suggestion the user can change, not a classifier. */
export function guessPattern(src: Raster): Pattern {
  const s = resize(src, 64, 64)
  // Only look inside the garment: pixels that differ from the background, and whose neighbours do too,
  // so the garment's outline isn't mistaken for a print.
  const bg = borderColor(src)
  const differs = (i: number) => Math.hypot(s.data[i * 4]! - rOf(bg), s.data[i * 4 + 1]! - gOf(bg), s.data[i * 4 + 2]! - bOf(bg)) > 40
  // A real backdrop makes the frame edge mostly one colour. If it doesn't (a close-up of fabric),
  // there is no background to remove, so analyse the whole frame.
  let edgeSame = 0, edgeAll = 0
  for (let k = 0; k < 64; k++) for (const i of [k, 63 * 64 + k, k * 64, k * 64 + 63]) { edgeAll++; if (!differs(i)) edgeSame++ }
  let masked = 0
  for (let i = 0; i < 64 * 64; i++) if (differs(i)) masked++
  const hasBackdrop = edgeSame / edgeAll > 0.75 && masked > 64 * 64 * 0.05
  const isGarment = hasBackdrop ? differs : () => true
  let gx = 0, gy = 0, edges = 0, n = 0
  for (let y = 3; y < 61; y++) for (let x = 3; x < 61; x++) {
    const i = y * 64 + x
    if (![i, i - 2, i + 2, i - 128, i + 128].every(isGarment)) continue
    const dx = Math.abs(lumaAt(s, i + 1) - lumaAt(s, i - 1))
    const dy = Math.abs(lumaAt(s, i + 64) - lumaAt(s, i - 64))
    gx += dx; gy += dy
    if (Math.hypot(dx, dy) > 40) edges++
    n++
  }
  if (n < 150) return 'SOLID'
  const density = edges / n
  if (density < 0.06) return 'SOLID'
  const ratio = (gx + 1) / (gy + 1)
  if (ratio > 2.2 || ratio < 1 / 2.2) return 'STRIPED'
  if (density > 0.18 && ratio >= 0.8 && ratio <= 1.25) return 'CHECKED'
  return 'PRINTED'
}
