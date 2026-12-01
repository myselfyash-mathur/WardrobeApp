/**
 * The only way the app talks to the network. The browser's Content-Security-Policy enforces the
 * same allow-list independently, so even injected code could not reach another host.
 */

export type Purpose = 'Weather forecast' | 'City search' | 'Style ideas feed' | 'On-device AI model'

const ALLOWED_HOSTS = new Set(['api.open-meteo.com', 'geocoding-api.open-meteo.com'])

export interface NetEvent { host: string; purpose: Purpose; at: number; status: number }
type Listener = (e: NetEvent) => void
const listeners = new Set<Listener>()
export const onNetEvent = (l: Listener) => { listeners.add(l); return () => listeners.delete(l) }

export class BlockedRequestError extends Error {}

export async function safeFetch(url: string, purpose: Purpose, init: { timeoutMs?: number; maxBytes?: number } = {}): Promise<string> {
  const u = new URL(url, location.origin)
  const sameOrigin = u.origin === location.origin
  if (!sameOrigin && (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname))) {
    listeners.forEach((l) => l({ host: u.hostname, purpose, at: Math.floor(Date.now() / 1000), status: -1 }))
    throw new BlockedRequestError(`Blocked request to ${u.hostname}`)
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 15_000)
  try {
    const res = await fetch(u.toString(), {
      signal: ctrl.signal,
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      mode: sameOrigin ? 'same-origin' : 'cors',
    })
    listeners.forEach((l) => l({ host: sameOrigin ? 'this site' : u.hostname, purpose, at: Math.floor(Date.now() / 1000), status: res.status }))
    if (!res.ok) throw new Error(`${purpose} returned ${res.status}`)
    const text = await res.text()
    if (text.length > (init.maxBytes ?? 4_000_000)) throw new Error(`${purpose} response too large`)
    return text
  } finally {
    clearTimeout(timer)
  }
}

/** Rounded to 2 decimals (~1 km) before anything leaves the device. */
export const coarse = (v: number) => Math.round(v * 100) / 100
