import type { Raster } from '../core/imageMath'
import { fitWithin } from '../core/imageMath'
import { FEATURE_MODEL, featureEmbedding, l2normalize } from './engine'

/**
 * On-device vision model. The site serves it from /models (prepared at build time by
 * scripts/fetch-model.mjs); the phone downloads it once, checks its SHA-256, caches it, and runs it
 * with ONNX Runtime WebAssembly. Photos are never uploaded. Without a model, the built-in
 * colour/texture descriptor is used and the app still works.
 */

export interface Manifest {
  format: 2
  id: string
  kind: 'siglip' | 'clip'
  parts: string[]
  bytes: number
  sha256: string
  input: { name: string; height: number; width: number; resize: { height?: number; width?: number; shortestEdge?: number }; crop?: { height: number; width: number }; mean: number[]; std: number[]; rescale: number }
  output: { name: string; dim: number }
  text: string
}
export type Bank = 'subtypes' | 'patterns' | 'materials' | 'styles' | 'photo'
export type TextVectors = Record<Bank, Record<string, number[]>>

export interface Embedder {
  model: string
  embed(r: Raster): Promise<number[]>
  /** Zero-shot: probability for each label in a bank (optionally a subset), highest first. */
  zeroShot?(embedding: number[], bank: Bank, only?: string[]): { id: string; p: number }[]
}

export type ModelStatus =
  | { state: 'absent' }
  | { state: 'loading'; loaded: number; total: number }
  | { state: 'ready'; id: string; threads: number }
  | { state: 'failed'; message: string }

export const builtIn: Embedder = { model: FEATURE_MODEL, embed: async (r) => featureEmbedding(r) }

let status: ModelStatus = { state: 'absent' }
let ready: Embedder | undefined
let loading: Promise<Embedder> | undefined
const listeners = new Set<(s: ModelStatus) => void>()
const setStatus = (s: ModelStatus) => { status = s; listeners.forEach((l) => l(s)) }
export const modelStatus = () => status
export const onModelStatus = (l: (s: ModelStatus) => void) => { listeners.add(l); return () => listeners.delete(l) }

/** The best embedder available right now (never waits for a download). */
export const currentEmbedder = (): Embedder => ready ?? builtIn

/** The model if the site has one (downloading it if needed), otherwise the built-in descriptor. */
export function getEmbedder(): Promise<Embedder> {
  loading ??= loadModel().then((e) => { ready = e; return e }).catch((err: unknown) => {
    if (status.state !== 'absent') setStatus({ state: 'failed', message: (err as Error)?.message ?? 'Could not load the model' })
    loading = undefined
    return builtIn
  })
  return loading
}

const SAFE_NAME = /^[a-z0-9._-]+$/i

