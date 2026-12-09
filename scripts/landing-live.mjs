// «Сейчас в Своих» — живой раздел внизу главной (index.html, между <!-- LIVE:START --> и <!-- LIVE:END -->).
// Свежие вопросы с ответами, специалисты справочника по городам, ближайшая афиша, свежие гайды официальных каналов
// и ссылки на хабы городов. Только публичные данные (anon-функции), ссылки — только на публичные страницы.
// Запускается после scripts/site-build.mjs (пререндер раз в 30 минут) и проверяет, что страницы, на которые ссылается, есть.
// Свежие вопросы ещё и подгружает сама страница — /assets/js/landing-live.js.
// Проверка без сети: LIVE_FIXTURES=<папка> с public_questions.json, public_official_*.json.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { inCity } from './official-pages.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const API = 'https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/'
const KEY = 'sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP' // публичный ключ сайта (тот же, что в site-build.mjs)
const FIX = process.env.LIVE_FIXTURES || ''

// ---------- общее (как в site-build.mjs и web/src/lib/paths.js) ----------
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const short = (t, n = 110) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c }
const country = (code) => { try { return new Intl.DisplayNames(['ru'], { type: 'region' }).of(code) } catch { return code } }
const MAP = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', є: 'e', і: 'i', ї: 'yi', ґ: 'g' }
function slugify(text, max = 60) {
  const s = String(text || '').toLowerCase().split('').map((c) => (MAP[c] !== undefined ? MAP[c] : c)).join('')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return cut.slice(0, cut.lastIndexOf('-') > 20 ? cut.lastIndexOf('-') : max).replace(/-+$/, '')
}
const qPath = (q) => { const s = slugify(q.title); return `/q/${q.id}${s ? `-${s}` : ''}` }
const cSlug = (cc) => slugify(country(cc)) || cc.toLowerCase()
const has = (path) => existsSync(join(ROOT, path.endsWith('/') ? `${path.slice(1)}index.html` : `${path.slice(1)}.html`))

const TZ = { PT: 'Europe/Lisbon', GB: 'Europe/London', IE: 'Europe/Dublin', CY: 'Asia/Nicosia', GR: 'Europe/Athens', FI: 'Europe/Helsinki',
  BG: 'Europe/Sofia', RO: 'Europe/Bucharest', LT: 'Europe/Vilnius', LV: 'Europe/Riga', EE: 'Europe/Tallinn' }
const when = (e) => new Date(e.starts_at).toLocaleString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: TZ[String(e.country).toUpperCase()] || 'Europe/Berlin' })
// Разделы справочника (как в official-pages.mjs) — во множественном числе, для подписи
const CAT_WORD = { doctor: 'врачи', lawyer: 'юристы', docs: 'учреждения', translator: 'переводчики', beauty: 'красота', repair: 'ремонт', auto: 'авто',
  kids: 'для детей', education: 'курсы', food: 'кафе', shop: 'магазины', realty: 'недвижимость', finance: 'бухгалтеры' }
const TOPIC_SLUG = { first_steps: 'pervye-shagi', docs: 'dokumenty', work: 'rabota', housing: 'zhile', health: 'zdorove', kids: 'deti-i-shkola', money: 'dengi-i-nalogi' }
// Города для ссылок «Русские в …» (пока нет assets/hubs.json от сборки хабов)
const HUB_CITIES = [['IT', 'Милан'], ['DE', 'Берлин'], ['ES', 'Барселона'], ['IT', 'Рим'], ['DE', 'Мюнхен'], ['AT', 'Вена'], ['ES', 'Валенсия'],
  ['FR', 'Париж'], ['CZ', 'Прага'], ['ES', 'Мадрид'], ['PL', 'Варшава'], ['CY', 'Лимасол'], ['DE', 'Гамбург'], ['PT', 'Лиссабон'], ['IT', 'Болонья'], ['DE', 'Франкфурт-на-Майне']]

