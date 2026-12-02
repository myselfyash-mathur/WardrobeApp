import { chroma, deltaE, familyOfLab, hueDeg, labOf, looksLikeSkin, type Lab } from './color'
import { fitWithin, rgb, type Raster } from './imageMath'
import type { ColorFamily, ColorSwatch, Pattern } from './types'

/**
 * Looks at a garment photo without any model: finds the garment, its colours and its pattern,
 * and checks that the photo is usable. Everything is deterministic and runs in a few milliseconds.
 */

export interface Mask { w: number; h: number; on: Uint8Array; share: number; reliable: boolean; backdrop: Lab }

const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const

function labGrid(r: Raster): Lab[] {
  const out: Lab[] = new Array(r.width * r.height)
  for (let i = 0; i < out.length; i++) out[i] = labOf(r.data[i * 4]!, r.data[i * 4 + 1]!, r.data[i * 4 + 2]!)
  return out
}

/**
 * Separates the garment from the backdrop. The backdrop is grown inwards from the photo's edges,
 * one neighbouring pixel at a time, as long as colours change smoothly. Shadows and uneven light
 * on a bedsheet or wall change gradually, so they stay "backdrop"; a garment's outline is a jump.
 */
export function segment(src: Raster, maxEdge = 128): Mask {
  const r = fitWithin(src, maxEdge)
  const w = r.width, h = r.height, n = w * h
  const lab = labGrid(r)
  // Reference colour of the backdrop: median of the outer ring.
  const ring: Lab[] = []
  for (let x = 0; x < w; x++) { ring.push(lab[x]!, lab[(h - 1) * w + x]!) }
  for (let y = 0; y < h; y++) { ring.push(lab[y * w]!, lab[y * w + w - 1]!) }
  const med = (k: 0 | 1 | 2) => ring.map((p) => p[k]).sort((a, b) => a - b)[ring.length >> 1]!
  const ref: Lab = [med(0), med(1), med(2)]
  const ringSpread = ring.filter((p) => deltaE(p, ref) < 18).length / ring.length
  // How much the backdrop itself varies (light falloff, sheet texture), from its outer ring.
  const near = ring.filter((p) => deltaE(p, ref) < 25)
  const sd = (k: 0 | 1 | 2) => Math.sqrt(near.reduce((a, p) => a + (p[k] - ref[k]) ** 2, 0) / (near.length || 1))
  const sdL = sd(0), sdAB = Math.hypot(sd(1), sd(2))
  const abTol = Math.max(7, 3 * sdAB), lighterTol = Math.max(8, 2.5 * sdL), darkerTol = Math.max(30, 3 * sdL)
  // Could this pixel be the backdrop (possibly in shadow)? Shadows darken; they don't add colour or light.
  const backdropLike = (p: Lab) => {
    const dL = p[0] - ref[0]
    return Math.hypot(p[1] - ref[1], p[2] - ref[2]) < abTol && dL < lighterTol && dL > -darkerTol
  }
  const step = (p: Lab, q: Lab) => Math.hypot((p[0] - q[0]) * 0.5, p[1] - q[1], p[2] - q[2])

  const bg = new Uint8Array(n)
  const queue = new Int32Array(n)
  let head = 0, tail = 0
  const seed = (i: number) => { if (!bg[i] && backdropLike(lab[i]!)) { bg[i] = 1; queue[tail++] = i } }
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1) }
  while (head < tail) {
    const i = queue[head++]!, x = i % w, y = (i / w) | 0
    for (const [dx, dy] of N4) {
      const nx = x + dx, ny = y + dy
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
      const j = ny * w + nx
      if (bg[j]) continue
      // Smooth step from a backdrop pixel, and still plausibly the same backdrop overall.
      if (step(lab[j]!, lab[i]!) < 6 && backdropLike(lab[j]!)) { bg[j] = 1; queue[tail++] = j }
    }
  }
  // Garment = largest connected non-backdrop region, with holes (buttons, prints) filled.
  const comp = new Int32Array(n).fill(-1)
  let best = -1, bestSize = 0
  for (let s = 0; s < n; s++) {
    if (bg[s] || comp[s] !== -1) continue
    let size = 0; head = 0; tail = 0; queue[tail++] = s; comp[s] = s
    while (head < tail) {
      const i = queue[head++]!; size++
      const x = i % w, y = (i / w) | 0
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
        const j = ny * w + nx
        if (!bg[j] && comp[j] === -1) { comp[j] = s; queue[tail++] = j }
      }
    }
    if (size > bestSize) { bestSize = size; best = s }
  }
  const on = new Uint8Array(n)
  for (let i = 0; i < n; i++) on[i] = comp[i] === best ? 1 : 0
  // Fill holes: anything not reachable from the border without crossing the garment.
  const out = new Uint8Array(n); head = 0; tail = 0
  const push = (i: number) => { if (!on[i] && !out[i]) { out[i] = 1; queue[tail++] = i } }
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x) }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1) }
  while (head < tail) {
    const i = queue[head++]!, x = i % w, y = (i / w) | 0
    for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (nx >= 0 && ny >= 0 && nx < w && ny < h) push(ny * w + nx) }
  }
  let count = 0
  for (let i = 0; i < n; i++) { on[i] = out[i] ? 0 : 1; count += on[i]! }
  const share = count / n
  // Trust the outline only with a fairly uniform backdrop and a garment that isn't tiny or the whole frame.
  const reliable = ringSpread > 0.6 && share > 0.05 && share < 0.92
  return { w, h, on, share, reliable, backdrop: ref }
}

