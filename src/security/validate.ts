import {
  CATEGORIES, COLOR_FAMILIES, FEEDBACK, OCCASIONS, PATTERNS, SEASONS, STYLES, WEATHER_TAGS,
  EDITABLE_FIELDS, type ClothingItem, type EditableField, type FeedbackEntry, type StoredLook, type StoredRegion, type Inspiration, type Outfit, type Preferences, type SavedLocation, type StyleBoard, type WearEntry,
} from '../core/types'
import { STYLE_IDS, SUBTYPES } from '../style/labels'

/**
 * Strict validators for anything that comes from outside the running app (backup files, cached
 * JSON). Unknown fields are dropped, types and ranges are checked, strings are length-capped.
 * A value that fails validation is rejected, never "repaired" into something executable.
 */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.length <= max ? v : undefined)
const optStr = (v: unknown, max = 500) => (v === undefined || v === null ? undefined : str(v, max)?.replace(/[\u0000-\u001f‪-‮]/g, ''))
const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : undefined)
const bool = (v: unknown) => (typeof v === 'boolean' ? v : undefined)
const id = (v: unknown) => (typeof v === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : undefined)
const oneOf = <K extends string>(keys: Record<K, unknown>) => (v: unknown): K | undefined => (typeof v === 'string' && Object.hasOwn(keys, v) ? (v as K) : undefined)
const listOf = <T,>(v: unknown, f: (x: unknown) => T | undefined, max = 64): T[] | undefined => {
  if (!Array.isArray(v) || v.length > max) return undefined
  const out = v.map(f)
  return out.every((x) => x !== undefined) ? (out as T[]) : undefined
}
const need = <T,>(v: T | undefined, what: string): T => { if (v === undefined) throw new Error(`Invalid ${what}`); return v }

const category = oneOf(CATEGORIES), pattern = oneOf(PATTERNS), occasion = oneOf(OCCASIONS), seasonK = oneOf(SEASONS)
const weatherTag = oneOf(WEATHER_TAGS), color = oneOf(COLOR_FAMILIES), style = oneOf(STYLES), feedbackK = oneOf(FEEDBACK)
const swatch = (v: unknown) => isObj(v) && num(v.rgb, 0, 0xffffff) !== undefined && color(v.family) && num(v.share, 0, 1) !== undefined
  ? { rgb: v.rgb as number, family: color(v.family)!, share: v.share as number } : undefined
const embedding = (v: unknown) => listOf(v, (x) => num(x, -1.0001, 1.0001), 2048)
const subtypeId = (v: unknown) => (typeof v === 'string' && Object.hasOwn(SUBTYPES, v) ? v : undefined)
const editable = (v: unknown): EditableField | undefined => (typeof v === 'string' && (EDITABLE_FIELDS as readonly string[]).includes(v) ? (v as EditableField) : undefined)
const unit = (v: unknown) => num(v, 0, 1)
function region(v: unknown): StoredRegion {
  if (!isObj(v)) throw new Error('Invalid look region')
  const box = need(listOf(v.box, unit, 4), 'box')
  if (box.length !== 4) throw new Error('Invalid box')
  return {
    colors: need(listOf(v.colors, swatch, 4), 'region colors'), box: box as [number, number, number, number],
    embedding: v.embedding === undefined ? undefined : need(embedding(v.embedding), 'region embedding'),
    subtype: v.subtype === undefined ? undefined : need(subtypeId(v.subtype), 'region subtype'),
  }
}
function look(v: unknown): StoredLook | undefined {
  if (v === undefined) return undefined
  if (!isObj(v)) throw new Error('Invalid look')
  return {
    version: need(num(v.version, 0, 100), 'look version'), model: need(optStr(v.model, 64), 'look model'),
    upper: region(v.upper), lower: region(v.lower), feet: region(v.feet), onePiece: need(bool(v.onePiece), 'onePiece'),
    styles: v.styles === undefined ? undefined : need(listOf(v.styles, (x) => isObj(x) && STYLE_IDS.includes(x.id as string) && unit(x.p) !== undefined ? { id: x.id as string, p: x.p as number } : undefined, 5), 'styles'),
  }
}

export function validItem(v: unknown): ClothingItem {
  if (!isObj(v)) throw new Error('Invalid item')
  return {
    id: need(id(v.id), 'item id'), category: need(category(v.category), 'category'), name: optStr(v.name, 120),
    colors: need(listOf(v.colors, swatch, 8), 'colors'), pattern: need(pattern(v.pattern), 'pattern'),
    material: optStr(v.material, 80), brand: optStr(v.brand, 80), size: optStr(v.size, 40), notes: optStr(v.notes, 1000),
    formality: need(num(v.formality, 0, 5), 'formality'), warmth: need(num(v.warmth, 1, 5), 'warmth'),
    waterproof: need(bool(v.waterproof), 'waterproof'),
    occasions: need(listOf(v.occasions, occasion, 8), 'occasions'), seasons: need(listOf(v.seasons, seasonK, 4), 'seasons'),
    weather: need(listOf(v.weather, weatherTag, 7), 'weather'),
    favorite: need(bool(v.favorite), 'favorite'), archived: need(bool(v.archived), 'archived'),
    imageId: need(id(v.imageId), 'imageId'), thumbId: need(id(v.thumbId), 'thumbId'),
    sha256: need(str(v.sha256, 64), 'sha256'), dhash: need(typeof v.dhash === 'string' && /^[0-9a-f]{16}$/.test(v.dhash) ? v.dhash : undefined, 'dhash'),
    embedding: v.embedding === undefined ? undefined : need(embedding(v.embedding), 'embedding'),
    embeddingModel: optStr(v.embeddingModel, 64),
    detected: isObj(v.detected) && category(v.detected.category) && typeof v.detected.confident === 'boolean'
      ? { category: category(v.detected.category)!, confident: v.detected.confident } : undefined,
    subtype: v.subtype === undefined ? undefined : need(subtypeId(v.subtype), 'subtype'),
    analysisVersion: v.analysisVersion === undefined ? undefined : need(num(v.analysisVersion, 0, 1000), 'analysisVersion'),
    edited: v.edited === undefined ? undefined : need(listOf(v.edited, editable, EDITABLE_FIELDS.length), 'edited'),
    createdAt: need(num(v.createdAt, 0, 1e13), 'createdAt'), updatedAt: need(num(v.updatedAt, 0, 1e13), 'updatedAt'),
  }
}

