#!/usr/bin/env node
/**
 * Prepares Wardrobe's on-device vision model. Runs automatically before `npm run build`
 * (so Cloudflare Pages does it on every deploy) and can be run by hand with `npm run model`.
 *
 *   WARDROBE_MODEL=fashion  (default) Marqo-FashionSigLIP: trained on clothing, ~94 MB, best results
 *   WARDROBE_MODEL=light    MobileCLIP-S0: general-purpose, ~12 MB, faster on old phones
 *   WARDROBE_MODEL=none     no model: the app uses its built-in colour and shape analysis
 *
 * What it does:
 *   1. downloads the model's image encoder (int8) and preprocessing settings from Hugging Face;
 *   2. runs the model's text encoder here, once, on every label in src/style/labels.json
 *      (garment types, patterns, materials, styles), so phones never download the text half;
 *   3. writes public/models/: the image encoder split into <20 MB parts (Cloudflare's per-file
 *      limit is 25 MiB), text-vectors.json and manifest.json with sizes and a SHA-256 the app checks.
 *
 * The phone then downloads the model from YOUR site only. Nothing is sent anywhere at run time.
 * If anything fails, the build continues without a model and the app falls back to built-in analysis.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'public', 'models')
const CACHE = join(ROOT, '.model-cache')
const PART_BYTES = Number(process.env.WARDROBE_MODEL_PART_BYTES) || 20 * 1024 * 1024

const MODELS = {
  fashion: { repo: 'Marqo/marqo-fashionSigLIP', id: 'fashion-siglip-q8', kind: 'siglip', vision: 'onnx/vision_model_quantized.onnx', text: 'onnx/text_model_quantized.onnx', textLength: 64, licence: 'Apache-2.0' },
  light: { repo: 'Xenova/mobileclip_s0', id: 'mobileclip-s0-q8', kind: 'clip', vision: 'onnx/vision_model_quantized.onnx', text: 'onnx/text_model_quantized.onnx', textLength: 77, licence: 'Apple sample code licence (see the model card)' },
}

const choice = (process.env.WARDROBE_MODEL ?? 'fashion').toLowerCase()
const log = (...a) => console.log('[model]', ...a)

function clearOutput() { rmSync(OUT, { recursive: true, force: true }) }

async function download(repo, file) {
  const local = join(CACHE, repo.replace('/', '__'), file)
  if (existsSync(local)) return readFileSync(local)
  const url = `https://huggingface.co/${repo}/resolve/main/${file}`
  log('downloading', url)
  const res = await fetch(url, { redirect: 'follow' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  mkdirSync(dirname(local), { recursive: true })
  writeFileSync(local, buf)
  return buf
}

/** CLIP-family text was trained lower-case without punctuation; this matches both tokenizers' expectations. */
const canonical = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim()