// ---------------------------------------------------------------------------------------------------
// Colours

interface Cluster { lab: Lab; rgbSum: [number, number, number]; weight: number }

/**
 * k-means in Lab, with lightness counted at half weight so a fold's shadow and its highlight stay
 * one colour. Then clusters that name the same colour are merged, so "blue + a darker blue" is blue.
 */
export function colorsOf(pixels: { lab: Lab; r: number; g: number; b: number; w: number }[], maxColors = 3): ColorSwatch[] {
  if (!pixels.length) return []
  const k = Math.min(5, pixels.length)
  const dist = (p: Lab, q: Lab) => Math.hypot((p[0] - q[0]) * 0.5, p[1] - q[1], p[2] - q[2])
  // Deterministic k-means++: start from the heaviest pixel, then farthest-first.
  const centres: Lab[] = [pixels.reduce((a, b) => (b.w > a.w ? b : a)).lab]
  while (centres.length < k) {
    let far = pixels[0]!, farD = -1
    for (const p of pixels) { const d = Math.min(...centres.map((c) => dist(p.lab, c))); if (d > farD) { farD = d; far = p } }
    if (farD < 4) break
    centres.push(far.lab)
  }
  let clusters: Cluster[] = []
  for (let it = 0; it < 10; it++) {
    clusters = centres.map(() => ({ lab: [0, 0, 0] as Lab, rgbSum: [0, 0, 0] as [number, number, number], weight: 0 }))
    for (const p of pixels) {
      let bi = 0, bd = Infinity
      for (let c = 0; c < centres.length; c++) { const d = dist(p.lab, centres[c]!); if (d < bd) { bd = d; bi = c } }
      const cl = clusters[bi]!
      cl.lab[0] += p.lab[0] * p.w; cl.lab[1] += p.lab[1] * p.w; cl.lab[2] += p.lab[2] * p.w
      cl.rgbSum[0] += p.r * p.w; cl.rgbSum[1] += p.g * p.w; cl.rgbSum[2] += p.b * p.w; cl.weight += p.w
    }
    for (let c = 0; c < centres.length; c++) {
      const cl = clusters[c]!
      if (cl.weight > 0) centres[c] = [cl.lab[0] / cl.weight, cl.lab[1] / cl.weight, cl.lab[2] / cl.weight]
    }
  }
  // Merge clusters that differ mainly in lightness (the lit and shaded sides of one fabric).
  const groups: { members: number[] }[] = []
  centres.forEach((c, i) => {
    if (!clusters[i]!.weight) return
    const g = groups.find((gr) => gr.members.some((m) => {
      const d = centres[m]!
      const dL = Math.abs(c[0] - d[0])
      const cc = chroma(c), cd = chroma(d)
      if (cc < 9 && cd < 9) return Math.hypot(c[1] - d[1], c[2] - d[2]) < 6 && dL < 40
      if (cc < 9 || cd < 9) return false
      // Shading keeps the hue and scales colourfulness with lightness.
      const dh = Math.abs(((hueDeg(c) - hueDeg(d) + 540) % 360) - 180)
      return dh < 16 && dL < 45
    }))
    if (g) g.members.push(i); else groups.push({ members: [i] })
  })
  const assign = (p: Lab) => { let bi = 0, bd = Infinity; centres.forEach((c, i) => { const d = dist(p, c); if (d < bd) { bd = d; bi = i } }); return bi }
  const groupOf = new Map<number, number>()
  groups.forEach((g, gi) => g.members.forEach((m) => groupOf.set(m, gi)))
  const buckets = groups.map(() => [] as typeof pixels)
  for (const p of pixels) buckets[groupOf.get(assign(p.lab)) ?? 0]!.push(p)
  const total = pixels.reduce((a, p) => a + p.w, 0) || 1
  // Name each colour from its well-lit pixels: shadows make every fabric look darker than it is.
  const litColour = (b: typeof pixels) => {
    // The well-lit band: brighter than 80% of the garment, but not the clipped highlights.
    const Ls = b.map((p) => p.lab[0]).sort((x, y) => x - y)
    const lo = Ls[Math.floor(Ls.length * 0.8)]!, hi = Ls[Math.min(Ls.length - 1, Math.floor(Ls.length * 0.97))]!
    const near = b.filter((p) => p.lab[0] >= lo && p.lab[0] <= hi)
    const use = near.length >= 5 ? near : b
    const sw = use.reduce((a, p) => a + p.w, 0) || 1
    const avg = (f: (p: (typeof b)[number]) => number) => use.reduce((a, p) => a + f(p) * p.w, 0) / sw
    const lab: Lab = [avg((p) => p.lab[0]), avg((p) => p.lab[1]), avg((p) => p.lab[2])]
    return { family: familyOfLab(lab), rgb: rgb(Math.round(avg((p) => p.r)), Math.round(avg((p) => p.g)), Math.round(avg((p) => p.b))) }
  }
  // Pool groups that get the same name, then read the pooled colour again (pooling can lift grey to white).
  let pools = new Map<ColorFamily, typeof pixels>()
  for (const b of buckets) if (b.length) { const f = litColour(b).family; pools.set(f, [...(pools.get(f) ?? []), ...b]) }
  for (let pass = 0; pass < 2; pass++) {
    const next = new Map<ColorFamily, typeof pixels>()
    for (const b of pools.values()) { const f = litColour(b).family; next.set(f, [...(next.get(f) ?? []), ...b]) }
    pools = next
  }
  const merged = new Map<ColorFamily, ColorSwatch>()
  for (const [family, b] of pools) merged.set(family, { family, rgb: litColour(b).rgb, share: b.reduce((a, p) => a + p.w, 0) / total })
  const list = [...merged.values()].filter((x) => x.share >= 0.07).sort((a, b) => b.share - a.share).slice(0, maxColors)
  const sum = list.reduce((a, x) => a + x.share, 0) || 1
  return list.map((x) => ({ ...x, share: Math.round((x.share / sum) * 100) / 100 }))
}

