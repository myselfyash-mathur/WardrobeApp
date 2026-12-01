import { hamming } from './imageMath'
import type { ClothingItem } from './types'

export const NEAR_THRESHOLD = 8
export type DuplicateMatch = { kind: 'exact'; item: ClothingItem } | { kind: 'similar'; item: ClothingItem; distance: number }

export function findDuplicate(sha: string, dhash: string, existing: ClothingItem[], excludeId?: string): DuplicateMatch | undefined {
  const others = existing.filter((i) => i.id !== excludeId)
  const exact = others.find((i) => i.sha256 === sha)
  if (exact) return { kind: 'exact', item: exact }
  const near = others.map((i) => [i, hamming(i.dhash, dhash)] as const).filter((x) => x[1] <= NEAR_THRESHOLD).sort((a, b) => a[1] - b[1])[0]
  return near ? { kind: 'similar', item: near[0], distance: near[1] } : undefined
}

export function duplicateGroups(items: ClothingItem[]): ClothingItem[][] {
  const rest = [...items]
  const groups: ClothingItem[][] = []
  while (rest.length) {
    const seed = rest.shift()!
    const group = [seed, ...rest.filter((i) => i.sha256 === seed.sha256 || hamming(i.dhash, seed.dhash) <= NEAR_THRESHOLD)]
    for (const g of group.slice(1)) rest.splice(rest.indexOf(g), 1)
    if (group.length > 1) groups.push(group)
  }
  return groups
}

const uniq = <T,>(a: T[]) => [...new Set(a)]
export const mergeItems = (keep: ClothingItem, drop: ClothingItem): ClothingItem => ({
  ...keep,
  name: keep.name ?? drop.name,
  material: keep.material ?? drop.material,
  brand: keep.brand ?? drop.brand,
  size: keep.size ?? drop.size,
  notes: [keep.notes, drop.notes].filter(Boolean).join('\n') || undefined,
  occasions: uniq([...keep.occasions, ...drop.occasions]),
  seasons: uniq([...keep.seasons, ...drop.seasons]),
  weather: uniq([...keep.weather, ...drop.weather]),
  waterproof: keep.waterproof || drop.waterproof,
  favorite: keep.favorite || drop.favorite,
})
