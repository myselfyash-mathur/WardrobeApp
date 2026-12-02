import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/app.css'
import { App } from './ui/App'
import { store } from './data/store'
import { applyTheme } from './ui/theme'

applyTheme()

/**
 * Trusted Types: the CSP only allows our named policy, and this policy only ever produces the
 * service-worker URL. Any attempt (by injected code) to turn a string into script, HTML or a
 * worker URL is blocked by the browser.
 */
type TT = { createPolicy(name: string, rules: { createScriptURL(u: string): string }): { createScriptURL(u: string): unknown } }
const tt = (globalThis as unknown as { trustedTypes?: TT }).trustedTypes
const policy = tt?.createPolicy('wardrobe', {
  createScriptURL(u) {
    if (u === '/sw.js') return u
    throw new TypeError('Blocked script URL')
  },
})
// The on-device model's runtime starts its worker threads from plain URLs. This fallback policy lets
// exactly those through (same-origin files under /ort/) and still rejects HTML and script strings.
tt?.createPolicy('default', {
  createScriptURL(u: string) {
    const url = new URL(u, location.href)
    if (url.origin === location.origin && /^\/ort\/[a-z0-9._-]+\.mjs$/i.test(url.pathname)) return u
    throw new TypeError('Blocked script URL')
  },
} as never)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    const url = (policy ? policy.createScriptURL('/sw.js') : '/sw.js') as string
    void navigator.serviceWorker.register(url, { scope: '/', updateViaCache: 'none' })
  })
}

// Refuse to run inside a frame even if headers were stripped by a misconfigured host.
if (window.top !== window.self) {
  document.body.textContent = 'Wardrobe cannot be embedded in another page.'
} else {
  void store.boot()
  createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
}