/** Pixels of a raster inside a mask (or centre-weighted when there's no trustworthy mask). */
function maskedPixels(r: Raster, mask: Mask | undefined, step = 1) {
  const px: { lab: Lab; r: number; g: number; b: number; w: number; x: number; y: number }[] = []
  for (let y = 0; y < r.height; y += step) for (let x = 0; x < r.width; x += step) {
    let w = 1
    if (mask?.reliable) {
      const mx = Math.min(mask.w - 1, Math.floor((x / r.width) * mask.w)), my = Math.min(mask.h - 1, Math.floor((y / r.height) * mask.h))
      if (!mask.on[my * mask.w + mx]) continue
    } else {
      const dx = (x + 0.5) / r.width - 0.5, dy = (y + 0.5) / r.height - 0.5
      w = Math.max(0, 1 - Math.hypot(dx * 1.6, dy * 1.3) * 1.6)
      if (w <= 0.02) continue
    }
    const i = (y * r.width + x) * 4
    const R = r.data[i]!, G = r.data[i + 1]!, B = r.data[i + 2]!
    px.push({ lab: labOf(R, G, B), r: R, g: G, b: B, w, x, y })
  }
  return px
}

// ---------------------------------------------------------------------------------------------------
// Pattern

/**
 * Pattern from how colours are arranged on the garment, not from edges (edges are mostly folds).
 * Few colour changes → solid. Changes lined up in rows or columns → stripes; in both → checks.
 * Anything else with plenty of changes → printed.
 */
