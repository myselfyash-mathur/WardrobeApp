import { type DBSchema, type IDBPDatabase, openDB, deleteDB } from 'idb'
import { deriveKek, fromB64, importAesKey, open, openJson, PBKDF2_ITERATIONS, randomBytes, seal, sealJson, toB64, type Bytes, type Sealed } from './crypto'

/**
 * Encrypted local database (IndexedDB). Every record is AES-GCM ciphertext bound to its own
 * address (store + id) so records can't be swapped or replayed into another slot.
 * Nothing in here is readable without the passphrase, not even by someone who copies the
 * browser profile.
 */

export const STORES = ['items', 'outfits', 'wear', 'feedback', 'boards', 'inspirations', 'locations', 'settings', 'cache', 'netlog'] as const
export type StoreName = (typeof STORES)[number]

interface SealedRow { id: string; iv: string; ct: ArrayBuffer }
interface VaultMeta {
  id: 'vault'
  version: 1
  salt: string
  iterations: number
  wrapped: string
  wrapIv: string
  failedAttempts: number
  lockedUntil: number
}

interface WardrobeDB extends DBSchema {
  meta: { key: string; value: VaultMeta }
  blobs: { key: string; value: SealedRow }
  items: { key: string; value: SealedRow }
  outfits: { key: string; value: SealedRow }
  wear: { key: string; value: SealedRow }
  feedback: { key: string; value: SealedRow }
  boards: { key: string; value: SealedRow }
  inspirations: { key: string; value: SealedRow }
  locations: { key: string; value: SealedRow }
  settings: { key: string; value: SealedRow }
  cache: { key: string; value: SealedRow }
  netlog: { key: string; value: SealedRow }
}

const DB_NAME = 'wardrobe-vault'

export class WrongPassphraseError extends Error { constructor() { super('That passphrase is not right.') } }
export class LockedOutError extends Error {
  constructor(public until: number) { super('Too many attempts. Try again shortly.') }
}

export class Vault {
  private db?: IDBPDatabase<WardrobeDB>
  private key?: CryptoKey

  constructor(private readonly dbName = DB_NAME) {}

  private async database() {
    if (!this.db) {
      this.db = await openDB<WardrobeDB>(this.dbName, 1, {
        upgrade(db) {
          db.createObjectStore('meta', { keyPath: 'id' })
          db.createObjectStore('blobs', { keyPath: 'id' })
          for (const s of STORES) db.createObjectStore(s, { keyPath: 'id' })
        },
      })
    }
    return this.db
  }

  get unlocked() { return !!this.key }

  async exists(): Promise<boolean> {
    return !!(await (await this.database()).get('meta', 'vault'))
  }

  /** First run: create a random data key and protect it with the passphrase. */
  async create(passphrase: string): Promise<void> {
    if (await this.exists()) throw new Error('A vault already exists on this device.')
    const salt = randomBytes(16)
    const kek = await deriveKek(passphrase, salt)
    const raw = randomBytes(32)
    const wrapped = await seal(kek, raw, 'vault:dek')
    this.key = await importAesKey(raw)
    raw.fill(0)
    const meta: VaultMeta = {
      id: 'vault', version: 1, salt: toB64(salt), iterations: PBKDF2_ITERATIONS,
      wrapped: toB64(new Uint8Array(wrapped.ct)), wrapIv: wrapped.iv, failedAttempts: 0, lockedUntil: 0,
    }
    await (await this.database()).put('meta', meta)
  }

