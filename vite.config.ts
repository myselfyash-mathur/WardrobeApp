import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readdirSync, statSync, writeFileSync, readFileSync, existsSync, mkdirSync, copyFileSync, unlinkSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'
import { SECURITY_HEADERS } from './security-headers.mjs'

/**
 * Generates dist/sw.js with an explicit precache list (no third-party PWA plugin),
 * plus host header files so production serves the same CSP we test with.
 */
function offlineAndHeaders(): Plugin {
  return {
    name: 'wardrobe-offline-and-headers',
    apply: 'build',
    closeBundle() {
      const dist = join(process.cwd(), 'dist')
      // Ship the ONNX Runtime WebAssembly only when an on-device model was added (public/models).
      if (existsSync(join(dist, 'models', 'manifest.json'))) {
        const ortDir = join(process.cwd(), 'node_modules', 'onnxruntime-web', 'dist')
        mkdirSync(join(dist, 'ort'), { recursive: true })
        for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) copyFileSync(join(ortDir, f), join(dist, 'ort', f))
      }
      // Vite also emits a 15 MB copy of the ORT wasm into assets/; the runtime loads it from /ort/ (wasmPaths), so drop it.
      for (const f of readdirSync(join(dist, 'assets'))) if (/^ort-wasm.*\.wasm$/.test(f)) unlinkSync(join(dist, 'assets', f))
      const files: string[] = []
      const walk = (dir: string) => {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f)
          if (statSync(p).isDirectory()) walk(p)
          else files.push('/' + relative(dist, p).split('\\').join('/'))
        }
      }
      walk(dist)
      // The optional AI model is large; it is cached on first use instead of at install.
      const precache = files.filter((f) => !/^\/(sw\.js|_headers|vercel\.json|models\/|ort\/)/.test(f) && !f.endsWith('.map') && !/^\/assets\/ort[.-]/.test(f))
      const version = createHash('sha256').update(precache.join('|')).digest('hex').slice(0, 12)
      const template = readFileSync(join(process.cwd(), 'src/sw-template.js'), 'utf8')
      writeFileSync(
        join(dist, 'sw.js'),
        template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(precache)),
      )
      const headerLines = Object.entries(SECURITY_HEADERS).map(([k, v]) => `  ${k}: ${v}`).join('\n')
      writeFileSync(
        join(dist, '_headers'),
        `/*\n${headerLines}\n\n/sw.js\n  Cache-Control: no-cache\n\n/index.html\n  Cache-Control: no-cache\n\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n`,
      )
      writeFileSync(
        join(dist, 'vercel.json'),
        JSON.stringify({ headers: [{ source: '/(.*)', headers: Object.entries(SECURITY_HEADERS).map(([key, value]) => ({ key, value })) }] }, null, 2),
      )
      if (!existsSync(join(dist, 'index.html'))) throw new Error('index.html missing from build')
    },
  }
}

export default defineConfig({
  plugins: [react(), offlineAndHeaders()],
  build: {
    target: 'es2022',
    sourcemap: false,
    // Keep everything same-origin and hashed.
    assetsInlineLimit: 0,
  },
  preview: { headers: SECURITY_HEADERS },
  server: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin' } },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
})