export function patternOf(r: Raster, mask: Mask | undefined, colors: ColorSwatch[]): { pattern: Pattern; confident: boolean } {
  const main = colors[0]
  if (!main || main.share >= 0.8 || colors.length === 1) return { pattern: 'SOLID', confident: (main?.share ?? 1) >= 0.86 }
  const s = fitWithin(r, 96)
  const W = s.width, H = s.height
  const inside = (x: number, y: number) => {
    if (!mask?.reliable) return true
    const mx = Math.min(mask.w - 1, Math.floor((x / W) * mask.w)), my = Math.min(mask.h - 1, Math.floor((y / H) * mask.h))
    return mask.on[my * mask.w + mx] === 1
  }
  // Label each pixel with its nearest named colour among the garment's colours.
  const refs = colors.map((c) => labOf((c.rgb >> 16) & 255, (c.rgb >> 8) & 255, c.rgb & 255))
  const lbl = new Int8Array(W * H).fill(-1)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inside(x, y)) continue
    const i = (y * W + x) * 4
    const l = labOf(s.data[i]!, s.data[i + 1]!, s.data[i + 2]!)
    let bi = 0, bd = Infinity
    refs.forEach((q, k) => { const d = Math.hypot((l[0] - q[0]) * 0.5, l[1] - q[1], l[2] - q[2]); if (d < bd) { bd = d; bi = k } })
    lbl[y * W + x] = bi
  }
  // Majority filter removes speckle from compression and fabric texture.
  const clean = Int8Array.from(lbl)
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (lbl[y * W + x]! < 0) continue
    const votes = [0, 0, 0]
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = lbl[(y + dy) * W + x + dx]!; if (v >= 0) votes[v]!++ }
    clean[y * W + x] = votes.indexOf(Math.max(...votes))
  }
  let th = 0, nh = 0, tv = 0, nv = 0
  const colProfile = new Float32Array(W), rowProfile = new Float32Array(H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = clean[y * W + x]!
    if (a < 0) continue
    if (x + 1 < W && clean[y * W + x + 1]! >= 0) { nh++; if (clean[y * W + x + 1] !== a) { th++; colProfile[x]!++ } }
    if (y + 1 < H && clean[(y + 1) * W + x]! >= 0) { nv++; if (clean[(y + 1) * W + x] !== a) { tv++; rowProfile[y]!++ } }
  }
  const rh = nh ? th / nh : 0, rv = nv ? tv / nv : 0
  if (Math.max(rh, rv) < 0.035) return { pattern: 'SOLID', confident: main.share > 0.7 }
  // Peakiness: stripes/checks put their colour changes at the same x (or y) on every row.
  const peaky = (p: Float32Array) => {
    const v = Array.from(p).sort((a, b) => b - a)
    const top = v.slice(0, Math.max(2, Math.round(v.length * 0.12)))
    const mean = v.reduce((a, b) => a + b, 0) / v.length || 1
    return top.reduce((a, b) => a + b, 0) / top.length / mean
  }
  const pc = peaky(colProfile), pr = peaky(rowProfile)
  const lined = (p: number) => p > 3.2
  if (lined(pc) && lined(pr) && rh > 0.03 && rv > 0.03) return { pattern: 'CHECKED', confident: true }
  if (lined(pr) && rv > rh * 1.6) return { pattern: 'STRIPED', confident: true }
  if (lined(pc) && rh > rv * 1.6) return { pattern: 'STRIPED', confident: true }
  if (main.share >= 0.7) return { pattern: 'SOLID', confident: false }
  return { pattern: 'PRINTED', confident: Math.max(rh, rv) > 0.08 }
}

