import { describe, expect, it } from 'vitest'
import { duplicateGroups, findDuplicate, mergeItems } from './duplicates'
import { cleanUrl, hostOf, parseFeed, parseFeedDate, plainText, rankArticles, trendKeywords } from './feeds'
import { DAY, item } from './fixtures.test-helpers'
import { colorFamily, dHash, dominantColors, fitWithin, garmentColors, guessPattern, hamming, makeRaster, resize, rgb } from './imageMath'
import { epochDayFromYmd } from './dates'
import { buildBoardProfile, clusterEmbeddings, cosine, FEATURE_MODEL, featureEmbedding, paletteGaps, styleMatch } from '../style/engine'
import type { Inspiration } from './types'

const solid = (w: number, h: number, c: [number, number, number]) => makeRaster(w, h, () => c)
const stripes = (w: number, h: number, a: [number, number, number], b: [number, number, number], p = 8) => makeRaster(w, h, (x) => (Math.floor(x / (p / 2)) % 2 ? b : a))
const gradient = (w: number, h: number) => makeRaster(w, h, (x, y) => [Math.floor((x * 255) / w), Math.floor((y * 255) / h), Math.floor(((x + y) * 127) / (w + h))])
const garment = (c: [number, number, number]) => makeRaster(200, 200, (x, y) => (x >= 40 && x < 160 && y >= 30 && y < 170 ? c : [250, 250, 250]))

describe('image maths', () => {
  it('resizes keeping aspect', () => {
    const r = fitWithin(solid(3000, 1500, [10, 20, 30]), 1600)
    expect([r.width, r.height]).toEqual([1600, 800])
    expect([r.data[0], r.data[1], r.data[2]]).toEqual([10, 20, 30])
  })
  it('dHash is stable under scaling and distinct otherwise', () => {
    const a = gradient(400, 300)
    expect(hamming(dHash(a), dHash(resize(a, 200, 150)))).toBeLessThanOrEqual(4)
    expect(hamming(dHash(a), dHash(stripes(400, 300, [255, 255, 255], [0, 0, 0], 40)))).toBeGreaterThan(8)
  })
  it('names colour families', () => {
    expect(colorFamily(rgb(10, 10, 12))).toBe('BLACK'); expect(colorFamily(rgb(245, 245, 240))).toBe('WHITE')
    expect(colorFamily(rgb(200, 20, 30))).toBe('RED'); expect(colorFamily(rgb(20, 30, 90))).toBe('NAVY')
    expect(colorFamily(rgb(215, 195, 160))).toBe('BEIGE'); expect(colorFamily(rgb(110, 70, 40))).toBe('BROWN')
  })
  it('finds the garment colour and guesses pattern', () => {
    expect(dominantColors(garment([190, 25, 35]))[0]!.family).toBe('RED')
    // Background removed: only the garment's colour remains.
    expect(garmentColors(garment([190, 25, 35])).map((c) => c.family)).toEqual(['RED'])
    expect(guessPattern(solid(256, 256, [50, 80, 160]))).toBe('SOLID')
    expect(guessPattern(stripes(256, 256, [250, 250, 250], [20, 20, 80], 16))).toBe('STRIPED')
    // A plain garment on a backdrop: its outline must not read as a print.
    expect(guessPattern(garment([40, 60, 120]))).toBe('SOLID')
  })
  it('detects duplicates and merges metadata', () => {
    const ex = [{ ...item('a', 'TOP'), sha256: 's1', dhash: '0000000000000000' }, { ...item('b', 'TOP'), sha256: 's2', dhash: 'ffffffffffffffff' }]
    expect(findDuplicate('s1', '1234567812345678', ex)?.kind).toBe('exact')
    const near = findDuplicate('zz', '0000000000000007', ex)
    expect(near?.kind).toBe('similar'); expect(near?.item.id).toBe('a')
    expect(findDuplicate('zz', '0f0f0f0f0f0f0f0f', ex)).toBeUndefined()
    expect(duplicateGroups([...ex, { ...item('c', 'TOP'), sha256: 's9', dhash: '0000000000000001' }])).toHaveLength(1)
    const m = mergeItems({ ...item('k', 'TOP'), occasions: ['WORK'] }, { ...item('d', 'TOP', { favorite: true }), occasions: ['DATE'], brand: 'Acme' })
    expect(m.id).toBe('k'); expect(m.brand).toBe('Acme'); expect(m.favorite).toBe(true); expect(m.occasions).toEqual(['WORK', 'DATE'])
  })
})

