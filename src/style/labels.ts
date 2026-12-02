import raw from './labels.json'
import type { Category, Occasion, Pattern } from '../core/types'

export interface Subtype {
  id: string
  label: string
  category: Category
  /** Pieces in the same group are interchangeable in a look (jeans ↔ chinos ↔ trousers). */
  group: string
  formality: number
  warmth: number
  occasions: Occasion[]
  waterproof?: boolean
}

export const SUBTYPES: Record<string, Subtype> = Object.fromEntries(
  (raw.subtypes as (Subtype & { prompts: string[] })[]).map(({ prompts: _p, ...s }) => [s.id, s]),
)
export const SUBTYPE_IDS = Object.keys(SUBTYPES)
export const subtypesIn = (cats: Category[]) => SUBTYPE_IDS.filter((id) => cats.includes(SUBTYPES[id]!.category))
export const PATTERN_IDS = raw.patterns.map((p) => p.id as Pattern)
export const MATERIAL_IDS = raw.materials.map((m) => m.id)
export const STYLE_IDS = raw.styles.map((s) => s.id)

/** How well one kind of piece stands in for another in a look: same type 1, same group 0.75, same category 0.4. */
export function subtypeSimilarity(a?: string, b?: string): number | undefined {
  if (!a || !b) return undefined
  if (a === b) return 1
  const x = SUBTYPES[a], y = SUBTYPES[b]
  if (!x || !y) return undefined
  if (x.group === y.group) return 0.75
  return x.category === y.category ? 0.4 : 0
}
