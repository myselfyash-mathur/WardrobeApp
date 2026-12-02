import type { ColorFamily } from './types'

/** CIE Lab (D65) and LCh helpers. Lab distances match how different two colours look to people. */
export type Lab = [number, number, number]

const lin = (c: number) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)

export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = lin(r), G = lin(g), B = lin(b)
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883
  const fx = f(x), fy = f(y), fz = f(z)
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)]
}

/** Cache at 64 levels per channel (±2 per channel): fine enough that near-neutrals keep their tint. */
const cache = new Float32Array(64 * 64 * 64 * 3).fill(NaN)
export function labOf(r: number, g: number, b: number): Lab {
  const k = ((r >> 2) * 4096 + (g >> 2) * 64 + (b >> 2)) * 3
  if (Number.isNaN(cache[k]!)) { const l = rgbToLab((r & 252) + 2, (g & 252) + 2, (b & 252) + 2); cache[k] = l[0]; cache[k + 1] = l[1]; cache[k + 2] = l[2] }
  return [cache[k]!, cache[k + 1]!, cache[k + 2]!]
}

export const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
export const chroma = (l: Lab) => Math.hypot(l[1], l[2])
export const hueDeg = (l: Lab) => ((Math.atan2(l[2], l[1]) * 180) / Math.PI + 360) % 360

/**
 * Names a colour the way you would on a clothes label. Works in LCh: lightness, colourfulness, hue.
 * Low-colourfulness colours are neutrals (black, grey, white, beige, brown, navy) rather than being
 * forced into a hue bucket, which is what made dark jeans "purple" or cream "yellow" before.
 */
export function familyOfLab(l: Lab): ColorFamily {
  const [L] = l
  const C = chroma(l), h = hueDeg(l)
  // Navy and dark denim: dark, bluish, not very colourful.
  if (h >= 230 && h < 310 && L < 30 && C >= 7) return 'NAVY'
  // Very light, barely tinted: ivory and cream read as beige, anything else as white.
  if (L > 82 && C < 12) return h >= 40 && h < 135 && C >= 6 ? 'BEIGE' : 'WHITE'
  if (C < 8 || (L < 20 && C < 16)) {
    if (C >= 4.5 && h >= 45 && h < 110 && L >= 60) return 'BEIGE'
    if (L < 23) return 'BLACK'
    if (L > 86) return 'WHITE'
    return 'GREY'
  }
  // Warm, muted colours: cream / beige / khaki / camel above, browns below.
  if (h >= 40 && h < 105 && C < (L >= 55 ? 34 : 30)) {
    if (L >= 72 && C < 14) return L > 90 && C < 9 ? 'WHITE' : 'BEIGE'
    if (L >= 58) return 'BEIGE'
    if (h >= 85 && L < 58) return 'GREEN'        // olive
    return 'BROWN'
  }
  if (h >= 30 && h < 75 && L < 50 && C < 50) return 'BROWN'
  if (h >= 345 || h < 45) {
    if (L > 62 && C < 50) return 'PINK'
    return 'RED'
  }
  if (h < 75) return 'ORANGE'
  if (h < 108) return 'YELLOW'
  if (h < 175) return 'GREEN'
  if (h < 232) return 'TEAL'
  if (h < 305) return L < 30 ? 'NAVY' : 'BLUE'
  if (h < 345) return h > 330 && L > 68 ? 'PINK' : 'PURPLE'
  return 'RED'
}

/** Skin tones span a narrow band of warm hues and moderate colourfulness. */
export function looksLikeSkin(l: Lab): boolean {
  const C = chroma(l), h = hueDeg(l)
  return l[0] > 25 && l[0] < 88 && C > 8 && C < 40 && h > 25 && h < 75
}