  async unlock(passphrase: string, now = Date.now()): Promise<void> {
    const db = await this.database()
    const meta = await db.get('meta', 'vault')
    if (!meta) throw new Error('No vault on this device.')
    if (meta.lockedUntil > now) throw new LockedOutError(meta.lockedUntil)
    const kek = await deriveKek(passphrase, fromB64(meta.salt), meta.iterations)
    let raw: Bytes
    try {
      raw = await open(kek, { iv: meta.wrapIv, ct: fromB64(meta.wrapped).buffer as ArrayBuffer }, 'vault:dek')
    } catch {
      // Back-off after repeated failures, on top of the ~0.5 s each PBKDF2 attempt already costs.
      const failed = meta.failedAttempts + 1
      const lockedUntil = failed >= 5 ? now + Math.min(15 * 60_000, 30_000 * 2 ** (failed - 5)) : 0
      await db.put('meta', { ...meta, failedAttempts: failed, lockedUntil })
      throw new WrongPassphraseError()
    }
    this.key = await importAesKey(raw)
    raw.fill(0)
    if (meta.failedAttempts || meta.lockedUntil) await db.put('meta', { ...meta, failedAttempts: 0, lockedUntil: 0 })
  }

  async changePassphrase(current: string, next: string): Promise<void> {
    const db = await this.database()
    const meta = await db.get('meta', 'vault')
    if (!meta) throw new Error('No vault on this device.')
    const oldKek = await deriveKek(current, fromB64(meta.salt), meta.iterations)
    let raw: Bytes
    try { raw = await open(oldKek, { iv: meta.wrapIv, ct: fromB64(meta.wrapped).buffer as ArrayBuffer }, 'vault:dek') } catch { throw new WrongPassphraseError() }
    const salt = randomBytes(16)
    const wrapped = await seal(await deriveKek(next, salt), raw, 'vault:dek')
    raw.fill(0)
    await db.put('meta', { ...meta, salt: toB64(salt), iterations: PBKDF2_ITERATIONS, wrapped: toB64(new Uint8Array(wrapped.ct)), wrapIv: wrapped.iv })
  }

  /** Forget the key. Ciphertext stays; nothing is readable until the next unlock. */
  lock() { this.key = undefined }

  private requireKey(): CryptoKey {
    if (!this.key) throw new Error('Vault is locked')
    return this.key
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    const key = this.requireKey()
    const rows = await (await this.database()).getAll(store)
    const out: T[] = []
    for (const r of rows) {
      try { out.push(await openJson<T>(key, { iv: r.iv, ct: r.ct }, `${store}:${r.id}`)) } catch { /* tampered or foreign row: ignore */ }
    }
    return out
  }

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    const r = await (await this.database()).get(store, id)
    if (!r) return undefined
    return openJson<T>(this.requireKey(), { iv: r.iv, ct: r.ct }, `${store}:${id}`)
  }

  async put(store: StoreName, id: string, value: unknown): Promise<void> {
    const s = await sealJson(this.requireKey(), value, `${store}:${id}`)
    await (await this.database()).put(store, { id, iv: s.iv, ct: s.ct })
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await (await this.database()).delete(store, id)
  }

  async clear(store: StoreName): Promise<void> {
    await (await this.database()).clear(store)
  }

  async putBlob(id: string, bytes: Bytes): Promise<void> {
    const s: Sealed = await seal(this.requireKey(), bytes, `blob:${id}`)
    await (await this.database()).put('blobs', { id, iv: s.iv, ct: s.ct })
  }

  async getBlob(id: string): Promise<Uint8Array | undefined> {
    const r = await (await this.database()).get('blobs', id)
    if (!r) return undefined
    return open(this.requireKey(), { iv: r.iv, ct: r.ct }, `blob:${id}`)
  }

  async deleteBlob(...ids: string[]): Promise<void> {
    const db = await this.database()
    for (const id of ids) if (id) await db.delete('blobs', id)
  }

  async blobIds(): Promise<string[]> {
    return (await (await this.database()).getAllKeys('blobs')) as string[]
  }

  /** Irreversible: deletes the database (ciphertext, wrapped key, salt) and every cache. */
  async destroy(): Promise<void> {
    this.lock()
    this.db?.close()
    this.db = undefined
    await deleteDB(this.dbName)
    if (typeof caches !== 'undefined') for (const k of await caches.keys()) await caches.delete(k)
    if (typeof localStorage !== 'undefined') localStorage.clear()
    if (typeof sessionStorage !== 'undefined') sessionStorage.clear()
  }
}