async function loadModel(): Promise<Embedder> {
  const res = await fetch('/models/manifest.json', { cache: 'no-cache', credentials: 'omit' })
  // Hosts like Cloudflare Pages answer unknown paths with the app's HTML: that means "no model".
  if (!res.ok || !(res.headers.get('content-type') ?? '').includes('json')) return builtIn
  let m: Manifest
  try { m = (await res.json()) as Manifest } catch { return builtIn }
  if (m.format !== 2 || !SAFE_NAME.test(m.id) || !m.parts.every((p) => SAFE_NAME.test(p)) || !SAFE_NAME.test(m.text)) return builtIn

  // Download the parts (cached by the service worker after the first time), with progress.
  setStatus({ state: 'loading', loaded: 0, total: m.bytes })
  const bytes = new Uint8Array(m.bytes)
  let offset = 0
  for (const part of m.parts) {
    const r = await fetch(`/models/${part}`, { credentials: 'omit' })
    if (!r.ok || !r.body) throw new Error(`Model download failed (${r.status})`)
    const reader = r.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (offset + value.length > bytes.length) throw new Error('Model is larger than its manifest says')
      bytes.set(value, offset)
      offset += value.length
      setStatus({ state: 'loading', loaded: offset, total: m.bytes })
    }
  }
  if (offset !== m.bytes) throw new Error('Model download was incomplete')
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('')
  if (digest !== m.sha256) throw new Error('Model failed its integrity check')

  const vectors = (await (await fetch(`/models/${m.text}`, { credentials: 'omit' })).json()) as TextVectors

  const ort = await import('onnxruntime-web/wasm')
  // Several threads when the page is cross-origin isolated (our headers do this); one otherwise.
  const threads = globalThis.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1
  ort.env.wasm.numThreads = threads
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmPaths = '/ort/'
  const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  const { input, output } = m

  // Pre-normalise label vectors once.
  const bank = Object.fromEntries(Object.entries(vectors).map(([k, v]) => [k, Object.entries(v).map(([id, vec]) => ({ id, vec: l2normalize(vec) }))])) as Record<Bank, { id: string; vec: number[] }[]>

  const e: Embedder = {
    model: m.id,
    async embed(r) {
      const x = preprocess(r, input)
      const out = await session.run({ [input.name]: new ort.Tensor('float32', x, [1, 3, input.height, input.width]) })
      return l2normalize(Array.from(out[output.name]!.data as Float32Array))
    },
    zeroShot(embedding, which, only) {
      const list = only ? bank[which].filter((b) => only.includes(b.id)) : bank[which]
      const logits = list.map((b) => 100 * dot(embedding, b.vec))
      const mx = Math.max(...logits)
      const ex = logits.map((l) => Math.exp(l - mx))
      const sum = ex.reduce((a, b) => a + b, 0)
      return list.map((b, i) => ({ id: b.id, p: ex[i]! / sum })).sort((a, b) => b.p - a.p)
    },
  }
  setStatus({ state: 'ready', id: m.id, threads })
  return e
}

const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]! * b[i]!; return s }

/** Resize (+ optional centre crop) and normalise exactly as the model's own preprocessor does. */
export function preprocess(r: Raster, input: Manifest['input']): Float32Array {
  let w: number, h: number
  if (input.resize.shortestEdge) {
    const s = input.resize.shortestEdge / Math.min(r.width, r.height)
    w = Math.max(input.width, Math.round(r.width * s)); h = Math.max(input.height, Math.round(r.height * s))
  } else { w = input.resize.width ?? input.width; h = input.resize.height ?? input.height }
  const scaled = resample(r, w, h)
  const ox = Math.floor((w - input.width) / 2), oy = Math.floor((h - input.height) / 2)
  const n = input.width * input.height
  const x = new Float32Array(3 * n)
  for (let yy = 0; yy < input.height; yy++) for (let xx = 0; xx < input.width; xx++) {
    const si = ((yy + oy) * w + (xx + ox)) * 4, di = yy * input.width + xx
    for (let c = 0; c < 3; c++) x[c * n + di] = (scaled.data[si + c]! * input.rescale - input.mean[c]!) / input.std[c]!
  }
  return x
}

/** Bilinear resample (models are sensitive to aliasing from nearest-neighbour scaling). */
function resample(src: Raster, w: number, h: number): Raster {
  const s = src.width > w * 2 || src.height > h * 2 ? fitWithin(src, Math.max(w, h) * 2) : src
  const out = new Uint8ClampedArray(w * h * 4)
  const sx = s.width / w, sy = s.height / h
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5), y0 = Math.floor(fy), y1 = Math.min(s.height - 1, y0 + 1), ty = fy - y0
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5), x0 = Math.floor(fx), x1 = Math.min(s.width - 1, x0 + 1), tx = fx - x0
      for (let c = 0; c < 4; c++) {
        const a = s.data[(y0 * s.width + x0) * 4 + c]!, b = s.data[(y0 * s.width + x1) * 4 + c]!
        const cc = s.data[(y1 * s.width + x0) * 4 + c]!, d = s.data[(y1 * s.width + x1) * 4 + c]!
        out[(y * w + x) * 4 + c] = (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty
      }
    }
  }
  return { width: w, height: h, data: out }
}