async function main() {
  if (choice === 'none') { clearOutput(); log('WARDROBE_MODEL=none: building without a vision model'); return }
  const m = MODELS[choice]
  if (!m) throw new Error(`Unknown WARDROBE_MODEL "${choice}". Use fashion, light or none.`)
  const labels = JSON.parse(readFileSync(join(ROOT, 'src', 'style', 'labels.json'), 'utf8'))

  const manifestPath = join(OUT, 'manifest.json')
  if (existsSync(manifestPath)) {
    const old = JSON.parse(readFileSync(manifestPath, 'utf8'))
    if (old.id === m.id && old.labelsVersion === labels.version && old.labelsHash === hashLabels(labels)) { log('up to date:', m.id); return }
  }

  // --- preprocessing settings, exactly as the model was trained
  const pre = JSON.parse((await download(m.repo, 'preprocessor_config.json')).toString('utf8'))
  const size = pre.size ?? {}
  const crop = pre.do_center_crop ? (pre.crop_size ?? size) : undefined
  const input = {
    resize: size.shortest_edge ? { shortestEdge: size.shortest_edge } : { height: size.height ?? 224, width: size.width ?? 224 },
    crop: crop ? { height: crop.height ?? crop.shortest_edge, width: crop.width ?? crop.shortest_edge } : undefined,
    mean: pre.do_normalize === false ? [0, 0, 0] : (pre.image_mean ?? [0.5, 0.5, 0.5]),
    std: pre.do_normalize === false ? [1, 1, 1] : (pre.image_std ?? [0.5, 0.5, 0.5]),
    rescale: pre.do_rescale === false ? 1 : (pre.rescale_factor ?? 1 / 255),
  }

  const ort = await import('onnxruntime-web')
  ort.env.wasm.numThreads = 1

  // --- image encoder: read its interface and output size
  const vision = await download(m.repo, m.vision)
  const vs = await ort.InferenceSession.create(new Uint8Array(vision))
  const inputName = vs.inputNames.includes('pixel_values') ? 'pixel_values' : vs.inputNames[0]
  const outputName = ['image_embeds', 'pooler_output'].find((n) => vs.outputNames.includes(n)) ?? vs.outputNames[0]
  const H = input.crop?.height ?? input.resize.height ?? input.resize.shortestEdge, W = input.crop?.width ?? input.resize.width ?? input.resize.shortestEdge
  const probe = await vs.run({ [inputName]: new ort.Tensor('float32', new Float32Array(3 * H * W), [1, 3, H, W]) })
  const dim = probe[outputName].dims.at(-1)
  log(`image encoder: ${inputName} [1,3,${H},${W}] -> ${outputName} [${dim}]`)

  // --- text encoder: embed every label prompt (averaged over prompt templates)
  const { Tokenizer } = await import('@huggingface/tokenizers')
  const tokJson = JSON.parse((await download(m.repo, 'tokenizer.json')).toString('utf8'))
  const tokCfg = JSON.parse((await download(m.repo, 'tokenizer_config.json')).toString('utf8'))
  const tokenizer = new Tokenizer(tokJson, tokCfg)
  const padToken = typeof tokCfg.pad_token === 'string' ? tokCfg.pad_token : tokCfg.pad_token?.content
  const idOf = (tok) => tokJson.added_tokens?.find((t) => t.content === tok)?.id ?? tokJson.model?.vocab?.[tok]
  const padId = idOf(padToken) ?? 1
  const unkToken = typeof tokCfg.unk_token === 'string' ? tokCfg.unk_token : tokCfg.unk_token?.content
  const unkId = idOf(unkToken) ?? padId
  const text = await download(m.repo, m.text)
  const ts = await ort.InferenceSession.create(new Uint8Array(text))
  const textOut = ['text_embeds', 'pooler_output'].find((n) => ts.outputNames.includes(n)) ?? ts.outputNames[0]

  async function embedTexts(texts) {
    const enc = texts.map((t) => tokenizer.encode(canonical(t)).ids.map((i) => (Number.isInteger(i) ? i : unkId)).slice(0, m.textLength))
    const L = m.kind === 'siglip' ? m.textLength : Math.max(...enc.map((e) => e.length))
    const ids = new BigInt64Array(texts.length * L), mask = new BigInt64Array(texts.length * L)
    enc.forEach((e, r) => { for (let i = 0; i < L; i++) { ids[r * L + i] = BigInt(i < e.length ? e[i] : padId); mask[r * L + i] = i < e.length ? 1n : 0n } })
    const feeds = { input_ids: new ort.Tensor('int64', ids, [texts.length, L]) }
    if (ts.inputNames.includes('attention_mask')) feeds.attention_mask = new ort.Tensor('int64', mask, [texts.length, L])
    const out = await ts.run(feeds)
    const data = out[textOut].data, d = out[textOut].dims.at(-1)
    if (d !== dim) throw new Error(`text (${d}) and image (${dim}) embeddings differ in size`)
    return texts.map((_, r) => normalize(Array.from(data.subarray(r * d, (r + 1) * d))))
  }
  async function bank(entries) {
    const out = {}
    for (const e of entries) {
      const prompts = e.prompts.flatMap((p) => labels.templates.map((t) => t.replace('{}', p)))
      const vecs = await embedTexts(prompts)
      out[e.id] = normalize(vecs[0].map((_, k) => vecs.reduce((a, v) => a + v[k], 0))).map((v) => Math.round(v * 1e5) / 1e5)
    }
    return out
  }
  log('embedding labels…')
  const vectors = {
    subtypes: await bank(labels.subtypes),
    patterns: await bank(labels.patterns),
    materials: await bank(labels.materials),
    styles: await bank(labels.styles),
    photo: await bank(labels.photo),
  }

  // --- write output
  clearOutput()
  mkdirSync(OUT, { recursive: true })
  const parts = []
  for (let off = 0, i = 0; off < vision.length; off += PART_BYTES, i++) {
    const name = `vision.${i}.bin`
    writeFileSync(join(OUT, name), vision.subarray(off, off + PART_BYTES))
    parts.push(name)
  }
  writeFileSync(join(OUT, 'text-vectors.json'), JSON.stringify(vectors))
  const manifest = {
    format: 2, id: m.id, kind: m.kind, repo: m.repo, licence: m.licence,
    labelsVersion: labels.version, labelsHash: hashLabels(labels),
    parts, bytes: vision.length, sha256: createHash('sha256').update(vision).digest('hex'),
    input: { name: inputName, height: H, width: W, ...input }, output: { name: outputName, dim },
    text: 'text-vectors.json',
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2))
  log(`ready: ${m.id}, ${(vision.length / 1e6).toFixed(1)} MB in ${parts.length} parts, ${Object.values(vectors).reduce((a, b) => a + Object.keys(b).length, 0)} labels`)
}

function normalize(v) { const n = Math.hypot(...v) || 1; return v.map((x) => x / n) }
function hashLabels(l) { return createHash('sha256').update(JSON.stringify(l)).digest('hex').slice(0, 16) }

main().catch((e) => {
  clearOutput()
  console.warn('[model] could not prepare the vision model, building without it:', e?.message ?? e)
  console.warn('[model] the app still works with built-in colour and shape analysis.')
  process.exitCode = 0
})