describe('untrusted feed content', () => {
  const rss = `<?xml version="1.0"?><rss><channel><title>Style Weekly</title>
    <item><title><![CDATA[Winter 2026 layering trends <b>you</b> need]]></title>
      <link>https://example.com/a?utm_source=rss&amp;id=7&amp;fbclid=x</link>
      <pubDate>Tue, 01 Dec 2026 09:30:00 +0000</pubDate>
      <description>&lt;p&gt;Coats &amp;amp; knits.&lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;</description></item>
    <item><title>Bad</title><link>javascript:alert(1)</link></item>
    <item><title>Plain http</title><link>http://example.com/b</link></item></channel></rss>`

  it('parses RSS and drops unsafe links and markup', () => {
    const [a, ...rest] = parseFeed(rss, 'x')
    expect(rest).toHaveLength(0)
    expect(a!.title).toBe('Winter 2026 layering trends you need')
    expect(a!.url).toBe('https://example.com/a?id=7')
    expect(a!.summary).toBe('Coats & knits.')
    expect(a!.publishedAt).toBe(epochDayFromYmd(2026, 12, 1) * 86400 + 9 * 3600 + 1800)
  })
  it('parses Atom', () => {
    const a = parseFeed('<feed><title>Atom Mag</title><entry><title>Rainy day outfits</title><link rel="alternate" href="https://mag.example/rain"/><updated>2026-11-28T10:00:00+05:30</updated></entry></feed>', 'x')[0]!
    expect(a.url).toBe('https://mag.example/rain'); expect(a.source).toBe('Atom Mag')
  })
  it('sanitiser never leaves markup or bidi tricks', () => {
    expect(plainText('<style>x{}</style><a href="javascript:x" onclick="y">Hi</a> &#x1F457;', 100)).toBe('Hi 👗')
    expect(plainText('&lt;img src=x onerror=alert(1)&gt;', 100)).not.toContain('<')
    expect(plainText('safe‮evil', 50)).toBe('safeevil')
  })
  it('url cleaning and dates', () => {
    expect(cleanUrl('http://a.com')).toBeUndefined()
    expect(cleanUrl('https://user:pw@a.com/x')).toBeUndefined()
    expect(cleanUrl('https://localhost/x')).toBeUndefined()
    expect(cleanUrl('https://a.com/x?utm_campaign=1#frag')).toBe('https://a.com/x')
    expect(hostOf('https://www.a.com/x')).toBe('a.com')
    expect(parseFeedDate('2026-12-01T05:30:00+05:30')).toBe(parseFeedDate('Tue, 01 Dec 2026 00:00:00 GMT'))
  })
  it('ranks locally by relevance', () => {
    const now = DAY * 86400
    const ranked = rankArticles([
      { url: 'https://x.com/1', title: 'Celebrity gossip', source: 'X', publishedAt: now, summary: '' },
      { url: 'https://x.com/2', title: 'Rainy winter outfits', source: 'X', publishedAt: now - 86400, summary: '' },
    ], trendKeywords(DAY, 26.9, true), now)
    expect(ranked.map((a) => a.url)).toEqual(['https://x.com/2'])
  })
})

describe('style engine', () => {
  const insp = (id: string, c: [number, number, number]): Inspiration => {
    const r = garment(c)
    return { id, boardId: 'b', imageId: '', thumbId: '', colors: garmentColors(r), embedding: featureEmbedding(r), embeddingModel: FEATURE_MODEL, createdAt: 0 }
  }
  const owned = (id: string, c: [number, number, number], cat: 'TOP' | 'BOTTOM' | 'SHOES' = 'TOP') => {
    const r = garment(c)
    return { ...item(id, cat), colors: garmentColors(r), embedding: featureEmbedding(r), embeddingModel: FEATURE_MODEL }
  }

  it('embeddings are normalised and similar images are closer', () => {
    const beige1 = featureEmbedding(garment([215, 195, 160])), beige2 = featureEmbedding(garment([205, 185, 150])), red = featureEmbedding(garment([190, 25, 35]))
    expect(Math.hypot(...beige1)).toBeCloseTo(1, 6)
    expect(cosine(beige1, beige2)).toBeGreaterThan(cosine(beige1, red))
  })
  it('clusters separate two looks', () => {
    const a = featureEmbedding(garment([215, 195, 160])), b = featureEmbedding(garment([30, 40, 120]))
    const c = clusterEmbeddings([a, a, b, b], 2)
    expect(c).toHaveLength(2)
    expect(Math.max(cosine(c[0]!, a), cosine(c[1]!, a))).toBeGreaterThan(0.99)
  })
  it('board profile prefers on-style outfits and reports palette gaps', () => {
    const board = buildBoardProfile([insp('1', [215, 195, 160]), insp('2', [210, 190, 155]), insp('3', [110, 70, 40])], FEATURE_MODEL)!
    expect(Object.keys(board.palette)).toContain('BEIGE')
    const earthy = [owned('t', [212, 192, 158]), owned('b', [105, 72, 42], 'BOTTOM')]
    const loud = [owned('t2', [40, 160, 60]), owned('b2', [120, 40, 160], 'BOTTOM')]
    expect(styleMatch(board, 'Earthy', earthy).score).toBeGreaterThan(styleMatch(board, 'Earthy', loud).score)
    expect(styleMatch(board, 'Earthy', earthy).reason).toContain('Earthy')
    expect(paletteGaps(board, loud).map((g) => g.family)).toContain('BEIGE')
    expect(paletteGaps(board, earthy)).toHaveLength(0)
  })
})
