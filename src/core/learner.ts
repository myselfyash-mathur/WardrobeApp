import { DEFAULT_WEIGHTS, fromSigned, outfitKey, type ScoreWeights, signedWeights } from './recommender'
import type { FeedbackEntry, FeedbackKind } from './types'

export interface LearnedProfile {
  affinity: Record<string, number>
  pairAffinity: Record<string, number>
  warmthOffsetC: number
  weights: ScoreWeights
  dislikedCombos: string[][]
  samples: number
}

const HALF_AFFINITY = 60, HALF_OFFSET = 45, STEP_C = 1.5, LIMIT_C = 6
export const MIN_SAMPLES = 10
const decay = (ageSec: number, halfDays: number) => Math.pow(0.5, Math.max(0, ageSec) / 86400 / halfDays)

export const label = (k: FeedbackKind): number | undefined =>
  k === 'LIKE' || k === 'WORN' ? 1 : k === 'DISLIKE' || k === 'NOT_MY_STYLE' ? 0 : undefined

export function affinity(fb: FeedbackEntry[], now: number): Record<string, number> {
  const raw: Record<string, number> = {}
  for (const f of fb) {
    const delta = { LIKE: 1, WORN: 0.5, DISLIKE: -1, NOT_MY_STYLE: -1.5, TOO_HOT: 0, TOO_COLD: 0 }[f.kind]
    if (!delta) continue
    const share = f.itemIds.length > 1 ? delta / Math.sqrt(f.itemIds.length) : delta
    const w = decay(now - f.createdAt, HALF_AFFINITY)
    for (const id of f.itemIds) raw[id] = (raw[id] ?? 0) + share * w
  }
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.tanh(v / 3)]))
}

/** How much you like two specific pieces together, from outfits you liked, wore or rejected. */
export function pairAffinity(fb: FeedbackEntry[], now: number): Record<string, number> {
  const raw: Record<string, number> = {}
  for (const f of fb) {
    const delta = { LIKE: 1, WORN: 0.7, DISLIKE: -1, NOT_MY_STYLE: -1, TOO_HOT: 0, TOO_COLD: 0 }[f.kind]
    if (!delta || f.itemIds.length < 2) continue
    const w = decay(now - f.createdAt, HALF_AFFINITY)
    for (let a = 0; a < f.itemIds.length; a++) for (let b = a + 1; b < f.itemIds.length; b++) {
      const k = outfitKey([f.itemIds[a]!, f.itemIds[b]!])
      raw[k] = (raw[k] ?? 0) + delta * w
    }
  }
  return Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, Math.tanh(v / 2)]))
}

export function warmthOffset(fb: FeedbackEntry[], thermalBias: number, now: number): number {
  let off = thermalBias * 2
  for (const f of fb) {
    const w = decay(now - f.createdAt, HALF_OFFSET)
    if (f.kind === 'TOO_COLD') off += STEP_C * w
    if (f.kind === 'TOO_HOT') off -= STEP_C * w
  }
  return Math.min(LIMIT_C, Math.max(-LIMIT_C, off))
}

/**
 * Logistic regression on stored feature vectors (liked/worn vs disliked), blended 50/50 with the
 * defaults and only after enough samples, so a few taps can't wreck recommendations.
 */
export function learnWeights(fb: FeedbackEntry[], epochs = 200, lr = 0.3, l2 = 0.01): ScoreWeights {
  const data = fb.flatMap((f) => { const y = label(f.kind); return y !== undefined && f.features?.length === 7 ? [[f.features, y] as const] : [] })
  if (data.length < MIN_SAMPLES || new Set(data.map((d) => d[1])).size < 2) return DEFAULT_WEIGHTS
  const dim = 7
  const w = new Array(dim).fill(0) as number[]
  let b = 0
  for (let e = 0; e < epochs; e++) {
    const gw = new Array(dim).fill(0) as number[]
    let gb = 0
    for (const [x, y] of data) {
      const z = b + x.reduce((a, xi, i) => a + xi * w[i]!, 0)
      const err = 1 / (1 + Math.exp(-z)) - y
      for (let i = 0; i < dim; i++) gw[i]! += err * x[i]!
      gb += err
    }
    for (let i = 0; i < dim; i++) w[i] = w[i]! - lr * (gw[i]! / data.length + l2 * w[i]!)
    b -= (lr * gb) / data.length
  }
  const def = signedWeights(DEFAULT_WEIGHTS)
  const learned = w.map((v, i) => (i === 6 ? Math.min(v, -0.05) : Math.max(v, 0.02)))
  const lp = learned.slice(0, 6).reduce((a, x) => a + x, 0)
  const dp = def.slice(0, 6).reduce((a, x) => a + x, 0)
  const scaled = learned.map((v) => (v * dp) / lp)
  return fromSigned(def.map((d, i) => 0.5 * d + 0.5 * scaled[i]!))
}

export function profile(fb: FeedbackEntry[], thermalBias: number, now: number): LearnedProfile {
  return {
    affinity: affinity(fb, now),
    pairAffinity: pairAffinity(fb, now),
    warmthOffsetC: warmthOffset(fb, thermalBias, now),
    weights: learnWeights(fb),
    dislikedCombos: fb.filter((f) => f.kind === 'DISLIKE' && f.itemIds.length >= 2).map((f) => f.itemIds),
    samples: fb.filter((f) => f.features && label(f.kind) !== undefined).length,
  }
}

export const feedbackKey = (f: FeedbackEntry) => outfitKey(f.itemIds)
