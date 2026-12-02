import type { Bytes } from "./crypto"
import type { Raster } from '../core/imageMath'

/**
 * Untrusted image intake. A photo can be a "polyglot" (an image that is also an HTML/JS/zip file),
 * carry a malicious payload after the image data, or contain GPS metadata. So:
 *  1. hard size limit,
 *  2. magic-byte check (only JPEG / PNG / WebP / HEIC / AVIF; SVG and everything else rejected),
 *  3. decode with the browser's image decoder only,
 *  4. redraw the pixels onto a fresh canvas and re-encode as a new JPEG.
 * Only the re-encoded pixels are ever stored or shown, so metadata and any hidden payload are gone.
 */

export const MAX_INPUT_BYTES = 25 * 1024 * 1024
const MAX_PIXELS = 40_000_000 // decompression-bomb guard

export class UnsupportedImageError extends Error {}

export function sniffImageType(head: Uint8Array): 'jpeg' | 'png' | 'webp' | 'heic' | 'avif' | undefined {
  const b = head
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png'
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp'
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12)
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic'
    if (brand === 'avif' || brand === 'avis') return 'avif'
  }
  return undefined
}

export interface CleanImage {
  /** SHA-256 of the original file, for exact-duplicate detection. */
  originalBytes: Bytes
  full: Bytes
  thumb: Bytes
  /** Small raster for on-device analysis. */
  analysis: Raster
}

function canvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c
}
async function toJpeg(c: OffscreenCanvas | HTMLCanvasElement, quality: number): Promise<Bytes> {
  const blob = 'convertToBlob' in c
    ? await c.convertToBlob({ type: 'image/jpeg', quality })
    : await new Promise<Blob>((res, rej) => (c as HTMLCanvasElement).toBlob((b) => (b ? res(b) : rej(new Error('encode failed'))), 'image/jpeg', quality))
  return new Uint8Array(await blob.arrayBuffer())
}

function draw(bmp: ImageBitmap, maxEdge: number) {
  const scale = Math.min(1, maxEdge / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale))
  const c = canvas(w, h)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
  if (!ctx) throw new UnsupportedImageError('Canvas unavailable')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, w, h)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  return { c, ctx, w, h }
}

export async function ingestImage(file: Blob, fullEdge = 1600, thumbEdge = 480): Promise<CleanImage> {
  if (file.size > MAX_INPUT_BYTES) throw new UnsupportedImageError('That photo is over 25 MB. Choose a smaller one.')
  if (file.size < 32) throw new UnsupportedImageError('That file is not a photo.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = sniffImageType(bytes.subarray(0, 16))
  if (!type) throw new UnsupportedImageError('Only JPEG, PNG, WebP, HEIC or AVIF photos can be added.')
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(new Blob([bytes], { type: `image/${type}` }), { imageOrientation: 'from-image' })
  } catch {
    throw new UnsupportedImageError(type === 'heic' ? 'This browser can’t open HEIC photos. On iPhone set Camera → Formats → Most Compatible, or share the photo as JPEG first.' : 'That photo could not be opened.')
  }
  if (bmp.width * bmp.height > MAX_PIXELS) { bmp.close(); throw new UnsupportedImageError('That photo is too large to process.') }
  try {
    const full = draw(bmp, fullEdge)
    const fullJpeg = await toJpeg(full.c, 0.85)
    const thumb = draw(bmp, thumbEdge)
    const thumbJpeg = await toJpeg(thumb.c, 0.8)
    // Large enough for the vision model to read the top, bottom and shoes of an outfit photo separately.
    const a = draw(bmp, 448)
    const img = a.ctx.getImageData(0, 0, a.w, a.h)
    return { originalBytes: bytes, full: fullJpeg, thumb: thumbJpeg, analysis: { width: a.w, height: a.h, data: img.data } }
  } finally {
    bmp.close()
  }
}

/** Re-validate stored or imported bytes before display (defence in depth). */
export function isSafeStoredImage(bytes: Uint8Array): boolean {
  return sniffImageType(bytes.subarray(0, 16)) === 'jpeg'
}