// ---------------------------------------------------------------------------------------------------
// Whole-photo analysis

export interface PhotoCheck { kind: 'dark' | 'blurry' | 'small' | 'busy'; message: string }

export interface GarmentAnalysis {
  mask: Mask
  colors: ColorSwatch[]
  pattern: Pattern
  patternConfident: boolean
  checks: PhotoCheck[]
}

function sharpness(r: Raster): number {
  const s = fitWithin(r, 256)
  const W = s.width, H = s.height
  const lum = (x: number, y: number) => { const i = (y * W + x) * 4; return 0.299 * s.data[i]! + 0.587 * s.data[i + 1]! + 0.114 * s.data[i + 2]! }
  let sum = 0, sq = 0, n = 0
  for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) {
    const v = 4 * lum(x, y) - lum(x - 1, y) - lum(x + 1, y) - lum(x, y - 1) - lum(x, y + 1)
    sum += v; sq += v * v; n++
  }
  return n ? sq / n - (sum / n) ** 2 : 0
}

export function analyzeGarment(src: Raster): GarmentAnalysis {
  const mask = segment(src)
  const work = fitWithin(src, 160)
  const pixels = maskedPixels(work, mask)
  const colors = colorsOf(pixels)
  const { pattern, confident } = patternOf(work, mask, colors)
  const checks: PhotoCheck[] = []
  // Brightness of the whole photo (a navy shirt is dark; a dark photo is dark everywhere).
  let sumL = 0, nL = 0
  for (let i = 0; i < work.width * work.height; i += 3) { sumL += labOf(work.data[i * 4]!, work.data[i * 4 + 1]!, work.data[i * 4 + 2]!)[0]; nL++ }
  if (sumL / (nL || 1) < 22) checks.push({ kind: 'dark', message: 'The photo is quite dark, so colours may be off. Try daylight.' })
  if (sharpness(src) < 18) checks.push({ kind: 'blurry', message: 'The photo looks blurry. Hold still or tap to focus.' })
  if (mask.reliable && mask.share < 0.04) checks.push({ kind: 'small', message: 'The piece is small in the frame. Move closer so it fills most of the photo.' })
  if (!mask.reliable) checks.push({ kind: 'busy', message: 'The background is busy. A plain bedsheet, floor or wall gives better colours and type detection.' })
  return { mask, colors, pattern, patternConfident: confident, checks }
}

// ---------------------------------------------------------------------------------------------------
// Outfit photos (style boards)

export interface LookRegion { colors: ColorSwatch[]; box: [number, number, number, number] }
export interface LookAnalysis {
  version: number
  upper: LookRegion
  lower: LookRegion
  feet: LookRegion
  /** Top and bottom are the same colour and texture: a dress, jumpsuit or co-ord set. */
  onePiece: boolean
}
export const LOOK_VERSION = 1

/**
 * Splits an outfit photo (a person, roughly head to toe) into where the top, bottom and shoes are,
 * and reads the garment colours in each, ignoring skin and most of the background.
 */
