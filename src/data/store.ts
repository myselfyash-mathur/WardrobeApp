import { useSyncExternalStore } from 'react'
import { localToday, systemClock } from '../core/dates'
import { findDuplicate, mergeItems, type DuplicateMatch } from '../core/duplicates'
import { dHash, garmentColors, guessPattern } from '../core/imageMath'
import { profile } from '../core/learner'
import { outfitKey, recommend, type Recommendation, type RecommendationResult } from '../core/recommender'
import {
  CATEGORY_DEFAULTS, type ClothingItem, DEFAULT_PREFS, type FeedbackEntry, type FeedbackKind, type Inspiration, type Occasion, type Outfit,
  type Preferences, type SavedLocation, type StyleBoard, type TrendArticle, type WearEntry,
} from '../core/types'
import { type DayWeather, type Forecast, localAlerts, summarizeDay, type WeatherAlert } from '../core/weather'
import { exportBackup, importBackup, type ImportSummary } from '../security/backup'
import { newId, sha256Hex } from '../security/crypto'
import { ingestImage, isSafeStoredImage } from '../security/ingest'
import { type NetEvent, onNetEvent } from '../security/net'
import { validPrefs } from '../security/validate'
import { Vault } from '../security/vault'
import { type BoardProfile, buildBoardProfile, paletteGaps, styleMatch, type PaletteGap } from '../style/engine'
import { getEmbedder, type Embedder } from '../style/embedder'
import { guessCategory } from '../core/shape'
import type { Raster } from '../core/imageMath'
import { fetchTrends } from './trends'
import { fetchForecast, sampleForecast } from './weatherApi'

export type Phase = 'loading' | 'new' | 'locked' | 'unlocked'
export type WeatherStatus = { kind: 'idle' | 'loading' | 'ok' | 'offline' | 'no-location'; message?: string }

export interface AppState {
  phase: Phase
  items: ClothingItem[]
  outfits: Outfit[]
  wear: WearEntry[]
  feedback: FeedbackEntry[]
  boards: StyleBoard[]
  inspirations: Inspiration[]
  locations: SavedLocation[]
  prefs: Preferences
  forecast?: Forecast
  weather: WeatherStatus
  netlog: NetEvent[]
  trends: { articles: TrendArticle[]; failed: string[]; fetchedAt?: number; loading: boolean }
  embeddingModel?: string
  demo: boolean
}

const initial = (): AppState => ({
  phase: 'loading', items: [], outfits: [], wear: [], feedback: [], boards: [], inspirations: [], locations: [],
  prefs: DEFAULT_PREFS, weather: { kind: 'idle' }, netlog: [], trends: { articles: [], failed: [], loading: false }, demo: false,
})

const WEATHER_MAX_AGE = 3600

class AppStore {
  private vault = new Vault()
  private state: AppState = initial()
  private listeners = new Set<() => void>()
  private urlCache = new Map<string, string>()
  private idleTimer?: ReturnType<typeof setTimeout>
  private hiddenAt?: number

  constructor() {
    onNetEvent((e) => {
      if (this.state.phase !== 'unlocked') return
      const log = [e, ...this.state.netlog].slice(0, 200)
      this.set({ netlog: log })
      void this.vault.put('netlog', 'log', log).catch(() => undefined)
    })
  }

