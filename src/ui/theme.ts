/**
 * Look of the app. Stored unencrypted in localStorage because it must apply on the lock screen,
 * before the vault is open; it's a cosmetic choice and reveals nothing about the wardrobe.
 */
export const THEMES = {
  auto: { label: 'Match device', note: 'Notebook by day, Night after dark', paper: '#f2f3ee', sheet: '#fffefb', pin: '#b83a3f', dots: '#cfdae4' },
  notebook: { label: 'Notebook', note: 'Dotted pattern paper', paper: '#f2f3ee', sheet: '#fffefb', pin: '#b83a3f', dots: '#cfdae4' },
  kraft: { label: 'Kraft', note: 'Brown paper, index cards', paper: '#d6bd95', sheet: '#fbf6ea', pin: '#2f6150', dots: 'rgba(120,86,48,.25)' },
  blueprint: { label: 'Blueprint', note: 'Chalk on pattern paper', paper: '#1f3f66', sheet: '#26507f', pin: '#ffd166', dots: 'rgba(220,235,255,.25)' },
  night: { label: 'Night', note: 'Charcoal sketchbook', paper: '#1d1b19', sheet: '#2a2724', pin: '#e6897d', dots: '#3b3631' },
} as const
export type Theme = keyof typeof THEMES
const KEY = 'wardrobe-theme'

export function currentTheme(): Theme {
  try { const t = localStorage.getItem(KEY); if (t && t in THEMES) return t as Theme } catch { /* storage blocked */ }
  return 'auto'
}

export function applyTheme(t: Theme = currentTheme()) {
  document.documentElement.dataset.theme = t
  const dark = t === 'night' || t === 'blueprint' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)
  const meta = document.querySelector('meta[name="theme-color"]')
  const color = t === 'auto' ? (dark ? THEMES.night.paper : THEMES.notebook.paper) : THEMES[t].paper
  meta?.setAttribute('content', color)
  return dark
}

export function setTheme(t: Theme) {
  try { localStorage.setItem(KEY, t) } catch { /* not persisted, still applied */ }
  applyTheme(t)
}