export function analyzeLook(src: Raster): LookAnalysis {
  const mask = segment(src, 112)
  // Person's box. Rows where the middle of the photo is mostly "not backdrop" are the person; the longest
  // unbroken run of such rows is head to toe. Stray background shapes rarely fill the middle band.
  let bx0 = 0.26, bx1 = 0.74, by0 = 0.06, by1 = 0.97
  {
    const W = mask.w, H = mask.h, a = Math.floor(W * 0.32), b = Math.ceil(W * 0.68)
    const rowOn = (y: number) => { let c = 0; for (let x = a; x < b; x++) c += mask.on[y * W + x]!; return c / (b - a) }
    const person = Array.from({ length: H }, (_, y) => rowOn(y) >= 0.22)
    let best: [number, number] = [0, -1], start = -1, gap = 0
    for (let y = 0; y <= H; y++) {
      if (y < H && person[y]) { if (start < 0) start = y; gap = 0 }
      else if (start >= 0) {
        if (y < H && ++gap <= Math.ceil(H * 0.03)) continue
        const end = y - gap
        if (end - start > best[1] - best[0]) best = [start, end]
        start = -1; gap = 0
      }
    }
    const coversAll = best[1] - best[0] > H * 0.97
    if (best[1] - best[0] > H * 0.4 && !coversAll) {
      by0 = best[0] / H; by1 = (best[1] + 1) / H
      // Width: median outline across the person's rows, within the middle 80% of the photo.
      const lefts: number[] = [], rights: number[] = []
      for (let y = best[0]; y <= best[1]; y++) {
        let l = -1, r = -1
        for (let x = Math.floor(W * 0.1); x < Math.ceil(W * 0.9); x++) if (mask.on[y * W + x]) { if (l < 0) l = x; r = x }
        if (l >= 0) { lefts.push(l); rights.push(r) }
      }
      lefts.sort((p, q) => p - q); rights.sort((p, q) => p - q)
      if (lefts.length) { bx0 = lefts[lefts.length >> 1]! / W; bx1 = (rights[rights.length >> 1]! + 1) / W }
    }
  }
  const bw = bx1 - bx0, bh = by1 - by0, cx = (bx0 + bx1) / 2
  const box = (fy0: number, fy1: number, fw: number): [number, number, number, number] =>
    [Math.max(0, cx - (bw * fw) / 2), by0 + bh * fy0, Math.min(1, cx + (bw * fw) / 2), by0 + bh * fy1]
  const upperBox = box(0.2, 0.46, 0.55), lowerBox = box(0.54, 0.84, 0.5), feetBox = box(0.935, 1, 0.8)
  const work = fitWithin(src, 200)
  const region = (b: [number, number, number, number], avoid?: ColorSwatch, floor: Lab[] = []): LookRegion => {
    const avoidLab = avoid ? labOf((avoid.rgb >> 16) & 255, (avoid.rgb >> 8) & 255, avoid.rgb & 255) : undefined
    const x0 = Math.floor(b[0] * work.width), x1 = Math.ceil(b[2] * work.width), y0 = Math.floor(b[1] * work.height), y1 = Math.ceil(b[3] * work.height)
    const px: { lab: Lab; r: number; g: number; b: number; w: number }[] = []
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (mask.reliable) {
        const mx = Math.min(mask.w - 1, Math.floor((x / work.width) * mask.w)), my = Math.min(mask.h - 1, Math.floor((y / work.height) * mask.h))
        if (!mask.on[my * mask.w + mx]) continue
      }
      const i = (y * work.width + x) * 4
      const R = work.data[i]!, G = work.data[i + 1]!, B = work.data[i + 2]!
      const lab = labOf(R, G, B)
      // Centre of the region counts most; skin is down-weighted rather than dropped (beige clothes exist).
      const dx = ((x - x0) / Math.max(1, x1 - x0) - 0.5) * 2
      const backdropLike = deltaE(lab, mask.backdrop) < 14
      const hem = avoidLab && deltaE(lab, avoidLab) < 12 ? 0.35 : 1
      const onFloor = floor.some((f) => deltaE(lab, f) < 10) ? 0.2 : 1
      const w = (1 - 0.6 * Math.abs(dx)) * (looksLikeSkin(lab) ? 0.25 : 1) * (backdropLike ? 0.12 : 1) * hem * onFloor
      px.push({ lab, r: R, g: G, b: B, w })
    }
    return { colors: colorsOf(px, 2), box: b }
  }
  const upper = region(upperBox), lower = region(lowerBox)
  // Shoes are right where the trousers (or skirt) end: follow the bottom's colour down the middle of the photo.
  let feetBoxFinal = feetBox
  const legs = lower.colors[0]
  if (legs) {
    const legLab = labOf((legs.rgb >> 16) & 255, (legs.rgb >> 8) & 255, legs.rgb & 255)
    const W = work.width, H = work.height
    const xa = Math.floor(lowerBox[0] * W), xb = Math.ceil(lowerBox[2] * W)
    let end = -1
    for (let y = Math.floor(lowerBox[1] * H); y < H; y++) {
      let c = 0
      for (let x = xa; x < xb; x++) { const i = (y * W + x) * 4; if (deltaE(labOf(work.data[i]!, work.data[i + 1]!, work.data[i + 2]!), legLab) < 16) c++ }
      if (c / Math.max(1, xb - xa) >= 0.15) end = y
      else if (end >= 0 && y - end > H * 0.03) break
    }
    if (end > lowerBox[3] * H * 0.95) {
      // Shoes the same colour as the trousers: the scan runs through them, so never start below the person's lower edge.
      const h = Math.max(0.035, 0.07 * bh)
      const top = Math.min(end / H, by1 - Math.max(0.03, 0.05 * bh))
      feetBoxFinal = [feetBox[0], Math.min(0.99, top + 0.004), feetBox[2], Math.min(1, top + h)]
    }
  }
  // What the ground looks like just below the feet, so it isn't mistaken for the shoes.
  const floorBand: [number, number, number, number] = [feetBoxFinal[0], Math.min(1, feetBoxFinal[3]), feetBoxFinal[2], Math.min(1, feetBoxFinal[3] + 0.04)]
  const floor = floorBand[3] - floorBand[1] > 0.01
    ? region(floorBand).colors.map((c) => labOf((c.rgb >> 16) & 255, (c.rgb >> 8) & 255, c.rgb & 255)) : []
  const feet = region(feetBoxFinal, legs, floor)
  const u = upper.colors[0], l = lower.colors[0]
  const onePiece = !!u && !!l && u.family === l.family && !COLOR_NEUTRAL_FOR_DRESS.has(u.family) &&
    deltaE(labOf((u.rgb >> 16) & 255, (u.rgb >> 8) & 255, u.rgb & 255), labOf((l.rgb >> 16) & 255, (l.rgb >> 8) & 255, l.rgb & 255)) < 10
  return { version: LOOK_VERSION, upper, lower, feet, onePiece }
}
/** Same-colour black/white/denim top and bottom are usually separates, not a dress. */
const COLOR_NEUTRAL_FOR_DRESS = new Set<ColorFamily>(['BLACK', 'WHITE', 'GREY', 'NAVY', 'BLUE'])

/** How close two colour palettes are, 0..1, weighting each colour by its share. */
export function paletteSimilarity(a: ColorSwatch[], b: ColorSwatch[]): number {
  if (!a.length || !b.length) return 0
  let s = 0
  for (const x of a) {
    const lx = labOf((x.rgb >> 16) & 255, (x.rgb >> 8) & 255, x.rgb & 255)
    let best = 0
    for (const y of b) {
      const ly = labOf((y.rgb >> 16) & 255, (y.rgb >> 8) & 255, y.rgb & 255)
      // Same named colour is a strong match even if the shade differs; otherwise use distance.
      const sim = x.family === y.family ? Math.max(0.75, 1 - deltaE(lx, ly) / 60) : Math.max(0, 1 - deltaE(lx, ly) / 40) * 0.6
      best = Math.max(best, sim * Math.min(1, y.share / Math.max(0.2, x.share) + 0.3))
    }
    s += x.share * best
  }
  return Math.min(1, s)
}

export const isMuted = (l: Lab) => chroma(l) < 12
