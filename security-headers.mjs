// Single source of truth for HTTP security headers.
// Used by `vite preview` (vite.config.ts) and written to dist/_headers (Cloudflare Pages / Netlify)
// and vercel.json at build time, so what you test locally is exactly what you deploy.

export const CONNECT_HOSTS = [
  'https://api.open-meteo.com',
  'https://geocoding-api.open-meteo.com',
]

export const CSP = [
  "default-src 'none'",
  // Only our own bundled code. 'wasm-unsafe-eval' lets the optional on-device AI model (WebAssembly) run;
  // it does NOT allow JavaScript eval.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self'",
  // blob: = decrypted photos shown from memory; data: = tiny inline SVG textures in CSS.
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self' ${CONNECT_HOSTS.join(' ')}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "media-src 'self' blob:",
  "frame-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
  'upgrade-insecure-requests',
  // DOM-XSS hardening: string-to-code sinks (innerHTML, script src, worker URLs…) are blocked unless they
  // go through our policies: 'wardrobe' allows only the service worker URL, 'default' only the model
  // runtime's own worker scripts under /ort/. HTML and script strings are always rejected.
  "require-trusted-types-for 'script'",
  'trusted-types wardrobe default',
].join('; ')

export const SECURITY_HEADERS = {
  'Content-Security-Policy': CSP,
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Origin-Agent-Cluster': '?1',
  'X-DNS-Prefetch-Control': 'off',
  'Permissions-Policy': [
    'camera=(self)', 'geolocation=()', 'microphone=()', 'payment=()', 'usb=()', 'serial=()',
    'hid=()', 'midi=()', 'magnetometer=()', 'gyroscope=()', 'accelerometer=()',
    'display-capture=()', 'browsing-topics=()',
  ].join(', '),
}
