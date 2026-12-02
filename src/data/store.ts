import { useSyncExternalStore } from 'react'
import { localToday, systemClock } from '../core/dates'
import { findDuplicate, mergeItems, type DuplicateMatch } from '../core/duplicates'
import { dHash } from '../core/imageMath'
import { LOOK_VERSION } from '../core/analyze'
import { profile } from '../core/learner'
import { outfitKey, recommend, type Recommendation, type RecommendationResult } from '../core/recommender'
import {
  type ClothingItem, DEFAULT_PREFS, type StoredLook, type FeedbackEntry, type FeedbackKind, type Inspiration, type Occasion, type Outfit,
  type Preferences, type SavedLocation, type StyleBoard, type TrendArticle, type WearEntry,
} from '../core/types'
import { type DayWeather, type Forecast, localAlerts, summarizeDay, type WeatherAlert } from '../core/weather'
import { exportBackup, importBackup, type ImportSummary } from '../security/backup'
import { newId, sha256Hex } from '../security/crypto'
import { ingestImage, isSafeStoredImage } from '../security/ingest'
import { type NetEvent, onNetEvent } from '../security/net'
import { validPrefs } from '../security/validate'
import { Vault } from '../security/vault'
import { type BoardProfile, buildBoardProfile, paletteGaps, type PaletteGap } from '../style/engine'
import { currentEmbedder, getEmbedder, modelStatus, onModelStatus, type ModelStatus } from '../style/embedder'
import { ANALYSIS_VERSION, detectGarment, detectLook, type GarmentDetection, type LookDetection } from '../style/detect'
import { outfitVsBoard, recreateBoard, type Recreation } from '../style/recreate'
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
  /** On-device vision model: absent, downloading (with progress), ready or failed. */
  model: ModelStatus
  /** Photos re-read in the background after an update or when the model arrives. */
  reanalysing?: { done: number; total: number }
  demo: boolean
}

const initial = (): AppState => ({
  phase: 'loading', items: [], outfits: [], wear: [], feedback: [], boards: [], inspirations: [], locations: [],
  prefs: DEFAULT_PREFS, weather: { kind: 'idle' }, netlog: [], trends: { articles: [], failed: [], loading: false }, demo: false,
  model: modelStatus(),
})

const WEATHER_MAX_AGE = 3600

