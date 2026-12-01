/* Wardrobe service worker. Generated at build time from src/sw-template.js.
 * Rules:
 *  - Only same-origin GET requests are ever cached.
 *  - Your data is never here: it lives encrypted in IndexedDB.
 *  - Weather/geocoding (cross-origin) and /api/* always go to the network untouched.
 */
const VERSION = '__VERSION__'
const CACHE = `wardrobe-shell-${VERSION}`
const MODEL_CACHE = 'wardrobe-models-v1'
const PRECACHE = __PRECACHE__

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== MODEL_CACHE).map((k) => caches.delete(k))),
    ).then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting()
  if (event.data === 'clear-caches') {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))))
  }
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return // never touch third-party traffic
  if (url.pathname.startsWith('/api/')) return

  // App pages: network first so security updates arrive immediately; offline falls back to cache.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put('/index.html', res.clone()))
        return res
      }).catch(() => caches.match('/index.html')),
    )
    return
  }

  // Optional AI model files: cache after first download.
  if (url.pathname.startsWith('/models/') || url.pathname.startsWith('/ort/')) {
    event.respondWith(
      caches.open(MODEL_CACHE).then(async (c) => {
        const hit = await c.match(req)
        if (hit) return hit
        const res = await fetch(req)
        if (res.ok) c.put(req, res.clone())
        return res
      }),
    )
    return
  }

  // Hashed static assets: cache first.
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)))
})
