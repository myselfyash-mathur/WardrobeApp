import { SUBTYPES } from '../style/labels'
// Domain model. Pure data, no browser APIs.

export type Slot = 'TOP' | 'BOTTOM' | 'FULL_BODY' | 'OUTER' | 'SHOES' | 'ACCESSORY'

export const CATEGORIES = {
  TOP: { label: 'Top', slot: 'TOP' },
  BOTTOM: { label: 'Bottom', slot: 'BOTTOM' },
  DRESS: { label: 'Dress / one-piece', slot: 'FULL_BODY' },
  OUTERWEAR: { label: 'Outerwear', slot: 'OUTER' },
  SHOES: { label: 'Shoes', slot: 'SHOES' },
  ACCESSORY: { label: 'Accessory', slot: 'ACCESSORY' },
  BAG: { label: 'Bag', slot: 'ACCESSORY' },
  OTHER: { label: 'Other', slot: 'ACCESSORY' },
} as const satisfies Record<string, { label: string; slot: Slot }>
export type Category = keyof typeof CATEGORIES
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as Category[]

export const PATTERNS = { SOLID: 'Solid', STRIPED: 'Striped', CHECKED: 'Checked', FLORAL: 'Floral', PRINTED: 'Printed', OTHER: 'Other' } as const
export type Pattern = keyof typeof PATTERNS

export const OCCASIONS = {
  CASUAL: { label: 'Casual', formality: 1 },
  WORK: { label: 'Work', formality: 3 },
  FORMAL: { label: 'Formal', formality: 5 },
  PARTY: { label: 'Party', formality: 3 },
  GYM: { label: 'Gym', formality: 0 },
  TRAVEL: { label: 'Travel', formality: 1 },
  DATE: { label: 'Date', formality: 3 },
  OUTDOOR: { label: 'Outdoor', formality: 1 },
} as const
export type Occasion = keyof typeof OCCASIONS
export const OCCASION_KEYS = Object.keys(OCCASIONS) as Occasion[]

export const SEASONS = { SPRING: 'Spring', SUMMER: 'Summer', AUTUMN: 'Autumn', WINTER: 'Winter' } as const
export type Season = keyof typeof SEASONS

export const WEATHER_TAGS = { HOT: 'Hot', WARM: 'Warm', MILD: 'Mild', COLD: 'Cold', RAINY: 'Rainy', WINDY: 'Windy', SNOWY: 'Snowy' } as const
export type WeatherTag = keyof typeof WEATHER_TAGS

export const STYLES = {
  CASUAL: 'Casual', CLASSIC: 'Classic', MINIMAL: 'Minimal', STREETWEAR: 'Streetwear', SPORTY: 'Sporty',
  BOHEMIAN: 'Bohemian', SMART_CASUAL: 'Smart casual', ETHNIC: 'Ethnic / traditional',
} as const
export type Style = keyof typeof STYLES

export const FEEDBACK = {
  LIKE: 'Like', DISLIKE: 'Dislike', TOO_HOT: 'Too hot', TOO_COLD: 'Too cold', NOT_MY_STYLE: 'Not my style', WORN: 'Worn',
} as const
export type FeedbackKind = keyof typeof FEEDBACK

export const COLOR_FAMILIES = {
  BLACK: { label: 'Black', hue: null, neutral: true, swatch: '#1d1d1f' },
  WHITE: { label: 'White', hue: null, neutral: true, swatch: '#f7f7f4' },
  GREY: { label: 'Grey', hue: null, neutral: true, swatch: '#8d8f93' },
  BEIGE: { label: 'Beige', hue: 40, neutral: true, swatch: '#d9c4a3' },
  BROWN: { label: 'Brown', hue: 25, neutral: true, swatch: '#6e4b33' },
  NAVY: { label: 'Navy', hue: 225, neutral: true, swatch: '#1f2a48' },
  RED: { label: 'Red', hue: 0, neutral: false, swatch: '#b8323a' },
  ORANGE: { label: 'Orange', hue: 30, neutral: false, swatch: '#de7a2c' },
  YELLOW: { label: 'Yellow', hue: 55, neutral: false, swatch: '#e8c234' },
  GREEN: { label: 'Green', hue: 120, neutral: false, swatch: '#3f8a4e' },
  TEAL: { label: 'Teal', hue: 175, neutral: false, swatch: '#1f8f86' },
  BLUE: { label: 'Blue', hue: 210, neutral: false, swatch: '#2f74c8' },
  PURPLE: { label: 'Purple', hue: 275, neutral: false, swatch: '#7a4c9e' },
  PINK: { label: 'Pink', hue: 330, neutral: false, swatch: '#e391ae' },
} as const satisfies Record<string, { label: string; hue: number | null; neutral: boolean; swatch: string }>
export type ColorFamily = keyof typeof COLOR_FAMILIES
export const COLOR_KEYS = Object.keys(COLOR_FAMILIES) as ColorFamily[]

export interface ColorSwatch { rgb: number; family: ColorFamily; share: number }

