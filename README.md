# Wardrobe

A private outfit planner that runs in the browser and installs like an app on Android, iPhone and laptop.
Photograph your clothes, pin looks you like on style boards, and it dresses you in that style from what you already own, adjusted for today's weather.

Nothing you add leaves your device. There is no account, no server-side database, no analytics and no third-party script.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173 (dev only: "Load demo wardrobe" fills it with sample data)
npm test           # 52 unit tests: outfit rules, recommender, crypto vault, backup, image checks, feed sanitiser, style engine
npm run build      # type-check + production build into dist/
npm run preview    # serves dist/ with the real security headers on http://localhost:4173
```

Node 20.19+ or 22.12+.

## Deploy

The build is static files, plus one optional function for style-idea feeds.

**Cloudflare Pages (recommended).** Connect the repo, build command `npm run build`, output `dist`. `dist/_headers` applies the security headers and `functions/api/feed.ts` becomes the feed relay automatically.

**Netlify** reads `dist/_headers` too. **Vercel** reads `dist/vercel.json`. On those two the style-ideas feed relay isn't deployed, so that one optional feature shows "couldn't reach"; everything else works.

HTTPS is required (service worker, WebCrypto, install prompt). All three hosts give it for free.

### Install on your phone

* **Android (Chrome):** open the site, menu, then **Install app**.
* **iPhone (Safari):** open the site, Share, then **Add to Home Screen**. Use the installed icon from then on: Safari may clear data of websites you haven't opened for a while, but home-screen apps are exempt.

## "Can someone else see my data if they open my website?"

No. The website is only the app's code. Your clothes, photos, boards and journal are stored in **your browser's** storage on **your device**, encrypted with your passphrase. Someone opening the same URL on their own device gets an empty app and creates their own empty, separate vault. Your hosting provider never receives your data either, because the app never uploads it.

If you'd also like strangers not to be able to load the app at all, put it behind **Cloudflare Access** (free for up to 50 users): Zero Trust, then Access, then Applications, add your Pages domain, and allow only your email. Visitors then have to prove they own your email address before the site loads. This hides the app; it isn't needed to protect your data.

## Security model

| Threat | What stops it |
|---|---|
| Someone picks up your unlocked phone or laptop | The app locks after a few idle minutes (you choose) and a minute after you switch away. Unlocking needs the passphrase. |
| Someone copies your browser's storage | Every record and photo is AES-256-GCM encrypted. The key is wrapped by a key derived from your passphrase (PBKDF2-SHA256, 600,000 iterations) and is never stored unwrapped. Five wrong guesses trigger growing lockouts. |
| A malicious image (fake JPEG, SVG with a script, polyglot file, decompression bomb) | Files are identified by their bytes, not their name. Only JPEG/PNG/WebP/HEIC/AVIF are accepted, capped at 25 MB and 40 MP, then decoded and **re-drawn** into a fresh JPEG. Anything hidden in the original, including GPS location, is discarded. |
| Injected script (XSS) from feeds, file names, backups | React escapes all text. There's no `innerHTML` anywhere, and **Trusted Types** makes the browser refuse any attempt to inject HTML. Feed text is stripped to plain text, links are checked to be `https`, and opening one asks first. |
| A compromised dependency or injected script calling home | The **Content Security Policy** only allows scripts from the site itself (no inline scripts, no `eval`) and only allows connections to the site and Open-Meteo. Anything else is blocked by the browser. Settings shows a log of every connection made. |
| Clickjacking, cross-site leaks | `frame-ancestors 'none'`, `X-Frame-Options: DENY`, cross-origin isolation (COOP/COEP/CORP), `Referrer-Policy: no-referrer`. |
| A tampered backup file | Backups are encrypted and authenticated. On import every record is validated field by field and every photo is re-checked. |
| Service worker abuse | It only caches this site's own files, never other sites, and never `/api`. |

On "rootkits": a website can't install anything on your phone or laptop; browsers sandbox it. The real risk from a website is malicious JavaScript, which the measures above are designed to block.

What this can't protect against: malware already on your device, a weak passphrase, or someone watching you type it. And if you forget the passphrase, the data can't be recovered: that's the price of nobody else being able to read it. Keep a backup (Settings, then Back up).

## Moving between phone and laptop

Settings, then **Back up**, downloads one encrypted `.wardrobe` file. Open the app on the other device and use **Restore a backup**. There's no automatic sync because that would need a server holding your data.

## How outfits are put together

1. **Every piece has a role.** When you add a photo, its outline is checked (two legs means trousers, wide and low means shoes, and so on) and the type is filled in. If the photo is unclear you're asked to pick, and *Save* waits until you do. Older pieces are checked in the background, and Today warns you if, say, jeans are saved as a top.
2. **Hard rules.** Every suggestion has exactly one top and one bottom (or one dress), shoes if you own any, a jacket or coat when it's cold or rainy and you own one, and never the same piece twice. A test generates 300 random wardrobes and checks that no incomplete outfit ever comes out.
3. **Scoring.** Each complete outfit gets points for: weather (warmth and rain gear), occasion (with consistent dressiness, so no gym trainers under a blazer), colour harmony (including tops and bottoms that are too matchy), your styles or the active style board, pieces you like, pairs of pieces you like *together*, and favourites. Pieces worn recently lose points.
4. **Variety.** The four outfits shown are picked to differ: repeating a top costs more than repeating shoes.
5. **Learning.** Like, Dislike, Wear this, Too hot and Too cold tune the weights, item and pair preferences, and your temperature comfort, on your device.

## Paper

Settings, then **Paper**: Notebook (dotted), Kraft (brown paper and index cards), Blueprint (chalk on pattern paper), Night (charcoal sketchbook), or match your device.

## The style engine

* **Built in (default, 0 MB extra):** a colour and texture descriptor per photo. Boards learn their palette and 1 to 3 "themes" (clusters), and outfits from your wardrobe are scored by how close they are to the board.
* **Optional vision model (about 12 to 25 MB, downloaded once):** run `python tools/prepare_model.py` on your computer. It exports a MobileCLIP image encoder (int8) into `public/models/`. Rebuild and deploy. Boards then understand silhouettes and vibes, show "feels like: old money, linen summer", and existing photos are re-read in the background. Inference runs on your device in WebAssembly; nothing is uploaded.

Nothing is "trained" on a server. The model stays fixed; your boards are turned into style profiles on your device, and your likes and dislikes tune a small preference model, also on your device.

## Project layout

```
src/core/       recommender, learner, weather logic, image maths, feed sanitiser (pure, tested)
src/style/      embedding engine and optional ONNX model loader
src/security/   crypto, encrypted vault, image intake, network gate, backup, validators
src/data/       app store, weather API, trends
src/ui/         screens and components (paper-notebook design)
src/sw-template.js   service worker (precache list generated at build)
security-headers.mjs one place for CSP and headers, used by preview and the deploy configs
functions/api/feed.ts  Cloudflare Pages function: fixed list of fashion RSS feeds, served as plain text
tools/prepare_model.py  optional model export
```

Weather data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0).