class AppStore {
  private vault = new Vault()
  private state: AppState = initial()
  private listeners = new Set<() => void>()
  private urlCache = new Map<string, string>()
  private idleTimer?: ReturnType<typeof setTimeout>
  private hiddenAt?: number
  private offModel?: () => void
  private reanalysing = false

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
    this.set({ embeddingModel: currentEmbedder().model, model: modelStatus() })
    this.offModel ??= onModelStatus((m) => this.set({ model: m }))
    // Bring older photos up to the current analysis now, then again once the model has downloaded.
    void this.reanalyse()
    void getEmbedder().then((e) => { if (e.model !== this.state.embeddingModel) { this.set({ embeddingModel: e.model }); void this.reanalyse() } })
    void this.refreshWeather(false)
  }

  /**
   * Re-reads photos saved by an older analysis or a different model, on this device, in the background.
   * Fields you changed by hand are never overwritten.
   */
  private async reanalyse() {
    if (this.reanalysing) return
    this.reanalysing = true
    try {
      const embedder = currentEmbedder()
      const read = async (imageId: string) => {
        const bytes = await this.vault.getBlob(imageId)
        if (!bytes || !isSafeStoredImage(bytes)) return undefined
        return (await ingestImage(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }))).analysis
      }
      const items = this.state.items.filter((i) => (i.analysisVersion ?? 0) < ANALYSIS_VERSION || i.embeddingModel !== embedder.model)
      const looks = this.state.inspirations.filter((i) => (i.look?.version ?? 0) < LOOK_VERSION || i.embeddingModel !== embedder.model)
      const total = items.length + looks.length
      let done = 0
      if (total) this.set({ reanalysing: { done, total } })
      for (const it of items) {
        if (this.state.phase !== 'unlocked' || currentEmbedder().model !== embedder.model) break
        try {
          const raster = await read(it.imageId)
          if (raster) {
            const next = applyDetection(it, await detectGarment(raster, embedder))
            await this.vault.put('items', next.id, next)
            this.set({ items: this.state.items.map((i) => (i.id === next.id ? { ...next, edited: i.edited ?? next.edited } : i)) })
          }
        } catch { /* retried next time */ }
        this.set({ reanalysing: { done: ++done, total } })
      }
      for (const x of looks) {
        if (this.state.phase !== 'unlocked' || currentEmbedder().model !== embedder.model) break
        try {
          const raster = await read(x.imageId)
          if (raster) {
            const d = await detectLook(raster, embedder)
            const next: Inspiration = { ...x, ...lookFields(d) }
            await this.vault.put('inspirations', next.id, next)
            this.set({ inspirations: this.state.inspirations.map((i) => (i.id === next.id ? next : i)) })
          }
        } catch { /* retried next time */ }
        this.set({ reanalysing: { done: ++done, total } })
      }
    } finally {
      this.reanalysing = false
      this.set({ reanalysing: undefined })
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
  /** Reads a photo into an unsaved draft. The photo is encrypted immediately; discard the draft to delete it. */
  async addItem(file: Blob): Promise<{ item: ClothingItem; duplicate?: DuplicateMatch; detection: GarmentDetection }> {
    const { clean, imageId, thumbId } = await this.storeImage(file)
    const detection = await detectGarment(clean.analysis, currentEmbedder())
    const now = Date.now()
    const base: ClothingItem = {
      id: newId(), category: detection.category, colors: [], pattern: 'SOLID', formality: 2, warmth: 2, waterproof: false,
      occasions: [], seasons: [], weather: [], favorite: false, archived: false, edited: [],
      imageId, thumbId, sha256: await sha256Hex(clean.originalBytes), dhash: dHash(clean.analysis), createdAt: now, updatedAt: now,
    }
    const item = applyDetection(base, detection)
    return { item, duplicate: findDuplicate(item.sha256, item.dhash, this.state.items), detection }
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
    const embedder = currentEmbedder()
    const errors: string[] = []
    const added: Inspiration[] = []
    for (const [n, f] of files.slice(0, 40).entries()) {
      try {
        const { clean, imageId, thumbId } = await this.storeImage(f)
        const d = await detectLook(clean.analysis, embedder)
        const insp: Inspiration = { id: newId(), boardId, imageId, thumbId, createdAt: Date.now(), ...lookFields(d) }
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
  /** Scores a given outfit like any suggestion (weather, occasion, learning), so it can be rated or worn. */
  evaluate(items: ClothingItem[], occasion: Occasion, boardId?: string): Recommendation | undefined {
    const ids = items.map((i) => i.id)
    const r = this.plan({ occasion, rainReady: false, seed: 0, exclude: [], mustInclude: ids, boardId, count: 1 }).result.outfits[0]
    return r && ids.every((id) => r.items.some((i) => i.id === id)) ? r : undefined
  }

  /** Each pinned look on a board, rebuilt from the wardrobe (best match first). */
  recreations(boardId: string, occasion?: Occasion): Recreation[] {
    const looks = this.state.inspirations.filter((i) => i.boardId === boardId && i.look)
    const f = this.state.forecast
    const day = f ? summarizeDay(f, Math.floor((systemClock.now() + f.offsetSec) / 86400), this.state.prefs.activeStartHour, this.state.prefs.activeEndHour) : undefined
    const needsOuter = !!day && (day.minApparentC < 14 || day.rainWindows.length > 0)
    return recreateBoard(looks, this.state.items, { occasion, needsOuter, model: currentEmbedder().model })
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
    const looks = board ? s.inspirations.filter((i) => i.boardId === board.id && i.look) : []
    const recreated = board && looks.length ? recreateBoard(looks, s.items, { occasion: a.occasion, model: currentEmbedder().model }) : []
    const result = recommend({
      items: s.items, day, occasion: a.occasion, prefs: s.prefs,
      daysSinceWorn: Object.fromEntries(Object.entries(lastWorn).map(([k, v]) => [k, dayNum - v])),
      affinity: learned.affinity, pairAffinity: learned.pairAffinity, dislikedCombos: learned.dislikedCombos, weights: learned.weights, warmthOffsetC: learned.warmthOffsetC,
      rainReady: a.rainReady, seed: a.seed, exclude: a.exclude, mustInclude: a.mustInclude, count: a.count ?? 4, latitude: f?.lat,
      styleBoard: board && looks.length ? {
        name: board.name, weight: 0.8,
        match: (items) => {
          const m = outfitVsBoard(items, looks)
          return { score: m.score, reason: m.score >= 0.45 ? `Recreates a look from “${board.name}”` : undefined }
        },
      } : undefined,
      extraCandidates: recreated.map((r) => ({ items: r.items, boost: 0.25 * r.score, lookId: r.lookId })),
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

/** Fills a clothing item from a fresh analysis, leaving alone every field you set by hand. */
export function applyDetection(item: ClothingItem, d: GarmentDetection): ClothingItem {
  // Items saved before edits were tracked: keep their type and dressiness/warmth (the user may have set them).
  const edited = new Set(item.edited ?? ['category', 'formality', 'warmth', 'occasions'])
  const next: ClothingItem = {
    ...item,
    detected: { category: d.category, confident: d.categoryConfident },
    embedding: d.embedding, embeddingModel: d.embeddingModel, analysisVersion: ANALYSIS_VERSION,
  }
  if (!edited.has('colors') && d.colors.length) next.colors = d.colors
  if (!edited.has('pattern')) next.pattern = d.pattern
  if (!edited.has('material') && d.material) next.material = d.material
  const categoryChanges = !edited.has('category') && (d.categoryConfident || !item.analysisVersion) && d.category !== item.category
  if (categoryChanges) next.category = d.category
  if (!edited.has('subtype')) next.subtype = d.subtype && (next.category === d.category) ? d.subtype : undefined
  if (!edited.has('formality')) next.formality = d.formality
  if (!edited.has('warmth')) next.warmth = Math.max(1, d.warmth)
  if (!edited.has('occasions') && d.occasions) next.occasions = d.occasions
  if (!item.edited?.length && d.waterproof) next.waterproof = true
  return next
}

function lookFields(d: LookDetection): Pick<Inspiration, 'colors' | 'embedding' | 'embeddingModel' | 'look'> {
  const region = (r: LookDetection['upper'], m?: { embedding: number[]; subtype?: string }) => ({ colors: r.colors, box: r.box, embedding: m?.embedding, subtype: m?.subtype })
  const look: StoredLook = {
    version: d.version, model: d.model, onePiece: d.onePiece, styles: d.styles,
    upper: region(d.upper, d.regions?.upper), lower: region(d.lower, d.regions?.lower), feet: region(d.feet, d.regions?.feet),
  }
  // The board palette comes from the clothes in the photo, not its background.
  const colors = [...d.upper.colors.map((c) => ({ ...c, share: c.share * 0.45 })), ...d.lower.colors.map((c) => ({ ...c, share: c.share * 0.4 })), ...d.feet.colors.map((c) => ({ ...c, share: c.share * 0.15 }))]
  return { colors, embedding: d.embedding, embeddingModel: d.model, look }
}
