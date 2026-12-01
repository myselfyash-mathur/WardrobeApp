import type { Raster } from '../core/imageMath'
import { CATEGORIES, type Category } from '../core/types'
import { resize } from '../core/imageMath'
import { FEATURE_MODEL, featureEmbedding, l2normalize, cosine } from './engine'

/**
 * Chooses the embedding backend. If /models/manifest.json exists (see tools/prepare_model.py),
 * the on-device vision model is loaded once with ONNX Runtime Web (WebAssembly, single thread,
 * no workers) and used for every new photo. Otherwise the built-in descriptor is used.
 * Either way, images never leave the device.
 */

interface Manifest { id: string; file: string; input: number; mean: number[]; std: number[]; tags?: string }
interface TagBank { labels: string[]; vectors: number[][]; categories?: Record<string, number[]> }

export interface Embedder {
  model: string
  embed(r: Raster): Promise<number[]>
  tagScorer?: (centroid: number[]) => { label: string; score: number }[]
  /** Zero-shot garment type from the vision model (only when the model ships category prompts). */
  categorize?: (embedding: number[]) => { category: Category; confident: boolean } | undefined
}

const builtIn: Embedder = { model: FEATURE_MODEL, embed: async (r) => featureEmbedding(r) }
let chosen: Promise<Embedder> | undefined

export function getEmbedder(): Promise<Embedder> {
  chosen ??= loadModel().catch(() => builtIn)
  return chosen
}

async function loadModel(): Promise<Embedder> {
  const res = await fetch('/models/manifest.json', { cache: 'no-store', credentials: 'omit' })
  if (!res.ok) return builtIn
  const m = (await res.json()) as Manifest
  if (!/^[a-z0-9._-]+\.onnx$/i.test(m.file) || !/^clip-[a-z0-9._-]+$/i.test(m.id)) return builtIn
  const ort = await import('onnxruntime-web/wasm')
  ort.env.wasm.numThreads = 1
  ort.env.wasm.proxy = false
  ort.env.wasm.wasmPaths = '/ort/'
  const session = await ort.InferenceSession.create(`/models/${m.file}`, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })
  const inputName = session.inputNames[0]!
  let tags: TagBank | undefined
  if (m.tags && /^[a-z0-9._-]+\.json$/i.test(m.tags)) {
    const t = await fetch(`/models/${m.tags}`, { credentials: 'omit' })
    if (t.ok) tags = (await t.json()) as TagBank
  }
  return {
    model: m.id,
    async embed(r) {
      const s = resize(r, m.input, m.input)
      const n = m.input * m.input
      const x = new Float32Array(3 * n)
      for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) x[ch * n + i] = (s.data[i * 4 + ch]! / 255 - m.mean[ch]!) / m.std[ch]!
      const out = await session.run({ [inputName]: new ort.Tensor('float32', x, [1, 3, m.input, m.input]) })
      return l2normalize(Array.from(out[session.outputNames[0]!]!.data as Float32Array))
    },
    categorize: tags?.categories ? (e) => {
      const scored = Object.entries(tags!.categories!).filter(([k]) => k in CATEGORIES)
        .map(([k, v]) => ({ k: k as Category, s: cosine(e, v) })).sort((a, b) => b.s - a.s)
      const [a, b] = scored
      return a ? { category: a.k, confident: !b || a.s - b.s > 0.015 } : undefined
    } : undefined,
    tagScorer: tags ? (centroid) => tags!.labels.map((label, i) => ({ label, score: cosine(centroid, tags!.vectors[i]!) }))
      .sort((a, b) => b.score - a.score).slice(0, 3) : undefined,
  }
}
