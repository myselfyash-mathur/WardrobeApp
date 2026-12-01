/**
 * DEVELOPMENT ONLY. Draws simple flat-lay garments so the UI can be previewed without real
 * photos. Imported dynamically behind `import.meta.env.DEV`, so it is not in production bundles.
 * Demo photos still go through the real intake pipeline (re-encode, encrypt, analyse).
 */
import type { ClothingItem } from '../core/types'

type Shape = 'tee' | 'shirt' | 'trousers' | 'jeans' | 'skirt' | 'dress' | 'jacket' | 'coat' | 'sneaker' | 'boot' | 'loafer' | 'bag' | 'kurta'

function paint(shape: Shape, fill: string, accent: string, bg = '#f4f2ec', stripes?: string): Promise<Blob> {
  const c = new OffscreenCanvas(600, 720)
  const g = c.getContext('2d')!
  g.fillStyle = bg; g.fillRect(0, 0, 600, 720)
  // soft floor shadow
  g.fillStyle = 'rgba(0,0,0,0.06)'; g.beginPath(); g.ellipse(300, 640, 220, 26, 0, 0, Math.PI * 2); g.fill()
  g.fillStyle = fill; g.strokeStyle = accent; g.lineWidth = 6; g.lineJoin = 'round'
  const p = new Path2D()
  switch (shape) {
    case 'tee': case 'shirt': case 'kurta':
      p.moveTo(200, 140); p.lineTo(250, 120); p.quadraticCurveTo(300, 160, 350, 120); p.lineTo(400, 140); p.lineTo(500, 230); p.lineTo(450, 290); p.lineTo(410, 250)
      p.lineTo(410, shape === 'kurta' ? 640 : 560); p.lineTo(190, shape === 'kurta' ? 640 : 560); p.lineTo(190, 250); p.lineTo(150, 290); p.lineTo(100, 230); p.closePath(); break
    case 'trousers': case 'jeans':
      p.moveTo(200, 110); p.lineTo(400, 110); p.lineTo(430, 640); p.lineTo(330, 640); p.lineTo(300, 260); p.lineTo(270, 640); p.lineTo(170, 640); p.closePath(); break
    case 'skirt':
      p.moveTo(220, 160); p.lineTo(380, 160); p.lineTo(470, 560); p.lineTo(130, 560); p.closePath(); break
    case 'dress':
      p.moveTo(240, 110); p.lineTo(360, 110); p.lineTo(380, 280); p.lineTo(480, 640); p.lineTo(120, 640); p.lineTo(220, 280); p.closePath(); break
    case 'jacket': case 'coat':
      p.moveTo(190, 120); p.lineTo(260, 100); p.lineTo(300, 200); p.lineTo(340, 100); p.lineTo(410, 120); p.lineTo(500, 220); p.lineTo(470, shape === 'coat' ? 600 : 470)
      p.lineTo(420, shape === 'coat' ? 600 : 470); p.lineTo(410, shape === 'coat' ? 650 : 560); p.lineTo(190, shape === 'coat' ? 650 : 560); p.lineTo(180, shape === 'coat' ? 600 : 470); p.lineTo(130, shape === 'coat' ? 600 : 470); p.lineTo(100, 220); p.closePath(); break
    case 'sneaker': case 'loafer':
      p.moveTo(110, 470); p.quadraticCurveTo(140, 360, 260, 380); p.quadraticCurveTo(360, 400, 470, 440); p.quadraticCurveTo(510, 470, 500, 520); p.lineTo(110, 520); p.closePath(); break
    case 'boot':
      p.moveTo(210, 180); p.lineTo(330, 180); p.lineTo(330, 400); p.quadraticCurveTo(470, 420, 490, 500); p.lineTo(490, 540); p.lineTo(200, 540); p.closePath(); break
    case 'bag':
      p.moveTo(160, 300); p.lineTo(440, 300); p.lineTo(470, 600); p.lineTo(130, 600); p.closePath()
      g.lineWidth = 14; g.beginPath(); g.arc(300, 300, 110, Math.PI, 0); g.stroke(); g.lineWidth = 6; break
  }
  g.fill(p)
  if (stripes) {
    g.save(); g.clip(p); g.fillStyle = stripes
    for (let x = 0; x < 600; x += 44) g.fillRect(x, 0, 18, 720)
    g.restore()
  }
  if (shape === 'sneaker') { g.fillStyle = '#ffffff'; g.fillRect(110, 505, 390, 22) }
  g.stroke(p)
  if (shape === 'shirt' || shape === 'jacket' || shape === 'coat' || shape === 'kurta') {
    g.beginPath(); g.moveTo(300, 200); g.lineTo(300, shape === 'coat' ? 640 : 550); g.stroke()
    g.fillStyle = accent; for (let y = 250; y < 520; y += 70) { g.beginPath(); g.arc(318, y, 7, 0, Math.PI * 2); g.fill() }
  }
  if (shape === 'jeans') { g.beginPath(); g.moveTo(205, 170); g.lineTo(395, 170); g.stroke() }
  // fabric grain
  g.globalAlpha = 0.05; g.fillStyle = '#000'
  for (let i = 0; i < 2500; i++) g.fillRect((i * 97) % 600, (i * 53) % 720, 2, 2)
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
}