async function rpc(name, body) {
  if (FIX) return JSON.parse(readFileSync(join(FIX, `${name}.json`), 'utf8'))
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(API + name, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`)
      return await r.json()
    } catch (e) {
      if (attempt >= 3) throw e
      await new Promise((res) => setTimeout(res, 1500 * attempt))
    }
  }
}
async function listAll(name) {
  if (FIX) return rpc(name)
  const out = []
  for (let offset = 0; offset < 100000; offset += 1000) {
    const part = await rpc(name, { p_offset: offset, p_limit: 1000 })
    out.push(...(part || []))
    if (!part || part.length < 1000) break
  }
  return out
}

// ---------- разделы ----------

function questionsCol(list) {
  const items = (list || []).filter((q) => Number(q.answers_count) > 0 && q.title).slice(0, 5)
  if (!items.length) return ''
  return col('Свежие вопросы', '/questions', 'Все вопросы', `<ul class="live-list" data-live="questions">${items.map((q) => {
    const n = Number(q.answers_count)
    return `<li><a href="${esc(qPath(q))}"><b>${esc(short(q.title, 100))}</b><span>${esc(q.city || country(q.country))} · ${n} ${plural(n, 'ответ', 'ответа', 'ответов')}</span></a></li>`
  }).join('')}</ul>`)
}

function placesCol(places) {
  const by = new Map()
  for (const p of places || []) {
    const cc = String(p.country || '').toUpperCase()
    if (!cc || !p.city) continue
    const k = `${cc}|${p.city}`
    if (!by.has(k)) by.set(k, { cc, city: p.city, n: 0, cats: new Map() })
    const x = by.get(k)
    x.n++
    x.cats.set(p.category, (x.cats.get(p.category) || 0) + 1)
  }
  const top = [...by.values()].sort((a, b) => b.n - a.n)
    .map((x) => ({ ...x, path: `/spravochnik/${cSlug(x.cc)}/${slugify(x.city)}/` })).filter((x) => has(x.path)).slice(0, 5)
  if (!top.length) return ''
  return col('Говорят по-русски', '/spravochnik/', 'Весь справочник', `<ul class="live-list">${top.map((x) => {
    const cats = [...x.cats.entries()].filter(([c]) => CAT_WORD[c]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c]) => CAT_WORD[c])
    return `<li><a href="${esc(x.path)}"><b>${esc(x.city)}: ${x.n} ${plural(x.n, 'специалист', 'специалиста', 'специалистов')}</b><span>${esc(cats.join(', ') || country(x.cc))}</span></a></li>`
  }).join('')}</ul>`)
}

function eventsCol(events) {
  const now = Date.now()
  const used = new Map() // город → занятые адреса (как в official-pages.mjs)
  const withPath = (events || []).map((e) => {
    const city = slugify(e.city)
    if (!used.has(city)) used.set(city, new Set())
    let s = slugify(e.title) || 'sobytie'
    if (used.get(city).has(s)) s = `${s}-${String(e.id).slice(0, 6)}`
    used.get(city).add(s)
    const own = `/afisha/${city}/${s}/`
    return { ...e, path: has(own) ? own : has(`/afisha/${city}/`) ? `/afisha/${city}/` : null }
  })
  const items = withPath.filter((e) => e.path && Date.parse(e.starts_at) > now - 3600e3)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)).slice(0, 5)
  if (!items.length) return ''
  return col('Ближайшая афиша', '/afisha/', 'Вся афиша', `<ul class="live-list" data-live="events">${items.map((e) => (
    `<li data-start="${esc(e.starts_at)}"><a href="${esc(e.path)}"><b>${esc(short(e.title, 90))}</b><span>${esc(when(e))} · ${esc(e.city)}</span></a></li>`
  )).join('')}</ul>`)
}

function guidesCol(guides) {
  // Пост официального канала: /guide/<страна>/<тема>/<заголовок>/, иначе страница поста канала /<handle>/<id>/
  const postPages = new Map()
  try { // адреса постов из состояния пререндера (короткие ссылки /<handle>/<id>/)
    const items = JSON.parse(readFileSync(join(ROOT, '.prerender.json'), 'utf8')).items || {}
    for (const [k, v] of Object.entries(items)) if (k.startsWith('channel_posts:') && v?.path) postPages.set(k.slice(14), v.path)
  } catch { /* нет состояния — ищем папки c/ */ }
  if (!postPages.size) try {
    for (const h of readdirSync(join(ROOT, 'c'), { withFileTypes: true })) {
      if (!h.isDirectory()) continue
      for (const p of readdirSync(join(ROOT, 'c', h.name), { withFileTypes: true })) if (p.isDirectory()) postPages.set(p.name, `/c/${h.name}/${p.name}/`)
    }
  } catch { /* папки c/ нет — только гайды */ }
  const items = []
  for (const g of [...(guides || [])].filter((x) => x.kind === 'post').sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))) {
    const title = (String(g.body || '').replace(/\r/g, '').split('\n')[0] || '').replace(/^[#*\s]+|[*\s]+$/g, '').trim()
    if (title.length < 3) continue
    const cc = String(g.country || '').toUpperCase()
    const tslug = TOPIC_SLUG[g.topic] || slugify(String(g.channel_title || '').split('·').pop().trim()) || 'raznoe'
    const base = `/guide/${cSlug(cc)}/${tslug}/${slugify(title) || 'material'}`
    const path = [`${base}/`, `${base}-${String(g.id).slice(0, 6)}/`].find(has) || postPages.get(g.id)
    if (!path) continue
    items.push(`<li><a href="${esc(path)}"><b>${esc(short(title, 100))}</b><span>${esc(g.channel_title || country(cc))}</span></a></li>`)
    if (items.length >= 5) break
  }
  if (!items.length) return ''
  return col('Свежие гайды', '/guide/', 'Все гайды', `<ul class="live-list">${items.join('')}</ul>`)
}

function citiesRow() {
  let hubs = []
  try {
    const raw = JSON.parse(readFileSync(join(ROOT, 'assets', 'hubs.json'), 'utf8'))
    const list = Array.isArray(raw) ? raw : (raw.cities || [])
    hubs = list.map((x) => ({ cc: String(x.country || x.cc || '').toUpperCase(), city: x.city || x.name, path: x.path || x.url }))
      .filter((x) => x.city && typeof x.path === 'string' && x.path.startsWith('/') && has(x.path))
  } catch { /* хабов ещё нет */ }
  const links = []
  const seen = new Set()
  for (const [cc, city] of HUB_CITIES) {
    const hub = hubs.find((h) => h.city === city && (!h.cc || h.cc === cc))
    const own = `/${cSlug(cc)}/${slugify(city)}/`
    const path = hub?.path || (has(own) ? own : `/city?country=${cc}&city=${encodeURIComponent(city)}`)
    seen.add(city)
    links.push(`<a href="${esc(path)}">Русские ${esc(inCity(city))}</a>`)
  }
  for (const h of hubs) if (!seen.has(h.city) && links.length < 20) { seen.add(h.city); links.push(`<a href="${esc(h.path)}">Русские ${esc(inCity(h.city))}</a>`) }
  if (has('/goroda/')) links.push('<a class="all" href="/goroda/">Все города</a>')
  return `<div class="live-cities"><h3>Свои в городах</h3><nav class="live-chips" aria-label="Города">${links.join('')}</nav></div>`
}

const col = (title, href, more, body) => `<div class="live-col"><h3>${esc(title)}<a href="${esc(href)}">${esc(more)}</a></h3>${body}</div>`

// ---------- сборка ----------

async function main() {
  const file = join(ROOT, 'index.html')
  const html = readFileSync(file, 'utf8')
  const START = '<!-- LIVE:START -->'
  const END = '<!-- LIVE:END -->'
  const a = html.indexOf(START)
  const b = html.indexOf(END)
  if (a < 0 || b < a) { console.log('landing-live: нет меток LIVE в index.html — пропускаю'); return }

  const settle = (p) => p.then((v) => v, (e) => { console.warn('landing-live:', e.message); return [] })
  const [questions, places, events, guides] = await Promise.all([
    settle(rpc('public_questions', { p_limit: 60, p_before: null, p_country: null })),
    settle(listAll('public_official_places')), settle(listAll('public_official_events')), settle(listAll('public_official_guides'))])

  const cols = [questionsCol(questions), placesCol(places), eventsCol(events), guidesCol(guides)].filter(Boolean)
  if (!cols.length) { console.log('landing-live: нет данных — оставляю как было'); return }
  const section = `${START}
<section class="block live" id="live" aria-labelledby="live-h">
  <div class="kicker">Сейчас в Своих</div>
  <h2 id="live-h">Посмотрите без регистрации</h2>
  <p class="lead">Свежие вопросы и ответы, русскоязычные специалисты, афиша и гайды по городам Европы. Открывайте — аккаунт не нужен.</p>
  <div class="live-grid">${cols.join('')}</div>
  ${citiesRow()}
  <div class="cta live-cta"><a class="btn btn-white" href="/city">Открыть свой город</a><a class="btn btn-ghost" href="/questions">Все вопросы и ответы</a></div>
</section>
<script src="/assets/js/landing-live.js" defer></script>
${END}`
  const next = html.slice(0, a) + section + html.slice(b + END.length)
  if (next === html) { console.log('landing-live: без изменений'); return }
  writeFileSync(file, next)
  console.log(`landing-live: обновлено (${cols.length} колонки)`)
}

main().catch((e) => { console.warn('landing-live: ошибка —', e.message); process.exitCode = 0 })
