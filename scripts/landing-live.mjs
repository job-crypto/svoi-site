// «Сейчас в Своих» — живой раздел внизу главной (index.html, между <!-- LIVE:START --> и <!-- LIVE:END -->).
// Свежие вопросы с ответами, специалисты справочника по городам, ближайшая афиша, свежие гайды официальных каналов
// и ссылки на хабы городов. Только публичные данные (anon-функции), ссылки — только на публичные страницы.
// Ещё — экраны телефонов в разделах главной (PHONE/SYNC/LINKS, см. «телефоны разделов» ниже).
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

// ---------- телефоны разделов главной ----------
// Разделы «Вопросы», «Город», «Справочник», «Афиша», «Каналы» показывают в телефоне живые данные:
// карточки между <!-- PHONE:<раздел>:START/END -->, карточка рядом с телефоном — <!-- SYNC:... -->,
// ссылки под кнопками — <!-- LINKS:... -->. Листает их /assets/js/landing-show.js.
// Только тексты: без фото и аватаров людей (вместо аватара — инициалы).

const TOPIC_WORD = { docs: 'Документы', housing: 'Жильё', health: 'Здоровье', kids: 'Дети и школа', money: 'Деньги и налоги', work: 'Работа', first_steps: 'Первые шаги' }
const CAT_ONE = { doctor: 'Врач', lawyer: 'Юрист', translator: 'Переводчик', docs: 'Учреждение', shop: 'Магазин', food: 'Кафе', kids: 'Для детей',
  auto: 'Авто', realty: 'Недвижимость', finance: 'Финансы', education: 'Курсы', beauty: 'Красота', repair: 'Ремонт', other: 'Помощь' }
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
const initials = (name) => String(name || '').split(',')[0].replace(/[«»"'()·—–\-]/g, ' ').split(/\s+/)
  .filter((w) => /^[A-Za-zА-Яа-яЁё]/.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || 'С'
const ico = (id) => `<svg class="ico"><use href="#i-${id}"/></svg>`
const dataAttrs = (x) => ` data-k="${esc(x.k)}" data-t="${esc(x.t)}" data-m="${esc(x.m)}"`
const syncCard = (x) => (x ? `<div class="k">${esc(x.k)}</div><div class="t">${esc(x.t)}</div><div class="m">${esc(x.m)}</div>` : '')
const tzOf = (cc) => TZ[String(cc || '').toUpperCase()] || 'Europe/Berlin'
const firstPara = (body) => String(body || '').replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim())
  .filter((p) => p && !/^Источник/i.test(p))

// Один объект по ключу (вопрос, профиль). В режиме проверки без сети — файл <имя>_<ключ>.json, если есть.
async function rpcOne(name, body, key) {
  if (FIX) { const f = join(FIX, `${name}_${key}.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null }
  try { return await rpc(name, body) } catch (e) { console.warn('landing-live:', e.message); return null }
}

async function questionsPhone(list) {
  const qs = (list || []).filter((q) => Number(q.answers_count) > 0 && q.title && q.id).slice(0, 6)
  const full = await Promise.all(qs.map((q) => rpcOne('public_question', { p_id: q.id }, q.id)))
  return qs.map((q, k) => {
    const d = full[k]
    const answers = (d && d.answers) || []
    const a = answers.find((x) => x.id === d.best_answer_id) || answers.find((x) => x.is_best) || answers[0] || null
    const n = Number(q.answers_count) || 0
    const topic = TOPIC_WORD[q.topic] || 'Вопрос'
    const place = q.city || country(q.country)
    const who = (a && a.author && a.author.name) || 'Свои'
    const text = a ? (firstPara(a.body)[0] || '') : ''
    const best = !!(a && (a.id === d.best_answer_id || a.is_best))
    const x = { k: a ? `${best ? 'Лучший ответ' : 'Ответ'} · ${who}` : topic, t: short(text || q.title, 96), m: `${place} · ${topic}` }
    x.html = `<div class="it q" data-id="${esc(q.id)}"${dataAttrs(x)}><div class="q-top"><span class="lbl">${esc(topic)}</span><span>${esc(place)}</span></div>`
      + `<b class="q-t">${esc(short(q.title, 96))}</b>`
      + (a ? `<div class="ans"><span class="av">${esc(initials(who))}</span><div><span class="who">${esc(who)}${best ? ' <em>Лучший ответ</em>' : ''}</span><p>${esc(short(text, 170))}</p></div></div>` : '')
      + `<div class="q-f"><span>${n} ${plural(n, 'ответ', 'ответа', 'ответов')}</span><span>Ответить</span></div></div>`
    return x
  })
}

function upcoming(events) {
  const now = Date.now()
  return (events || []).filter((e) => e.title && e.city && Date.parse(e.starts_at) > now - 3600e3)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
}

function cityPhone(hubs, questions, events, places) {
  const cands = []
  for (const c of (hubs && hubs.countries) || []) {
    for (const ci of c.cities || []) {
      const n = ci.counts || {}
      if (!ci.name || !ci.path || !has(ci.path)) continue
      cands.push({ cc: c.cc, country: c.name, name: ci.name, q: n.questions || 0, p: n.places || 0, e: n.events || 0,
        score: (n.places || 0) + 6 * (n.events || 0) + 4 * (n.questions || 0) })
    }
  }
  const best = new Map() // по самому наполненному городу из каждой страны
  for (const x of cands.sort((a, b) => b.score - a.score)) if (!best.has(x.cc)) best.set(x.cc, x)
  const evs = upcoming(events)
  const cats = new Map() // город → разделы справочника по числу специалистов
  for (const p of places || []) {
    if (!p.city || !CAT_WORD[p.category]) continue
    if (!cats.has(p.city)) cats.set(p.city, new Map())
    const m = cats.get(p.city)
    m.set(p.category, (m.get(p.category) || 0) + 1)
  }
  return [...best.values()].slice(0, 6).map((c) => {
    const top = [...(cats.get(c.name) || new Map()).entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => CAT_WORD[k])
    const ev = evs.find((e) => e.city === c.name)
    const qq = (questions || []).find((q) => q.city === c.name && q.title)
    const day = (t) => new Date(t).toLocaleDateString('ru-RU', { timeZone: tzOf(c.cc) })
    const isToday = ev && day(ev.starts_at) === day(Date.now())
    const head = ev ? (isToday ? 'Сегодня в городе' : 'Ближайшее в городе') : 'Новое в городе'
    const today = ev ? `${short(ev.title, 70)} · ${when(ev)}` : qq ? short(qq.title, 90) : `${c.p} ${plural(c.p, 'специалист говорит', 'специалиста говорят', 'специалистов говорят')} по-русски`
    const x = { k: 'Сегодня в городе', t: c.name, m: `${c.q} ${plural(c.q, 'вопрос', 'вопроса', 'вопросов')} · ${c.p} ${plural(c.p, 'специалист', 'специалиста', 'специалистов')}` }
    x.html = `<div class="pg"${dataAttrs(x)}><div class="cx-h"><b>${esc(c.name)}${ico('down')}</b><span class="mu">${esc(c.country)}</span></div>`
      + `<div class="cx-today"><span>${head}</span><b>${esc(today)}</b></div>`
      + '<div class="cx-tiles">'
      + `<div>${ico('q')}<b>Вопросы</b><span>${c.q ? `${c.q} ${plural(c.q, 'вопрос', 'вопроса', 'вопросов')}` : 'Спросите первым'}</span></div>`
      + `<div>${ico('users')}<b>Справочник</b><span>${c.p ? `${c.p} ${plural(c.p, 'специалист', 'специалиста', 'специалистов')}` : 'Врачи и юристы'}</span></div>`
      + `<div>${ico('cal')}<b>Афиша</b><span>${c.e ? `${c.e} ${plural(c.e, 'событие', 'события', 'событий')}` : 'Концерты и ёлки'}</span></div>`
      + `<div>${ico('tag')}<b>Объявления</b><span>Жильё и работа</span></div></div>`
      + (qq ? `<div class="cx-card"><span>Свежий вопрос</span><b>${esc(short(qq.title, 90))}</b><span>${Number(qq.answers_count) || 0} ${plural(Number(qq.answers_count) || 0, 'ответ', 'ответа', 'ответов')}</span></div>` : '')
      + (top.length ? `<div class="cx-card"><span>Говорят по-русски</span><b>${esc(cap(top.join(', ')))}</b><span>${esc(c.name)} · справочник своих</span></div>` : '')
      + (ev && qq ? '' : `<div class="cx-card"><span>Объявления</span><b>Жильё, работа, вещи и попутчики</b><span>От своих — своим</span></div>`)
      + '</div>'
    return x
  })
}

function placesPhone(places) {
  const by = new Map()
  for (const p of places || []) {
    if (!p.name || !p.city) continue
    if (!by.has(p.category)) by.set(p.category, [])
    by.get(p.category).push(p)
  }
  for (const l of by.values()) l.sort((a, b) => String(a.id).localeCompare(String(b.id))) // один и тот же выбор от сборки к сборке
  const ORDER = ['doctor', 'lawyer', 'translator', 'auto', 'doctor', 'shop', 'translator', 'beauty', 'lawyer', 'kids']
  const picked = []
  const cities = new Set()
  for (const cat of ORDER) {
    const l = by.get(cat) || []
    const p = l.find((x) => !picked.includes(x) && !cities.has(x.city)) || l.find((x) => !picked.includes(x))
    if (p) { picked.push(p); cities.add(p.city) }
  }
  return picked.map((p) => {
    const [head, ...rest] = String(p.name).split(',')
    const person = rest.length > 0
    const name = person ? head.trim() : String(p.name).trim()
    let role = person ? cap(rest.join(',').trim()) : (CAT_ONE[p.category] || '')
    if (!person && role && name.toLowerCase().startsWith(role.toLowerCase())) role = ''
    const meta = [role, p.city].filter(Boolean).join(' · ')
    const badge = person ? 'Говорит по-русски' : 'Говорят по-русски'
    const x = { k: badge, t: short(name, 60), m: meta }
    x.html = `<div class="it pl"${dataAttrs(x)}><span class="av sq">${esc(initials(name))}</span><div><b>${esc(short(name, 60))}</b><span>${esc(meta)}</span><i>${ico('tick')}${badge}</i></div></div>`
    return x
  })
}

function eventsPhone(events) {
  return upcoming(events).slice(0, 7).map((e) => {
    const tz = tzOf(e.country)
    const d = new Date(e.starts_at)
    const day = d.toLocaleString('ru-RU', { day: 'numeric', timeZone: tz })
    const mon = d.toLocaleString('ru-RU', { month: 'short', timeZone: tz }).replace('.', '')
    const wd = d.toLocaleString('ru-RU', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz })
    const x = { k: when(e), t: short(e.title, 80), m: [e.city, e.place].filter(Boolean).join(' · ') }
    x.html = `<div class="it ev" data-start="${esc(e.starts_at)}"${dataAttrs(x)}><div class="dt"><b>${esc(day)}</b><span>${esc(mon)}</span></div>`
      + `<div class="ev-b"><b>${esc(short(e.title, 80))}</b><span>${esc(wd)} · ${esc(e.city)}</span>${e.place ? `<span>${esc(short(e.place, 40))}</span>` : ''}`
      + `<em class="lbl">${e.category === 'kids' ? 'Для детей' : 'Концерт и сцена'}</em></div></div>`
    return x
  })
}

// Официальные аккаунты «Свои»: новости и аккаунты стран с самым большим справочником, плюс два городских
function officialKeys(hubs) {
  const cs = ((hubs && hubs.countries) || []).filter((c) => c.account || c.news)
    .sort((a, b) => ((b.counts || {}).places || 0) - ((a.counts || {}).places || 0)).slice(0, 4)
  const keys = []
  for (const c of cs) for (const p of [c.news, c.account]) if (p && has(p)) keys.push(p)
  for (const c of cs.slice(0, 2)) { const ci = (c.cities || []).find((x) => x.account && has(x.account)); if (ci) keys.push(ci.account) }
  return keys
}

async function channelsPhone(hubs) {
  const paths = officialKeys(hubs)
  const profiles = await Promise.all(paths.map((p) => { const h = p.replace(/\//g, ''); return rpcOne('public_profile', { p_key: h }, h) }))
  const accounts = []
  const posts = []
  profiles.forEach((pr, k) => {
    if (!pr || !pr.name) return
    accounts.push({ path: paths[k], name: pr.name })
    const own = (pr.posts || []).filter((p) => p.caption && !/официальный аккаунт команды/i.test(p.caption))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(a.id).localeCompare(String(b.id)))
    own.slice(0, 2).forEach((p, r) => posts.push({ p, pr, r }))
  })
  // сначала по одной свежей публикации от каждого аккаунта, потом вторые
  posts.sort((a, b) => a.r - b.r || String(b.p.created_at).localeCompare(String(a.p.created_at)) || String(a.p.id).localeCompare(String(b.p.id)))
  const items = posts.slice(0, 6).map(({ p, pr }) => {
    const paras = firstPara(p.caption)
    const title = short((paras[0] || '').split('\n')[0], 110)
    const word = String(pr.name).split('·').pop().trim()
    const x = { k: 'Официальный аккаунт', t: pr.name, m: short(title, 64) }
    x.html = `<div class="it po"${dataAttrs(x)}><div class="po-h"><span class="av">${esc(initials(pr.name))}</span><div><b>${esc(pr.name)}${ico('chk')}</b><span>Официальный аккаунт</span></div></div>`
      + `<b class="po-t">${esc(title)}</b>${paras[1] ? `<p class="po-x">${esc(short(paras[1], 180))}</p>` : ''}`
      + `<div class="po-m"><small>Свои</small><b>${esc(word)}</b>${p.kind === 'video' ? `<span class="play">${ico('play')}</span>` : ''}</div>`
      + `<div class="po-f">${ico('heart')}${ico('cmt')}${ico('share')}</div></div>`
    return x
  })
  return { items, accounts }
}

const moreRow = (label, links) => (links.length ? `<span>${esc(label)}</span>${links.map(([href, text]) => `<a href="${esc(href)}">${esc(text)}</a>`).join('')}` : '')

function linkRows(hubs, events, accounts) {
  const cs = ((hubs && hubs.countries) || [])
  const byQ = [...cs].filter((c) => c.voprosy && (c.counts || {}).questions > 0 && has(c.voprosy))
    .sort((a, b) => b.counts.questions - a.counts.questions).slice(0, 8)
  const byP = [...cs].filter((c) => c.path && (c.counts || {}).cities > 0 && has(c.path))
    .sort((a, b) => (b.counts.places || 0) - (a.counts.places || 0)).slice(0, 8)
  const spr = [...cs].map((c) => ({ c, path: `/spravochnik/${cSlug(c.cc)}/` })).filter((x) => (x.c.counts || {}).places > 0 && has(x.path))
    .sort((a, b) => b.c.counts.places - a.c.counts.places).slice(0, 8)
  const evCity = new Map()
  for (const e of upcoming(events)) evCity.set(e.city, (evCity.get(e.city) || 0) + 1)
  const af = [...evCity.entries()].map(([city, n]) => ({ city, n, path: `/afisha/${slugify(city)}/` })).filter((x) => has(x.path))
    .sort((a, b) => b.n - a.n).slice(0, 8)
  return {
    voprosy: moreRow('Вопросы по странам', byQ.map((c) => [c.voprosy, c.name])),
    gorod: moreRow('Свои по странам', byP.map((c) => [c.path, c.name])),
    spravochnik: moreRow('Справочник по странам', spr.map((x) => [x.path, x.c.name])),
    afisha: moreRow('Афиша по городам', af.map((x) => [x.path, x.city])),
    kanaly: moreRow('Официальные аккаунты', (accounts || []).slice(0, 6).map((a) => [a.path, a.name])),
  }
}

// Заменяет содержимое между <!-- name:START --> и <!-- name:END -->. Нет меток или пусто — оставляет как было.
function put(html, name, content) {
  if (!content) return html
  const S = `<!-- ${name}:START -->`
  const E = `<!-- ${name}:END -->`
  const a = html.indexOf(S)
  const b = html.indexOf(E)
  if (a < 0 || b < a) return html
  return `${html.slice(0, a + S.length)}\n${content}\n${html.slice(b)}`
}

// ---------- сборка ----------

async function main() {
  const file = join(ROOT, 'index.html')
  const html = readFileSync(file, 'utf8')
  if (!html.includes('<!-- LIVE:START -->') && !html.includes('<!-- PHONE:')) { console.log('landing-live: нет меток в index.html — пропускаю'); return }

  const settle = (p) => p.then((v) => v, (e) => { console.warn('landing-live:', e.message); return [] })
  const [questions, places, events, guides] = await Promise.all([
    settle(rpc('public_questions', { p_limit: 60, p_before: null, p_country: null })),
    settle(listAll('public_official_places')), settle(listAll('public_official_events')), settle(listAll('public_official_guides'))])
  let hubs = null
  try { hubs = JSON.parse(readFileSync(join(ROOT, 'assets', 'hubs.json'), 'utf8')) } catch { /* хабов ещё нет */ }

  let next = html
  const cols = [questionsCol(questions), placesCol(places), eventsCol(events), guidesCol(guides)].filter(Boolean)
  if (cols.length) {
    // Оформление — как первый экран главной (11.12.2026): цветной фон, большое слово, карточки листаются вбок
    next = put(next, 'LIVE', `<section class="scene live" id="live" aria-labelledby="live-h">
  <div class="word-wrap" aria-hidden="true"><div class="bg-word">Сейчас</div></div>
  <div class="scene-top">
    <div class="scene-head">
      <div class="eyebrow">Свои · сейчас</div>
      <h2 id="live-h">Посмотрите без регистрации</h2>
      <p class="lead">Свежие вопросы и ответы, русскоязычные специалисты, афиша и гайды по городам Европы. Открывайте — аккаунт не нужен.</p>
    </div>
    <div class="rail-nav"><button class="arrow" type="button" data-rail="-1" aria-label="Назад"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg></button><button class="arrow" type="button" data-rail="1" aria-label="Вперёд"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></button></div>
  </div>
  <div class="live-grid">${cols.join('')}</div>
  ${citiesRow()}
  <div class="cta live-cta"><a class="btn btn-white" href="/city">Открыть свой город</a><a class="btn btn-ghost" href="/questions">Все вопросы и ответы</a></div>
</section>
<script src="/assets/js/landing-live.js" defer></script>`)
  }

  const settleOne = (p, empty) => p.then((v) => v, (e) => { console.warn('landing-live:', e.message); return empty })
  const [qItems, ch] = await Promise.all([settleOne(questionsPhone(questions), []), settleOne(channelsPhone(hubs), { items: [], accounts: [] })])
  const phones = {
    voprosy: qItems,
    gorod: (questions.length || events.length) ? cityPhone(hubs, questions, events, places) : [], // база недоступна — не трогаем
    spravochnik: placesPhone(places),
    afisha: eventsPhone(events),
    kanaly: ch.items,
  }
  let filled = 0
  for (const [name, items] of Object.entries(phones)) {
    if (!items || items.length < 2) continue // мало данных — оставляем собранное раньше
    next = put(next, `PHONE:${name}`, items.map((x) => x.html).join('\n'))
    next = put(next, `SYNC:${name}`, syncCard(items[0]))
    filled++
  }
  for (const [name, row] of Object.entries(linkRows(hubs, events, ch.accounts))) next = put(next, `LINKS:${name}`, row)

  if (next === html) { console.log('landing-live: без изменений'); return }
  writeFileSync(file, next)
  console.log(`landing-live: обновлено (${cols.length} колонки, телефонов: ${filled})`)
}

main().catch((e) => { console.warn('landing-live: ошибка —', e.message); process.exitCode = 0 })