type Meta = Partial<ClothingItem>
export async function demoItems(): Promise<{ blob: Blob; meta: Meta }[]> {
  const list: [Shape, string, string, Meta, string?][] = [
    ['shirt', '#f3efe6', '#b9ae98', { category: 'TOP', name: 'Ivory linen shirt', formality: 3, warmth: 1, occasions: ['WORK', 'DATE'], favorite: true }],
    ['tee', '#1f2a48', '#121a30', { category: 'TOP', name: 'Navy crew tee', formality: 1, warmth: 1 }],
    ['shirt', '#e9eef6', '#7d93b8', { category: 'TOP', name: 'Blue striped oxford', formality: 3, warmth: 2, pattern: 'STRIPED' }, '#9db3d6'],
    ['kurta', '#c9a46a', '#8c6c3a', { category: 'TOP', name: 'Mustard cotton kurta', formality: 3, warmth: 2, occasions: ['PARTY'] }],
    ['tee', '#8d8f93', '#5e6064', { category: 'TOP', name: 'Grey merino knit', formality: 2, warmth: 3 }],
    ['trousers', '#d6c3a2', '#a8936f', { category: 'BOTTOM', name: 'Stone chinos', formality: 3, warmth: 2 }],
    ['jeans', '#3a5a86', '#24406a', { category: 'BOTTOM', name: 'Mid-wash jeans', formality: 1, warmth: 2 }],
    ['trousers', '#2a2a2c', '#141416', { category: 'BOTTOM', name: 'Black tailored trousers', formality: 4, warmth: 2 }],
    ['skirt', '#6e4b33', '#4c3322', { category: 'BOTTOM', name: 'Brown suede skirt', formality: 2, warmth: 2 }],
    ['coat', '#c8b08a', '#8e7754', { category: 'OUTERWEAR', name: 'Camel trench', formality: 3, warmth: 3, waterproof: true, favorite: true }],
    ['jacket', '#3b4a3a', '#263125', { category: 'OUTERWEAR', name: 'Olive field jacket', formality: 2, warmth: 3 }],
    ['sneaker', '#f6f5f1', '#c9c6bd', { category: 'SHOES', name: 'White leather sneakers', formality: 1, warmth: 1 }],
    ['loafer', '#5a3b28', '#3a2618', { category: 'SHOES', name: 'Brown loafers', formality: 4, warmth: 1 }],
    ['boot', '#2b2522', '#151110', { category: 'SHOES', name: 'Black Chelsea boots', formality: 3, warmth: 2, waterproof: true }],
    ['bag', '#a86d48', '#7a4a2d', { category: 'BAG', name: 'Tan tote', formality: 2, warmth: 1 }],
    ['dress', '#7a8f6e', '#56684c', { category: 'DRESS', name: 'Sage midi dress', formality: 3, warmth: 1, occasions: ['DATE', 'PARTY'] }],
  ]
  const out: { blob: Blob; meta: Meta }[] = []
  for (const [shape, fill, accent, meta, stripes] of list) out.push({ blob: await paint(shape, fill, accent, '#f1efe9', stripes), meta })
  return out
}

export async function demoBoards(): Promise<{ name: string; note: string; blobs: Blob[] }[]> {
  const earthy: [Shape, string, string][] = [['coat', '#c8b08a', '#8e7754'], ['trousers', '#d6c3a2', '#a8936f'], ['shirt', '#efe8da', '#b9ae98'], ['loafer', '#5a3b28', '#3a2618'], ['tee', '#b59a72', '#7f6644'], ['skirt', '#7b5a40', '#55402c']]
  const street: [Shape, string, string][] = [['jeans', '#3a5a86', '#24406a'], ['tee', '#111111', '#000000'], ['sneaker', '#f6f5f1', '#c9c6bd'], ['jacket', '#2f3a52', '#1c2436'], ['tee', '#c83c3c', '#8a2424']]
  return [
    { name: 'Old-money linen', note: 'Quiet neutrals, camel, loafers. Saved from Pinterest.', blobs: await Promise.all(earthy.map(([s, f, a]) => paint(s, f, a, '#e9e4da'))) },
    { name: 'Weekend street', note: 'Denim, black tees, clean sneakers.', blobs: await Promise.all(street.map(([s, f, a]) => paint(s, f, a, '#dfe3e8'))) },
  ]
}