  // ---- subscription
  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l) } }
  get = () => this.state
  private set(patch: Partial<AppState>) { this.state = { ...this.state, ...patch }; this.listeners.forEach((l) => l()) }

  // ---- lifecycle
  async boot() {
    this.set({ phase: (await this.vault.exists()) ? 'locked' : 'new' })
    if (typeof document !== 'undefined') {
      const activity = () => this.bumpIdle()
      for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(ev, activity, { passive: true })
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.hiddenAt = Date.now()
        else if (this.hiddenAt && Date.now() - this.hiddenAt > 60_000) this.lock()
      })
    }
  }

  private bumpIdle() {
    if (this.state.phase !== 'unlocked') return
    clearTimeout(this.idleTimer)
    this.idleTimer = setTimeout(() => this.lock(), this.state.prefs.autoLockMinutes * 60_000)
  }

  async create(passphrase: string) { await this.vault.create(passphrase); await this.loadAll() }
  async unlock(passphrase: string) { await this.vault.unlock(passphrase); await this.loadAll() }

  lock() {
    clearTimeout(this.idleTimer)
    this.vault.lock()
    for (const u of this.urlCache.values()) URL.revokeObjectURL(u)
    this.urlCache.clear()
    this.state = { ...initial(), phase: 'locked' }
    this.listeners.forEach((l) => l())
  }

  private async loadAll() {
    const v = this.vault
    const [items, outfits, wear, feedback, boards, inspirations, locations, settings, cache, netlog] = await Promise.all([
      v.getAll<ClothingItem>('items'), v.getAll<Outfit>('outfits'), v.getAll<WearEntry>('wear'), v.getAll<FeedbackEntry>('feedback'),
      v.getAll<StyleBoard>('boards'), v.getAll<Inspiration>('inspirations'), v.getAll<SavedLocation>('locations'),
      v.get<unknown>('settings', 'prefs'), v.get<Forecast>('cache', 'forecast'), v.get<NetEvent[]>('netlog', 'log'),
    ])
    this.set({
      phase: 'unlocked', items: items.sort((a, b) => b.createdAt - a.createdAt), outfits, wear, feedback, boards, inspirations, locations,
      prefs: validPrefs(settings, DEFAULT_PREFS), forecast: cache, netlog: netlog ?? [],
    })
    this.bumpIdle()
    void getEmbedder().then((e) => { this.set({ embeddingModel: e.model }); void this.reembed() })
    void this.refreshWeather(false)
  }

  /** When the vision model changes (e.g. you add it later), re-read existing photos on this device in the background. */
  private async reembed() {
    const embedder = await getEmbedder()
    const read = async (imageId: string) => {
      const bytes = await this.vault.getBlob(imageId)
      if (!bytes || !isSafeStoredImage(bytes)) return undefined
      const { analysis } = await ingestImage(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
      return { analysis, embedding: await embedder.embed(analysis) }
    }
    for (const it of this.state.items.filter((i) => i.embeddingModel !== embedder.model || !i.detected)) {
      if (this.state.phase !== 'unlocked') return
      try {
        const r = await read(it.imageId); if (!r) continue
        const next = { ...it, embedding: r.embedding, embeddingModel: embedder.model, detected: detectCategory(r.analysis, r.embedding, embedder) }
        await this.vault.put('items', next.id, next)
        this.set({ items: this.state.items.map((i) => (i.id === next.id ? next : i)) })
      } catch { /* leave it; it's retried next unlock */ }
    }
    for (const x of this.state.inspirations.filter((i) => i.embeddingModel !== embedder.model)) {
      if (this.state.phase !== 'unlocked') return
      try {
        const r = await read(x.imageId); if (!r) continue
        const next = { ...x, embedding: r.embedding, embeddingModel: embedder.model }
        await this.vault.put('inspirations', next.id, next)
        this.set({ inspirations: this.state.inspirations.map((i) => (i.id === next.id ? next : i)) })
      } catch { /* retried next unlock */ }
    }
  }

  // ---- images
  async imageUrl(id: string): Promise<string | undefined> {
    const hit = this.urlCache.get(id)
    if (hit) return hit
    const bytes = await this.vault.getBlob(id)
    if (!bytes || !isSafeStoredImage(bytes)) return undefined
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))
    this.urlCache.set(id, url)
    return url
  }

  private async storeImage(file: Blob) {
    const clean = await ingestImage(file)
    const imageId = newId(), thumbId = newId()
    await this.vault.putBlob(imageId, clean.full)
    await this.vault.putBlob(thumbId, clean.thumb)
    return { clean, imageId, thumbId }
  }

  // ---- items
  async addItem(file: Blob): Promise<{ item: ClothingItem; duplicate?: DuplicateMatch }> {
    const { clean, imageId, thumbId } = await this.storeImage(file)
    const embedder = await getEmbedder()
    const now = Date.now()
    const embedding = await embedder.embed(clean.analysis)
    const detected = detectCategory(clean.analysis, embedding, embedder)
    const item: ClothingItem = {
      id: newId(), category: detected.category, colors: garmentColors(clean.analysis), pattern: guessPattern(clean.analysis),
      ...CATEGORY_DEFAULTS[detected.category], waterproof: false, detected, occasions: [], seasons: [], weather: [], favorite: false, archived: false,
      imageId, thumbId, sha256: await sha256Hex(clean.originalBytes), dhash: dHash(clean.analysis),
      embedding, embeddingModel: embedder.model, createdAt: now, updatedAt: now,
    }
    return { item, duplicate: findDuplicate(item.sha256, item.dhash, this.state.items) }
  }

  async discardDraft(item: ClothingItem) { await this.vault.deleteBlob(item.imageId, item.thumbId) }

  async saveItem(item: ClothingItem) {
    const next = { ...item, updatedAt: Date.now() }
    await this.vault.put('items', next.id, next)
    const exists = this.state.items.some((i) => i.id === next.id)
    this.set({ items: exists ? this.state.items.map((i) => (i.id === next.id ? next : i)) : [next, ...this.state.items] })
  }

  async deleteItem(id: string) {
    const item = this.state.items.find((i) => i.id === id)
    if (!item) return
    await this.vault.delete('items', id)
    await this.vault.deleteBlob(item.imageId, item.thumbId)
    const outfits = this.state.outfits.map((o) => ({ ...o, itemIds: o.itemIds.filter((x) => x !== id) }))
    for (const o of outfits) await this.vault.put('outfits', o.id, o)
    this.set({ items: this.state.items.filter((i) => i.id !== id), outfits })
  }

  async mergeItems(keepId: string, dropId: string) {
    const keep = this.state.items.find((i) => i.id === keepId), drop = this.state.items.find((i) => i.id === dropId)
    if (!keep || !drop) return
    await this.saveItem(mergeItems(keep, drop))
    const outfits = this.state.outfits.map((o) => (o.itemIds.includes(dropId) ? { ...o, itemIds: [...new Set(o.itemIds.map((x) => (x === dropId ? keepId : x)))] } : o))
    for (const o of outfits) await this.vault.put('outfits', o.id, o)
    this.set({ outfits })
    await this.deleteItem(dropId)
  }

  // ---- outfits & feedback
  private async saveOutfit(itemIds: string[], source: Outfit['source'], occasion?: Occasion, photoId?: string): Promise<Outfit> {
    const key = outfitKey(itemIds)
    const existing = source === 'RECOMMENDED' ? this.state.outfits.find((o) => o.source === source && outfitKey(o.itemIds) === key) : undefined
    if (existing) return existing
    const o: Outfit = { id: newId(), itemIds, source, occasion, photoId, favorite: false, createdAt: Date.now() }
    await this.vault.put('outfits', o.id, o)
    this.set({ outfits: [o, ...this.state.outfits] })
    return o
  }

  async feedbackOn(rec: Recommendation, kind: FeedbackKind, occasion: Occasion, day?: DayWeather) {
    const o = await this.saveOutfit(rec.items.map((i) => i.id), 'RECOMMENDED', occasion)
    const f: FeedbackEntry = { id: newId(), outfitId: o.id, itemIds: rec.items.map((i) => i.id), kind, tempC: day?.meanApparentC, features: rec.features, createdAt: systemClock.now() }
    await this.vault.put('feedback', f.id, f)
    const patch: Partial<AppState> = { feedback: [...this.state.feedback, f] }
    if (kind === 'WORN') {
      const w: WearEntry = { id: newId(), outfitId: o.id, day: day?.day ?? localToday(systemClock), tempC: day?.meanApparentC, rainProb: day?.maxRainProb, occasion }
      await this.vault.put('wear', w.id, w)
      patch.wear = [w, ...this.state.wear]
    }
    this.set(patch)
  }

  async toggleFavoriteOutfit(rec: Recommendation, occasion: Occasion) {
    const o = await this.saveOutfit(rec.items.map((i) => i.id), 'RECOMMENDED', occasion)
    const next = { ...o, favorite: !o.favorite }
    await this.vault.put('outfits', next.id, next)
    this.set({ outfits: this.state.outfits.map((x) => (x.id === next.id ? next : x)) })
    return next.favorite
  }

  async setOutfitFavorite(id: string, favorite: boolean) {
    const o = this.state.outfits.find((x) => x.id === id)
    if (!o) return
    const next = { ...o, favorite }
    await this.vault.put('outfits', id, next)
    this.set({ outfits: this.state.outfits.map((x) => (x.id === id ? next : x)) })
  }

  async logOutfit(a: { itemIds: string[]; day: number; occasion: Occasion; rating?: number; photo?: Blob }) {
    let photoId: string | undefined
    if (a.photo) { const { imageId } = await this.storeImage(a.photo); photoId = imageId }
    const o = await this.saveOutfit(a.itemIds, a.photo ? 'PHOTO' : 'MANUAL', a.occasion, photoId)
    const d = this.state.forecast ? summarizeDay(this.state.forecast, a.day, this.state.prefs.activeStartHour, this.state.prefs.activeEndHour) : undefined
    const w: WearEntry = { id: newId(), outfitId: o.id, day: a.day, tempC: d?.meanApparentC, rainProb: d?.maxRainProb, occasion: a.occasion, rating: a.rating }
    await this.vault.put('wear', w.id, w)
    const fb: FeedbackEntry[] = []
    if (a.itemIds.length) {
      const kind: FeedbackKind = a.rating === undefined || a.rating === 3 ? 'WORN' : a.rating >= 4 ? 'LIKE' : 'DISLIKE'
      fb.push({ id: newId(), outfitId: o.id, itemIds: a.itemIds, kind, tempC: d?.meanApparentC, createdAt: systemClock.now() })
      if (kind !== 'WORN') fb.push({ id: newId(), outfitId: o.id, itemIds: a.itemIds, kind: 'WORN', createdAt: systemClock.now() })
      for (const f of fb) await this.vault.put('feedback', f.id, f)
    }
    this.set({ wear: [w, ...this.state.wear], feedback: [...this.state.feedback, ...fb] })
  }

  async deleteWear(id: string) {
    await this.vault.delete('wear', id)
    this.set({ wear: this.state.wear.filter((w) => w.id !== id) })
  }

  // ---- style boards
  async createBoard(name: string, note?: string): Promise<StyleBoard> {
    const b: StyleBoard = { id: newId(), name: name.trim().slice(0, 60) || 'Untitled board', note, createdAt: Date.now(), updatedAt: Date.now() }
    await this.vault.put('boards', b.id, b)
    this.set({ boards: [...this.state.boards, b] })
    return b
  }
  async renameBoard(id: string, name: string, note?: string) {
    const b = this.state.boards.find((x) => x.id === id)
    if (!b) return
    const next = { ...b, name: name.trim().slice(0, 60) || b.name, note, updatedAt: Date.now() }
    await this.vault.put('boards', id, next)
    this.set({ boards: this.state.boards.map((x) => (x.id === id ? next : x)) })
  }
  async deleteBoard(id: string) {
    for (const i of this.state.inspirations.filter((x) => x.boardId === id)) { await this.vault.delete('inspirations', i.id); await this.vault.deleteBlob(i.imageId, i.thumbId) }
    await this.vault.delete('boards', id)
    const prefs = this.state.prefs.activeBoardId === id ? { ...this.state.prefs, activeBoardId: undefined } : this.state.prefs
    await this.vault.put('settings', 'prefs', prefs)
    this.set({ boards: this.state.boards.filter((b) => b.id !== id), inspirations: this.state.inspirations.filter((i) => i.boardId !== id), prefs })
  }
  async addInspirations(boardId: string, files: Blob[], onProgress?: (done: number) => void): Promise<string[]> {
    const embedder = await getEmbedder()
    const errors: string[] = []
    const added: Inspiration[] = []
    for (const [n, f] of files.slice(0, 40).entries()) {
      try {
        const { clean, imageId, thumbId } = await this.storeImage(f)
        const insp: Inspiration = { id: newId(), boardId, imageId, thumbId, colors: garmentColors(clean.analysis), embedding: await embedder.embed(clean.analysis), embeddingModel: embedder.model, createdAt: Date.now() }
        await this.vault.put('inspirations', insp.id, insp)
        added.push(insp)
      } catch (e) {
        errors.push((e as Error).message)
      }
      onProgress?.(n + 1)
    }
    this.set({ inspirations: [...this.state.inspirations, ...added] })
    return errors
  }
  async removeInspiration(id: string) {
    const i = this.state.inspirations.find((x) => x.id === id)
    if (!i) return
    await this.vault.delete('inspirations', id)
    await this.vault.deleteBlob(i.imageId, i.thumbId)
    this.set({ inspirations: this.state.inspirations.filter((x) => x.id !== id) })
  }

  boardProfile(boardId: string): BoardProfile | undefined {
    const model = this.state.embeddingModel
    if (!model) return undefined
    return buildBoardProfile(this.state.inspirations.filter((i) => i.boardId === boardId), model)
  }
  boardGaps(boardId: string): PaletteGap[] {
    const p = this.boardProfile(boardId)
    return p ? paletteGaps(p, this.state.items) : []
  }

  // ---- recommendations
  plan(a: { occasion: Occasion; rainReady: boolean; seed: number; exclude: string[]; mustInclude?: string[]; boardId?: string; count?: number }): { day?: DayWeather; result: RecommendationResult; dayNum: number; alerts: WeatherAlert[] } {
    const s = this.state
    const now = systemClock.now()
    const f = s.forecast
    const today = f ? Math.floor((now + f.offsetSec) / 86400) : localToday(systemClock)
    const hourNow = f ? Math.floor((((now + f.offsetSec) % 86400) + 86400) % 86400 / 3600) : new Date().getHours()
    const dayNum = hourNow >= s.prefs.activeEndHour ? today + 1 : today
    const day = f ? summarizeDay(f, dayNum, s.prefs.activeStartHour, s.prefs.activeEndHour) : undefined
    const learned = profile(s.feedback, s.prefs.thermalBias, now)
    const lastWorn: Record<string, number> = {}
    for (const w of s.wear) {
      const o = s.outfits.find((x) => x.id === w.outfitId)
      for (const id of o?.itemIds ?? []) lastWorn[id] = Math.max(lastWorn[id] ?? -Infinity, w.day)
    }
    const board = a.boardId ? s.boards.find((b) => b.id === a.boardId) : undefined
    const bp = board ? this.boardProfile(board.id) : undefined
    const result = recommend({
      items: s.items, day, occasion: a.occasion, prefs: s.prefs,
      daysSinceWorn: Object.fromEntries(Object.entries(lastWorn).map(([k, v]) => [k, dayNum - v])),
      affinity: learned.affinity, pairAffinity: learned.pairAffinity, dislikedCombos: learned.dislikedCombos, weights: learned.weights, warmthOffsetC: learned.warmthOffsetC,
      rainReady: a.rainReady, seed: a.seed, exclude: a.exclude, mustInclude: a.mustInclude, count: a.count ?? 4, latitude: f?.lat,
      styleBoard: board && bp ? { name: board.name, weight: 0.45, match: (items) => styleMatch(bp, board.name, items) } : undefined,
    })
    return { day, result, dayNum, alerts: f ? localAlerts(f, dayNum) : [] }
  }

  // ---- preferences
  async updatePrefs(patch: Partial<Preferences>) {
    const prefs = { ...this.state.prefs, ...patch }
    await this.vault.put('settings', 'prefs', prefs)
    this.set({ prefs })
    if (patch.autoLockMinutes) this.bumpIdle()
  }

  // ---- weather & locations
  async refreshWeather(force: boolean) {
    const s = this.state
    if (s.demo) return
    if (!force && s.forecast && systemClock.now() - s.forecast.fetchedAt < WEATHER_MAX_AGE) { this.set({ weather: { kind: 'ok' } }); return }
    const loc = s.locations.find((l) => l.isDefault) ?? s.locations[0]
    if (!loc) { this.set({ weather: { kind: s.forecast ? 'ok' : 'no-location' } }); return }
    this.set({ weather: { kind: 'loading' } })
    try {
      const f = await fetchForecast(loc.lat, loc.lon, loc.name)
      await this.vault.put('cache', 'forecast', f)
      this.set({ forecast: f, weather: { kind: 'ok' } })
    } catch {
      this.set({ weather: { kind: 'offline', message: s.forecast ? 'Showing your last saved forecast.' : 'Couldn’t reach the weather service. Check your connection and try again.' } })
    }
  }

  async addLocation(name: string, lat: number, lon: number) {
    const loc: SavedLocation = { id: newId(), name: name.slice(0, 120), lat, lon, isDefault: true }
    const others = this.state.locations.map((l) => ({ ...l, isDefault: false }))
    for (const l of others) await this.vault.put('locations', l.id, l)
    await this.vault.put('locations', loc.id, loc)
    this.set({ locations: [loc, ...others] })
    await this.refreshWeather(true)
  }
  async setDefaultLocation(id: string) {
    const locations = this.state.locations.map((l) => ({ ...l, isDefault: l.id === id }))
    for (const l of locations) await this.vault.put('locations', l.id, l)
    this.set({ locations })
    await this.refreshWeather(true)
  }
  async removeLocation(id: string) {
    await this.vault.delete('locations', id)
    const rest = this.state.locations.filter((l) => l.id !== id)
    if (rest.length && !rest.some((l) => l.isDefault)) { rest[0] = { ...rest[0]!, isDefault: true }; await this.vault.put('locations', rest[0].id, rest[0]) }
    this.set({ locations: rest })
  }

  // ---- trends
  async refreshTrends() {
    this.set({ trends: { ...this.state.trends, loading: true } })
    const r = await fetchTrends()
    this.set({ trends: { ...r, fetchedAt: systemClock.now(), loading: false } })
  }

  // ---- data management
  async changePassphrase(current: string, next: string) { await this.vault.changePassphrase(current, next) }
  exportBackup(passphrase: string) { return exportBackup(this.vault, passphrase) }
  async importBackup(file: Blob, passphrase: string): Promise<ImportSummary> { const s = await importBackup(this.vault, file, passphrase); await this.loadAll(); return s }
  async eraseEverything() {
    for (const u of this.urlCache.values()) URL.revokeObjectURL(u)
    this.urlCache.clear()
    await this.vault.destroy()
    navigator.serviceWorker?.controller?.postMessage('clear-caches')
    this.vault = new Vault()
    this.state = { ...initial(), phase: 'new' }
    this.listeners.forEach((l) => l())
  }

  // ---- development preview only (the demo module is never included in production builds)
  async loadDemo() {
    if (!import.meta.env.DEV) return
    const { demoItems, demoBoards } = await import('./demo')
    for (const d of await demoItems()) {
      const { item } = await this.addItem(d.blob)
      await this.saveItem({ ...item, ...d.meta })
    }
    for (const b of await demoBoards()) {
      const board = await this.createBoard(b.name, b.note)
      await this.addInspirations(board.id, b.blobs)
    }
    const first = this.state.boards[0]?.id
    await this.updatePrefs({ onboarded: true, styles: ['MINIMAL', 'SMART_CASUAL'], activeBoardId: first })
    await this.addDemoLocation()
    this.set({ demo: true, forecast: sampleForecast(systemClock.now(), systemClock.offsetSec()), weather: { kind: 'ok' } })
  }
  private async addDemoLocation() {
    const loc: SavedLocation = { id: newId(), name: 'Jaipur, Rajasthan', lat: 26.91, lon: 75.79, isDefault: true }
    await this.vault.put('locations', loc.id, loc)
    this.set({ locations: [loc] })
  }
}

export const store = new AppStore()
/** Whole app state; re-renders on any change (the state object is replaced, never mutated). */
export function useAppState(): AppState {
  return useSyncExternalStore(store.subscribe, store.get)
}

/** Vision model's answer when it has one, otherwise the silhouette heuristic. */
function detectCategory(analysis: Raster, embedding: number[], embedder: Embedder): { category: ClothingItem['category']; confident: boolean } {
  const fromModel = embedder.categorize?.(embedding)
  if (fromModel?.confident) return fromModel
  const g = guessCategory(analysis)
  return { category: g.category, confident: g.confident }
}
