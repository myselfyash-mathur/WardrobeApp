/**
 * Cryptography (WebCrypto only, no third-party crypto code).
 *
 *  passphrase ──PBKDF2-SHA256, 600k iterations, random salt──▶ KEK (non-extractable, memory only)
 *  KEK ──AES-256-GCM──▶ unwraps the random 256-bit data key (DEK)
 *  DEK (non-extractable, memory only) ──AES-256-GCM, fresh 96-bit IV, AAD = record address──▶ every record and photo
 *
 * The DEK only ever exists unwrapped in memory while the app is unlocked. On disk there is only
 * ciphertext, the salt and the wrapped key, which are useless without the passphrase.
 */

export const PBKDF2_ITERATIONS = 600_000
const enc = new TextEncoder()
const dec = new TextDecoder()
/** Bytes backed by a plain ArrayBuffer (what WebCrypto accepts under TS 5.9 lib types). */
export type Bytes = Uint8Array<ArrayBuffer>

export const randomBytes = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n))

export function toB64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromB64(b64: string): Bytes {
  const s = atob(b64)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

export async function deriveKek(passphrase: string, salt: Bytes, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base,
    { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  )
}

export const importAesKey = (raw: Bytes) =>
  crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

export interface Sealed { iv: string; ct: ArrayBuffer }

export async function seal(key: CryptoKey, plain: Bytes, aad: string): Promise<Sealed> {
  const iv = randomBytes(12)
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad), tagLength: 128 }, key, plain)
  return { iv: toB64(iv), ct }
}

export async function open(key: CryptoKey, sealed: Sealed, aad: string): Promise<Bytes> {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(sealed.iv), additionalData: enc.encode(aad), tagLength: 128 }, key, sealed.ct)
  return new Uint8Array(pt)
}

export const sealJson = (key: CryptoKey, value: unknown, aad: string) => seal(key, enc.encode(JSON.stringify(value)), aad)
export const openJson = async <T,>(key: CryptoKey, sealed: Sealed, aad: string): Promise<T> => JSON.parse(dec.decode(await open(key, sealed, aad))) as T

export async function sha256Hex(bytes: ArrayBuffer | Bytes): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function newId(): string {
  return crypto.randomUUID()
}

/** Rough passphrase strength, used to block weak ones. */
export function passphraseProblems(p: string): string | undefined {
  if (p.length < 10) return 'Use at least 10 characters. A short sentence works well.'
  if (/^(.)\1+$/.test(p)) return 'Avoid repeating one character.'
  if (/^(password|qwerty|12345|wardrobe)/i.test(p)) return 'That one is too easy to guess.'
  if (new Set(p).size < 5) return 'Use more varied characters.'
  return undefined
}