export interface ClothingItem {
  id: string
  category: Category
  name?: string
  colors: ColorSwatch[]
  pattern: Pattern
  material?: string
  brand?: string
  size?: string
  notes?: string
  /** 0 athletic .. 5 black-tie */
  formality: number
  /** 1 very light .. 5 very warm */
  warmth: number
  waterproof: boolean
  occasions: Occasion[]
  seasons: Season[]
  weather: WeatherTag[]
  favorite: boolean
  archived: boolean
  imageId: string
  thumbId: string
  sha256: string
  /** 64-bit difference hash as 16 hex chars */
  dhash: string
  /** Style embedding (L2-normalised). */
  embedding?: number[]
  embeddingModel?: string
  /** What the photo looks like (silhouette or vision model), used to flag a likely wrong category. */
  detected?: { category: Category; confident: boolean }
  /** Specific garment type from the vision model, e.g. "jeans" (see src/style/labels.json). */
  subtype?: string
  /** Which analysis produced the automatic fields; older items are re-read in the background. */
  analysisVersion?: number
  /** Fields the user set by hand: re-analysis never overwrites these. */
  edited?: EditableField[]
  createdAt: number
  updatedAt: number
}
export const EDITABLE_FIELDS = ['category', 'subtype', 'colors', 'pattern', 'material', 'formality', 'warmth', 'occasions'] as const
export type EditableField = (typeof EDITABLE_FIELDS)[number]

/** Sensible starting values when a category is chosen; the user can still change them. */
export const CATEGORY_DEFAULTS: Record<Category, { warmth: number; formality: number }> = {
  TOP: { warmth: 2, formality: 2 }, BOTTOM: { warmth: 2, formality: 2 }, DRESS: { warmth: 2, formality: 3 },
  OUTERWEAR: { warmth: 4, formality: 2 }, SHOES: { warmth: 1, formality: 2 }, ACCESSORY: { warmth: 1, formality: 2 },
  BAG: { warmth: 1, formality: 2 }, OTHER: { warmth: 1, formality: 2 },
}

export const slotOf = (i: Pick<ClothingItem, 'category'>): Slot => CATEGORIES[i.category].slot
export const primaryColor = (i: Pick<ClothingItem, 'colors'>): ColorFamily | undefined =>
  [...i.colors].sort((a, b) => b.share - a.share)[0]?.family
export const displayName = (i: ClothingItem): string => {
  if (i.name?.trim()) return i.name.trim()
  const c = primaryColor(i)
  const st = i.subtype ? SUBTYPES[i.subtype] : undefined
  const kind = st && st.category === i.category ? st.label.toLowerCase() : CATEGORIES[i.category].label.toLowerCase()
  const s = [c ? COLOR_FAMILIES[c].label : null, kind].filter(Boolean).join(' ')
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export interface Outfit {
  id: string
  itemIds: string[]
  source: 'RECOMMENDED' | 'MANUAL' | 'PHOTO'
  photoId?: string
  occasion?: Occasion
  favorite: boolean
  createdAt: number
}

export interface WearEntry {
  id: string
  outfitId: string
  day: number // local epoch day
  tempC?: number
  rainProb?: number
  occasion?: Occasion
  rating?: number
}

export interface FeedbackEntry {
  id: string
  outfitId?: string
  itemIds: string[]
  kind: FeedbackKind
  tempC?: number
  features?: number[]
  createdAt: number // epoch seconds
}

export type TemperatureUnit = 'C' | 'F'

export interface Preferences {
  onboarded: boolean
  styles: Style[]
  usualOccasions: Occasion[]
  favoriteColors: ColorFamily[]
  avoidColors: ColorFamily[]
  thermalBias: number // -2 hot .. +2 cold
  unit: TemperatureUnit
  activeStartHour: number
  activeEndHour: number
  defaultOccasion: Occasion
  trendsEnabled: boolean
  autoLockMinutes: number
  activeBoardId?: string
}

export const DEFAULT_PREFS: Preferences = {
  onboarded: false,
  styles: [],
  usualOccasions: ['CASUAL'],
  favoriteColors: [],
  avoidColors: [],
  thermalBias: 0,
  unit: 'C',
  activeStartHour: 8,
  activeEndHour: 20,
  defaultOccasion: 'CASUAL',
  trendsEnabled: false,
  autoLockMinutes: 5,
}

export interface SavedLocation { id: string; name: string; lat: number; lon: number; isDefault: boolean }

/** A style board: inspiration photos the style engine learns from. */
export interface StyleBoard {
  id: string
  name: string
  note?: string
  createdAt: number
  updatedAt: number
}

export interface Inspiration {
  id: string
  boardId: string
  imageId: string
  thumbId: string
  colors: ColorSwatch[]
  embedding: number[]
  embeddingModel: string
  /** Region-by-region reading of the outfit (top, bottom, shoes), used to recreate the look. */
  look?: StoredLook
  createdAt: number
}
export interface StoredRegion { colors: ColorSwatch[]; box: [number, number, number, number]; embedding?: number[]; subtype?: string }
export interface StoredLook {
  version: number
  model: string
  upper: StoredRegion
  lower: StoredRegion
  feet: StoredRegion
  onePiece: boolean
  styles?: { id: string; p: number }[]
}

export interface TrendArticle { url: string; title: string; source: string; publishedAt?: number; summary: string }
