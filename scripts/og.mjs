// «Свои» — картинки для соцсетей и поисковиков (Open Graph, 1200×630) в строгом чёрно-белом стиле.
// Рисуем SVG и переводим в PNG через @resvg/resvg-js (ставится в workflow: npm i --no-save @resvg/resvg-js@2).
// Если библиотеки нет — возвращаем null, и страница берёт общую картинку /assets/og.jpg.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'

const W = 1200, H = 630
let Resvg = null
let fonts = []
let logo = ''

export async function initOg(ROOT) {
  try { ({ Resvg } = await import('@resvg/resvg-js')) } catch { Resvg = null; return false }
  const dir = join(ROOT, 'assets/fonts/ttf')
  fonts = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.ttf')).map((f) => join(dir, f)) : []
  logo = `data:image/png;base64,${readFileSync(join(ROOT, 'assets/svoi-logo.png')).toString('base64')}`
  return true
}

const xesc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Ширина символа Manrope ExtraBold в долях кегля (грубо, но для переноса строк хватает)
const charW = (c) => (/[ШЩЖМЮФЫmwMW]/.test(c) ? 0.86 : /[ilIjtf.,:;'!|ʼ]/.test(c) ? 0.3 : c === ' ' ? 0.27 : /[A-ZА-ЯЁ]/.test(c) ? 0.68 : 0.58)
const textW = (s, size) => [...s].reduce((n, c) => n + charW(c), 0) * size

function wrap(text, size, maxW, maxLines) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ')
  const lines = []
  let cur = ''
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w
    if (textW(next, size) <= maxW || !cur) cur = next
    else { lines.push(cur); cur = w }
  }
  if (cur) lines.push(cur)
  if (lines.length <= maxLines) return lines
  const out = lines.slice(0, maxLines)
  let last = out[maxLines - 1]
  while (textW(`${last}…`, size) > maxW && last.includes(' ')) last = last.slice(0, last.lastIndexOf(' '))
  out[maxLines - 1] = `${last.replace(/[,.:;—-]+$/, '')}…`
  return out
}

function fit(title, maxW, maxLines) {
  for (const size of [76, 68, 60, 54, 48, 44]) {
    const lines = wrap(title, size, maxW, maxLines)
    if (!lines[lines.length - 1].endsWith('…') || size === 44) return { size, lines }
  }
  return { size: 44, lines: wrap(title, 44, maxW, maxLines) }
}

// variant: 'dark' (чёрный фон) или 'light' (белый фон)
function svg({ label, title, sub, variant = 'dark' }) {
  const bg = variant === 'light' ? '#ffffff' : '#0b0b0d'
  const fg = variant === 'light' ? '#0b0b0d' : '#ffffff'
  const mute = variant === 'light' ? '#6b6b70' : '#9a9aa0'
  const line = variant === 'light' ? '#e3e3e6' : '#26262b'
  const pad = 80
  const { size, lines } = fit(title, W - pad * 2, 3)
  const lh = Math.round(size * 1.12)
  const blockH = lh * lines.length
  const top = Math.round((H - blockH) / 2) + Math.round(size * 0.8) + 10
  const t = lines.map((l, i) => `<text x="${pad}" y="${top + i * lh}" font-family="ManropeOG" font-weight="800" font-size="${size}" fill="${fg}" letter-spacing="-1">${xesc(l)}</text>`).join('')
  // Логотип белый: на светлом фоне инвертируем фильтром
  const logoImg = `<image href="${logo}" x="${pad}" y="62" width="${Math.round(36 * 1293 / 361)}" height="36"${variant === 'light' ? ' filter="url(#inv)"' : ''}/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`
    + '<defs><filter id="inv"><feColorMatrix type="matrix" values="-1 0 0 0 1  0 -1 0 0 1  0 0 -1 0 1  0 0 0 1 0"/></filter></defs>'
    + `<rect width="${W}" height="${H}" fill="${bg}"/>${logoImg}`
    + (label ? `<text x="${W - pad}" y="88" text-anchor="end" font-family="ManropeOG" font-weight="700" font-size="22" fill="${mute}" letter-spacing="3">${xesc(String(label).toUpperCase())}</text>` : '')
    + t
    + `<line x1="${pad}" y1="${H - 96}" x2="${W - pad}" y2="${H - 96}" stroke="${line}" stroke-width="2"/>`
    + (sub ? `<text x="${pad}" y="${H - 56}" font-family="ManropeOG" font-weight="500" font-size="26" fill="${mute}">${xesc(sub)}</text>` : '')
    + `<text x="${W - pad}" y="${H - 56}" text-anchor="end" font-family="ManropeOG" font-weight="700" font-size="26" fill="${fg}">svoiapp.info</text>`
    + '</svg>'
}

// Картинка чёрно-белая — сохраняем как 8-битный серый PNG (в 2–3 раза меньше цветного от resvg)
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c })
const crc32 = (buf) => { let c = -1; for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0 }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function grayPng(rgba, w, h) {
  const g = Buffer.alloc(w * h)
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = Math.round(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2])
  const out = Buffer.alloc((w + 1) * h)
  const tmp = [Buffer.alloc(w), Buffer.alloc(w), Buffer.alloc(w), Buffer.alloc(w), Buffer.alloc(w)]
  for (let y = 0; y < h; y++) { // фильтр строки — тот, что даёт меньшую сумму (обычная эвристика PNG)
    const row = g.subarray(y * w, (y + 1) * w), up = y ? g.subarray((y - 1) * w, y * w) : Buffer.alloc(w)
    let best = 0, bestSum = Infinity
    for (let f = 0; f < 5; f++) {
      const t = tmp[f]
      let sum = 0
      for (let x = 0; x < w; x++) {
        const a = x ? row[x - 1] : 0, b = up[x], c = x ? up[x - 1] : 0
        let p
        if (f === 0) p = row[x]
        else if (f === 1) p = row[x] - a
        else if (f === 2) p = row[x] - b
        else if (f === 3) p = row[x] - ((a + b) >> 1)
        else { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); p = row[x] - (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) }
        t[x] = p & 255
        sum += t[x] < 128 ? t[x] : 256 - t[x]
      }
      if (sum < bestSum) { bestSum = sum; best = f }
    }
    out[y * (w + 1)] = best
    tmp[best].copy(out, y * (w + 1) + 1)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(out, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

// Возвращает абсолютный URL картинки или null. Файл: /og/<hash>.png — пересоздаётся только при изменении текста.
export function ogImage(ctx, spec) {
  if (!Resvg) return null
  const h = createHash('sha1').update(JSON.stringify({ v: 2, ...spec })).digest('hex').slice(0, 16)
  const rel = `og/${h}.png`
  ctx.ogKeep.add(rel)
  const file = join(ctx.ROOT, rel)
  if (!existsSync(file)) {
    mkdirSync(join(ctx.ROOT, 'og'), { recursive: true })
    const img = new Resvg(svg(spec), { fitTo: { mode: 'original' }, font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: 'ManropeOG' } }).render()
    writeFileSync(file, grayPng(img.pixels, img.width, img.height))
    ctx.ogMade++
  }
  return `${ctx.SITE}/${rel}`
}

// Удаляет картинки, которые больше не нужны ни одной странице
export function ogClean(ctx) {
  const dir = join(ctx.ROOT, 'og')
  if (!existsSync(dir) || !Resvg) return 0
  let n = 0
  for (const f of readdirSync(dir)) if (!ctx.ogKeep.has(`og/${f}`)) { rmSync(join(dir, f), { force: true }); n++ }
  return n
}