export function validOutfit(v: unknown): Outfit {
  if (!isObj(v)) throw new Error('Invalid outfit')
  const src = v.source === 'RECOMMENDED' || v.source === 'MANUAL' || v.source === 'PHOTO' ? v.source : undefined
  return {
    id: need(id(v.id), 'outfit id'), itemIds: need(listOf(v.itemIds, id, 12), 'itemIds'), source: need(src, 'source'),
    photoId: v.photoId === undefined ? undefined : need(id(v.photoId), 'photoId'),
    occasion: v.occasion === undefined ? undefined : need(occasion(v.occasion), 'occasion'),
    favorite: need(bool(v.favorite), 'favorite'), createdAt: need(num(v.createdAt, 0, 1e13), 'createdAt'),
  }
}

export function validWear(v: unknown): WearEntry {
  if (!isObj(v)) throw new Error('Invalid wear entry')
  return {
    id: need(id(v.id), 'wear id'), outfitId: need(id(v.outfitId), 'outfitId'), day: need(num(v.day, 0, 1e6), 'day'),
    tempC: v.tempC === undefined ? undefined : num(v.tempC, -80, 70), rainProb: v.rainProb === undefined ? undefined : num(v.rainProb, 0, 100),
    occasion: v.occasion === undefined ? undefined : occasion(v.occasion), rating: v.rating === undefined ? undefined : num(v.rating, 1, 5),
  }
}

export function validFeedback(v: unknown): FeedbackEntry {
  if (!isObj(v)) throw new Error('Invalid feedback')
  return {
    id: need(id(v.id), 'feedback id'), outfitId: v.outfitId === undefined ? undefined : need(id(v.outfitId), 'outfitId'),
    itemIds: need(listOf(v.itemIds, id, 12), 'itemIds'), kind: need(feedbackK(v.kind), 'kind'),
    tempC: v.tempC === undefined ? undefined : num(v.tempC, -80, 70),
    features: v.features === undefined ? undefined : need(listOf(v.features, (x) => num(x, -10, 10), 16), 'features'),
    createdAt: need(num(v.createdAt, 0, 1e11), 'createdAt'),
  }
}

export function validBoard(v: unknown): StyleBoard {
  if (!isObj(v)) throw new Error('Invalid board')
  return { id: need(id(v.id), 'board id'), name: need(optStr(v.name, 60), 'board name'), note: optStr(v.note, 500), createdAt: need(num(v.createdAt, 0, 1e13), 'createdAt'), updatedAt: need(num(v.updatedAt, 0, 1e13), 'updatedAt') }
}

export function validInspiration(v: unknown): Inspiration {
  if (!isObj(v)) throw new Error('Invalid inspiration')
  return {
    id: need(id(v.id), 'inspiration id'), boardId: need(id(v.boardId), 'boardId'), imageId: need(id(v.imageId), 'imageId'), thumbId: need(id(v.thumbId), 'thumbId'),
    colors: need(listOf(v.colors, swatch, 8), 'colors'), embedding: need(embedding(v.embedding), 'embedding'),
    embeddingModel: need(optStr(v.embeddingModel, 64), 'embeddingModel'), look: look(v.look), createdAt: need(num(v.createdAt, 0, 1e13), 'createdAt'),
  }
}

export function validLocation(v: unknown): SavedLocation {
  if (!isObj(v)) throw new Error('Invalid location')
  return { id: need(id(v.id), 'location id'), name: need(optStr(v.name, 120), 'name'), lat: need(num(v.lat, -90, 90), 'lat'), lon: need(num(v.lon, -180, 180), 'lon'), isDefault: need(bool(v.isDefault), 'isDefault') }
}

export function validPrefs(v: unknown, fallback: Preferences): Preferences {
  if (!isObj(v)) return fallback
  return {
    onboarded: bool(v.onboarded) ?? fallback.onboarded,
    styles: listOf(v.styles, style, 8) ?? fallback.styles,
    usualOccasions: listOf(v.usualOccasions, occasion, 8) ?? fallback.usualOccasions,
    favoriteColors: listOf(v.favoriteColors, color, 14) ?? fallback.favoriteColors,
    avoidColors: listOf(v.avoidColors, color, 14) ?? fallback.avoidColors,
    thermalBias: num(v.thermalBias, -2, 2) ?? fallback.thermalBias,
    unit: v.unit === 'F' ? 'F' : 'C',
    activeStartHour: num(v.activeStartHour, 0, 23) ?? fallback.activeStartHour,
    activeEndHour: num(v.activeEndHour, 1, 24) ?? fallback.activeEndHour,
    defaultOccasion: occasion(v.defaultOccasion) ?? fallback.defaultOccasion,
    trendsEnabled: bool(v.trendsEnabled) ?? fallback.trendsEnabled,
    autoLockMinutes: num(v.autoLockMinutes, 1, 60) ?? fallback.autoLockMinutes,
    activeBoardId: v.activeBoardId === undefined ? undefined : id(v.activeBoardId),
  }
}
