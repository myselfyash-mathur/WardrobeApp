import { DEFAULT_PREFS } from '../core/types'
import { deriveKek, fromB64, open, PBKDF2_ITERATIONS, randomBytes, seal, toB64, type Bytes } from './crypto'
import { isSafeStoredImage } from './ingest'
import { validBoard, validFeedback, validInspiration, validItem, validLocation, validOutfit, validPrefs, validWear } from './validate'
import type { Vault } from './vault'

/**
 * Encrypted backup file (.wardrobe). Lets you move your wardrobe between your phone and laptop
 * without any server. The file is protected by its own passphrase (PBKDF2 + AES-256-GCM);
 * on import every record is re-validated and every photo re-checked before it is written.
 */

const FORMAT = 'wardrobe-backup'
const MAX_FILE = 400 * 1024 * 1024
const enc = new TextEncoder(), dec = new TextDecoder()

interface Payload {
  records: Record<string, unknown[]>
  blobs: Record<string, string>
}

const RECORD_STORES = ['items', 'outfits', 'wear', 'feedback', 'boards', 'inspirations', 'locations'] as const

export async function exportBackup(vault: Vault, passphrase: string): Promise<Blob> {
  const records: Record<string, unknown[]> = {}
  for (const s of RECORD_STORES) records[s] = await vault.getAll(s)
  records.settings = await vault.getAll('settings')
  const blobs: Record<string, string> = {}
  for (const id of await vault.blobIds()) {
    const b = await vault.getBlob(id)
    if (b) blobs[id] = toB64(b)
  }
  const salt = randomBytes(16)
  const key = await deriveKek(passphrase, salt)
  const sealed = await seal(key, enc.encode(JSON.stringify({ records, blobs } satisfies Payload)), `${FORMAT}:v1`)
  const file = { format: FORMAT, version: 1, kdf: { name: 'PBKDF2-SHA256', salt: toB64(salt), iterations: PBKDF2_ITERATIONS }, iv: sealed.iv, data: toB64(new Uint8Array(sealed.ct)) }
  return new Blob([JSON.stringify(file)], { type: 'application/octet-stream' })
}

export interface ImportSummary { items: number; outfits: number; boards: number; photos: number; skipped: number }

export async function importBackup(vault: Vault, file: Blob, passphrase: string): Promise<ImportSummary> {
  if (file.size > MAX_FILE) throw new Error('That file is too large to be a Wardrobe backup.')
  let header: { format?: unknown; version?: unknown; kdf?: { salt?: unknown; iterations?: unknown }; iv?: unknown; data?: unknown }
  try { header = JSON.parse(await file.text()) } catch { throw new Error('That is not a Wardrobe backup file.') }
  if (header.format !== FORMAT || header.version !== 1 || typeof header.iv !== 'string' || typeof header.data !== 'string' ||
    typeof header.kdf?.salt !== 'string' || typeof header.kdf.iterations !== 'number' ||
    header.kdf.iterations < 100_000 || header.kdf.iterations > 5_000_000) {
    throw new Error('That is not a Wardrobe backup file.')
  }
  const key = await deriveKek(passphrase, fromB64(header.kdf.salt), header.kdf.iterations)
  let payload: Payload
  try {
    const plain = await open(key, { iv: header.iv, ct: fromB64(header.data).buffer as ArrayBuffer }, `${FORMAT}:v1`)
    payload = JSON.parse(dec.decode(plain))
  } catch {
    throw new Error('Wrong backup passphrase, or the file was changed.')
  }
  if (typeof payload !== 'object' || payload === null || typeof payload.records !== 'object' || typeof payload.blobs !== 'object') {
    throw new Error('The backup file is damaged.')
  }

  let skipped = 0
  const take = <T,>(list: unknown, f: (v: unknown) => T): T[] => {
    if (!Array.isArray(list)) return []
    return list.flatMap((v) => { try { return [f(v)] } catch { skipped++; return [] } })
  }
  const items = take(payload.records.items, validItem)
  const outfits = take(payload.records.outfits, validOutfit)
  const wear = take(payload.records.wear, validWear)
  const feedback = take(payload.records.feedback, validFeedback)
  const boards = take(payload.records.boards, validBoard)
  const inspirations = take(payload.records.inspirations, validInspiration)
  const locations = take(payload.records.locations, validLocation)
  const prefs = Array.isArray(payload.records.settings) && payload.records.settings[0]
    ? validPrefs(payload.records.settings[0], DEFAULT_PREFS) : undefined

  const neededBlobs = new Set([...items.flatMap((i) => [i.imageId, i.thumbId]), ...inspirations.flatMap((i) => [i.imageId, i.thumbId]), ...outfits.flatMap((o) => (o.photoId ? [o.photoId] : []))])
  let photos = 0
  for (const [bid, b64] of Object.entries(payload.blobs)) {
    if (!neededBlobs.has(bid) || typeof b64 !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(bid)) { skipped++; continue }
    let bytes: Bytes
    try { bytes = fromB64(b64) } catch { skipped++; continue }
    if (!isSafeStoredImage(bytes) || bytes.length > 15 * 1024 * 1024) { skipped++; continue }
    await vault.putBlob(bid, bytes)
    photos++
  }
  for (const i of items) await vault.put('items', i.id, i)
  for (const o of outfits) await vault.put('outfits', o.id, o)
  for (const w of wear) await vault.put('wear', w.id, w)
  for (const f of feedback) await vault.put('feedback', f.id, f)
  for (const b of boards) await vault.put('boards', b.id, b)
  for (const i of inspirations) await vault.put('inspirations', i.id, i)
  for (const l of locations) await vault.put('locations', l.id, l)
  if (prefs) await vault.put('settings', 'prefs', { ...prefs, onboarded: true })
  return { items: items.length, outfits: outfits.length, boards: boards.length, photos, skipped }
}
