#!/usr/bin/env node
// «Свои» — сборка сайта для гостей и поисковиков.
//   node scripts/site-build.mjs            — оболочки разделов, 404, пререндер вопросов/профилей/каналов, sitemap, robots
//   node scripts/site-build.mjs --shells   — только оболочки разделов и 404 (после новой сборки веб-приложения)
//   node scripts/site-build.mjs --full     — пересобрать все страницы заново
// Данные берёт из публичных функций базы (public_*) — только то, что и так видит любой гость.
// Ключ ниже — публичный (тот же, что в приложении), секретов здесь нет.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildOfficial, eventEnd, eventStatus, fixtureRpc, inCity, officialOrganizer, TZ } from './official-pages.mjs'
import { buildHubModel, buildHubs, hubsJson, writeHubs } from './hubs.mjs'
import { initOg, ogClean, ogImage } from './og.mjs'
import { sharePages } from './share-pages.mjs'

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..')
const SITE = 'https://svoiapp.info'
const API = 'https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/'
const KEY = 'sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP'
const MEDIA = 'https://pddxelakwkveimmwieux.supabase.co/storage/v1/object/public/posts/'
const RENDER_VERSION = 10 // поменять — и все страницы пересоберутся
const SHARE_VERSION = 3 // страницы публикаций людей, объявлений, встреч, мест и историй (scripts/share-pages.mjs): поменять — пересоберутся только они
const SUPA = 'https://pddxelakwkveimmwieux.supabase.co'
const STATE_FILE = join(ROOT, '.prerender.json')
const args = new Set(process.argv.slice(2))

// Разделы веб-приложения: svoiapp.info/<раздел> открывает приложение (у гостя — вход или публичная страница)
const SECTIONS = ['feed', 'city', 'directory', 'listings', 'events', 'communities', 'chats', 'reels', 'me', 'rewards',
  'settings', 'admin', 'promo', 'steps', 'reminders', 'numbers', 'discover', 'likes', 'dating', 'login', 'signup']

// ---------- Общее ----------

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const short = (t, n = 160) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s }
const write = (rel, content) => { const f = join(ROOT, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, content) }
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c')
// Телефоны и почты в текстах людей → «контакт — после входа» (как public_mask_contacts на сервере)
const maskContacts = (t) => (typeof t === 'string' ? t.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[контакт — после входа]')
  .replace(/\+?\d(?:[ \-().]{0,2}\d){8,}/g, '[контакт — после входа]') : t)
// Вопрос (кроме официальных гайдов) и профиль: маскируем до разметки, чтобы контакты не ушли ни в текст, ни в meta, ни в JSON-LD
function maskData(kind, d) {
  if (!d || typeof d !== 'object') return d
  if (kind === 'questions') {
    d.title = maskContacts(d.title); d.body = maskContacts(d.body)
    if (Array.isArray(d.answers)) for (const a of d.answers) a.body = maskContacts(a.body)
  } else if (kind === 'people' && !/^svoi\./.test(String(d.username || ''))) {
    d.about = maskContacts(d.about)
    if (Array.isArray(d.posts)) for (const x of d.posts) x.caption = maskContacts(x.caption)
  }
  return d
}
const date = (d) => new Date(d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Rome' })
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c }
const country = (code) => { try { return new Intl.DisplayNames(['ru'], { type: 'region' }).of(code) } catch { return code } }

const MAP = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', є: 'e', і: 'i', ї: 'yi', ґ: 'g' }
export function slugify(text, max = 60) { // тот же, что в веб-приложении (src/lib/paths.js)
  const s = String(text || '').toLowerCase().split('').map((c) => (MAP[c] !== undefined ? MAP[c] : c)).join('')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  if (s.length <= max) return s
  const cut = s.slice(0, max)
  return cut.slice(0, cut.lastIndexOf('-') > 20 ? cut.lastIndexOf('-') : max).replace(/-+$/, '')
}
const qPath = (q) => { const s = slugify(q.title); return `/q/${q.id}${s ? `-${s}` : ''}` }
const cOldPath = (c) => { const s = slugify(c.title); return `/c/${c.id}${s ? `-${s}` : ''}` }
const HANDLES = new Map() // id канала → handle (в профилях и вопросах handle не приходит)
// Короткие ссылки: канал и человек живут в корне — svoiapp.info/<handle>/, svoiapp.info/<ник>/ (одно пространство имён в базе).
// Имя не ставим в корень, если там уже что-то не наше (раздел, хаб, файл) или база держит его в резерве: тогда /c/…, /u/…
const SHORT_RE = /^[a-z0-9_][a-z0-9_.]{1,30}[a-z0-9_]$/
const TOP_TAKEN = new Set() // корневые пути, занятые сайтом (заполняет prerender до первых ссылок)
const NAMES_RESERVED = new Set() // ники и ссылки, которые база держит в резерве (short_names_reserved)
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const shortOk = (n) => SHORT_RE.test(n) && !UUID_RE.test(n) && !TOP_TAKEN.has(n) && !NAMES_RESERVED.has(n)
const cPath = (c) => { const h = c.handle || HANDLES.get(c.id); return h ? (shortOk(h) ? `/${h}/` : `/c/${h}/`) : cOldPath(c) } // канал: /<handle>/
const cpPath = (handle, id) => (shortOk(handle) ? `/${handle}/${id}/` : `/c/${handle}/${id}/`) // отдельный пост канала: /<handle>/<id>/
const fileOf = (path) => (path.endsWith('/') ? `${path.slice(1)}index.html` : `${path.slice(1)}.html`)
const MEDIA_RE = /^[A-Za-z0-9_./-]+$/
const mediaUrl = (p) => (p && MEDIA_RE.test(p) ? MEDIA + p : null)
const uPath = (key) => { const k = String(key || ''); return shortOk(k) ? `/${k}/` : `/u/${k}` } // человек с ником: /<ник>/, без ника — /u/<id>
const SAFE_KEY = /^[A-Za-z0-9_.-]{1,64}$/

async function rpc(name, body) {
  for (let attempt = 1; ; attempt++) {
    const r = await fetch(API + name, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) })
    if (r.ok) return r.json()
    if (attempt >= 3) throw new Error(`${name}: ${r.status} ${(await r.text()).slice(0, 200)}`)
    await new Promise((res) => setTimeout(res, 1500 * attempt))
  }
}
// SEO_FIXTURES=<папка> — для проверки страниц справочника, гайдов и афиши без базы (только public_official_*)
const rpcOfficial = process.env.SEO_FIXTURES ? fixtureRpc(process.env.SEO_FIXTURES, rpc) : rpc

// ---------- Оболочка приложения ----------

const SHELL = readFileSync(join(ROOT, 'app/index.html'), 'utf8')

// Подвал «Популярные города» (из хабов) — известен после сводки официальных страниц; до того стоит метка
let FOOT = null
const OG_CTX = { ROOT, SITE, ogKeep: new Set(), ogMade: 0 }
const og = (spec) => ogImage(OG_CTX, spec)

// image — своя картинка (аватар, обложка); bigImage — картинка 1200×630 (наши OG-карточки)
function page({ title, description, path, image, bigImage, imageSize, jsonld, body, robots = 'index,follow', ogType = 'website', canonical, head: extra = [] }) {
  const url = SITE + path
  const big = bigImage || !image
  const [iw, ih] = imageSize && imageSize[0] > 0 && imageSize[1] > 0 ? imageSize.map((n) => Math.round(n)) : [1200, 630]
  // Приложение (app.js) — только тому, кто вошёл: гость и поисковик видят статическую страницу (scripts → assets/js/app-signed-in.js)
  let html = SHELL
    .replace(/<script type="module"[^>]*src="\/app\/assets\/app\.js"><\/script>/, '<script src="/assets/js/app-signed-in.js"></script>')
    // Подстановки — функцией: «$&», «$1» в тексте пользователя не должны срабатывать как шаблоны замены
    .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, () => `<meta name="description" content="${esc(description)}">`)
    .replace(/<meta name="robots" content="[^"]*">/, () => `<meta name="robots" content="${robots}">`)
  const head = [
    `<link rel="canonical" href="${esc(canonical ? SITE + canonical : url)}">`,
    `<meta property="og:site_name" content="Свои">`,
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(image || `${SITE}/assets/og.jpg`)}">`,
    big ? `<meta property="og:image:width" content="${iw}">\n  <meta property="og:image:height" content="${ih}">` : '',
    `<meta property="og:image:alt" content="${esc(title)}">`,
    `<meta property="og:locale" content="ru_RU">`,
    `<meta name="twitter:card" content="${big ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="twitter:image" content="${esc(image || `${SITE}/assets/og.jpg`)}">`,
    `<link rel="preconnect" href="${SUPA}">`,
    `<link rel="preconnect" href="${SUPA}" crossorigin>`,
    `<link rel="stylesheet" href="/assets/seo.css">`,
    ...extra,
    jsonld ? `<script type="application/ld+json">${json(jsonld)}</script>` : '',
  ].filter(Boolean).join('\n  ')
  html = html.replace('</head>', () => `  ${head}\n</head>`)
  html = html.replace('<div id="root"></div>', () => `<div id="root">${body}</div>`)
  return FOOT === null ? html : html.replace('<!--FOOT-CITIES-->', () => FOOT)
}

// Статическая страница без приложения (справочник, гайды, хабы): без app.js; соединение к базе — только если есть её картинки
function toStatic(html) {
  html = html.replace(/\s*<script type="module"[^>]*src="\/app\/assets\/app\.js"><\/script>/, '').replace(/\s*<script src="\/assets\/js\/app-signed-in\.js"><\/script>/, '')
    .replace(`\n  <link rel="preconnect" href="${SUPA}" crossorigin>`, '')
  if (!html.slice(html.indexOf('<body')).includes(SUPA)) html = html.replace(`\n  <link rel="preconnect" href="${SUPA}">`, '')
  return html
}
const staticPage = (opts) => toStatic(page({ ...opts, bigImage: !!opts.image }))

const avatar = (src, name, size) => (src
  ? `<img class="avatar" src="${esc(src)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px" loading="lazy">`
  : `<div class="avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${esc((name || '?').trim().charAt(0).toUpperCase())}</div>`)

function frame(inner) {
  return `<div class="pub"><header class="pub-top"><a href="/" class="pub-brand" aria-label="Свои — на главную"><img src="/assets/svoi-logo.png" alt="Свои" width="93" height="26"></a>`
    + `<nav class="pub-nav"><a href="/goroda/">Города</a><a href="/questions">Вопросы</a><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a></nav><span class="grow"></span>`
    + `<a href="/login" class="pub-btn">Войти</a><a href="/signup" class="pub-btn pub-btn-main">Регистрация</a></header>`
    + `<main class="pub-main">${inner}</main>`
    + `<footer class="pub-foot"><div><b>Свои</b> — русскоязычные в Европе помогают друг другу: вопросы, справочник, объявления, встречи и чаты городов.</div><!--FOOT-CITIES-->`
    + `<div class="pub-foot-links"><a href="/goroda/">Города</a><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a><a href="/get/">Скачать приложение</a><a href="/help/">Помощь</a><a href="/support/">Поддержка</a><a href="/privacy/">Конфиденциальность</a><a href="/terms/">Условия</a></div></footer></div>`
}

const join_ = (text) => `<div class="pub-join"><p>${esc(text)}</p><div class="pub-join-actions"><a href="/signup" class="pub-btn pub-btn-main">Зарегистрироваться</a><a href="/login" class="pub-btn">Войти</a></div></div>`

function author(p, note, size = 28) {
  if (!p) return ''
  const body = `${avatar(p.photo, p.name, size)}<span class="pub-author-name">${esc(p.name || 'Участник')}</span>`
  const who = p.public && (p.username || p.id) ? `<a href="${esc(uPath(p.username || p.id))}" class="pub-author-link">${body}</a>` : `<span class="pub-author-link">${body}</span>`
  return `<div class="pub-author">${who}${note ? `<span class="pub-note">${esc(note)}</span>` : ''}</div>`
}

const personLD = (p) => p && p.name ? { '@type': 'Person', name: p.name, ...(p.public && (p.username || p.id) ? { url: SITE + uPath(p.username || p.id) } : {}) } : undefined

// ---------- Вопрос ----------

const crumbsNav = (items) => `<nav class="seo-crumbs" aria-label="Навигация">${items.map(([t, h], i) => (i ? '<span aria-hidden="true">›</span>' : '') + (h ? `<a href="${esc(h)}">${esc(t)}</a>` : `<span>${esc(t)}</span>`)).join('')}</nav>`
const crumbsLD = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, ...(h ? { item: SITE + h } : {}) })) })

// hub — из хабов (scripts/hubs.mjs): крошки Страна › Город › Вопросы, ссылки на хабы, похожие вопросы
function questionPage(q, canonical, hub) {
  const path = qPath(q)
  const place = [q.city, q.country && country(q.country)].filter(Boolean).join(', ')
  const n = q.answers.length
  const where = hub?.cityName ? inCity(hub.cityName) : hub?.country ? hub.country.loc : q.city ? inCity(q.city) : 'в Европе'
  const title = /^вопрос/i.test(q.title) ? `${q.title} — ответы русскоязычных ${where}` : `Вопрос: ${q.title} — ответы русскоязычных ${where}`
  const tail = ` — ${n ? `${n} ${plural(n, 'ответ', 'ответа', 'ответов')} своих` : 'ответы своих'} ${where}.` // город в конце — описания шаблонных вопросов не совпадают
  const description = q.body ? `${short(q.body, 158 - tail.length)}${tail}` : short(`${q.title}${tail}`, 158)
  const crumbs = hub?.crumbs || [['Вопросы', '/questions']]
  const answers = q.answers.map((a) => `<div class="${a.is_best ? 'pub-answer best' : 'pub-answer'}" id="a-${esc(a.id)}">`
    + `${a.is_best ? '<div class="pub-best">✓ Лучший ответ</div>' : ''}${author(a.author, date(a.created_at), 24)}`
    + `<p class="pub-body">${esc(a.body)}</p>${a.thanks_count > 0 ? `<div class="pub-muted small">Спасибо: ${a.thanks_count}</div>` : ''}</div>`).join('')
  const similar = (hub?.similar || []).map((o) => `<a href="${esc(o.path)}" class="seo-item"><div class="seo-item-t">${esc(o.title)}</div>`
    + `<div class="seo-item-s">${esc([o.city, `${o.answers_count} ${plural(o.answers_count, 'ответ', 'ответа', 'ответов')}`].filter(Boolean).join(' · '))}</div></a>`).join('')
  const hubLinks = [
    hub?.city && `<a href="${esc(hub.city.path)}"><b>Русские ${esc(hub.city.loc)}</b><span>Вопросы, специалисты${hub.city.events.length ? ', афиша' : ''}</span></a>`,
    hub?.country && `<a href="${esc(hub.country.path)}"><b>Русские ${esc(hub.country.loc)}</b><span>Города, гайды, справочник</span></a>`,
    hub?.country?.voprosyPath && `<a href="${esc(hub.country.voprosyPath)}"><b>Все вопросы ${esc(hub.country.loc)}</b><span>${hub.country.questions.length} ${plural(hub.country.questions.length, 'вопрос', 'вопроса', 'вопросов')}</span></a>`,
  ].filter(Boolean)
  const body = frame(`<article class="pub-question">${crumbsNav(crumbs)}<div class="pub-tags">${place ? `<span class="pub-tag">${esc(place)}</span>` : ''}${q.is_closed ? '<span class="pub-tag">Закрыт</span>' : ''}</div>`
    + `<h1>${esc(q.title)}</h1>${q.body ? `<p class="pub-body">${esc(q.body)}</p>` : ''}`
    + `${q.photos?.length ? `<div class="pub-photos">${q.photos.slice(0, 6).map((s) => `<img src="${esc(s)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : ''}`
    + author(q.author, date(q.created_at))
    + `<h2 class="pub-h2">${n ? `${n} ${plural(n, 'ответ', 'ответа', 'ответов')}` : 'Ответы'}</h2>`
    + (n ? `<div class="pub-answers">${answers}</div>` : '<p class="pub-muted">Пока никто не ответил. Знаете ответ — помогите, это быстро.</p>')
    + `<div class="pub-join"><p>Знаете ответ или похожая ситуация? Ответьте или задайте свой вопрос — нужен вход в «Свои», это бесплатно. После входа вернём на этот вопрос.</p>`
    + `<div class="pub-join-actions"><a href="/login" class="pub-btn pub-btn-main">Ответить</a><a href="/signup" class="pub-btn">Зарегистрироваться</a><a href="/get/" class="pub-btn">Открыть в приложении</a></div></div>`
    + (similar ? `<h2 class="seo-h2">Похожие вопросы</h2><div class="seo-list">${similar}</div>` : '')
    + (hubLinks.length ? `<div class="seo-hubs">${hubLinks.join('')}</div>` : '') + '</article>')
  const toAnswer = (a) => ({ '@type': 'Answer', text: a.body, dateCreated: a.created_at, upvoteCount: a.thanks_count || 0, url: `${SITE}${path}#a-${a.id}`, author: personLD(a.author) || { '@type': 'Person', name: 'Участник' } })
  const best = q.answers.find((a) => a.is_best)
  const graph = [crumbsLD(crumbs)]
  if (n) {
    graph.unshift({
      '@type': 'QAPage', url: SITE + path, inLanguage: 'ru',
      mainEntity: {
        '@type': 'Question', name: q.title, text: q.body || q.title, answerCount: n, dateCreated: q.created_at,
        author: personLD(q.author) || { '@type': 'Person', name: 'Участник' },
        ...(best ? { acceptedAnswer: toAnswer(best) } : {}),
        ...(q.answers.some((a) => !a.is_best) ? { suggestedAnswer: q.answers.filter((a) => !a.is_best).slice(0, 20).map(toAnswer) } : {}),
      },
    })
  }
  const image = canonical ? null : og({ label: hub?.cityName ? `Вопрос · ${hub.cityName}` : hub?.country ? `Вопрос · ${hub.country.name}` : 'Вопрос', title: q.title, sub: `Ответы русскоязычных ${where}` })
  return { path, og: image ? image.slice(SITE.length + 1) : null, html: page({ title, description, path, image: image || undefined, bigImage: !!image, jsonld: canonical ? null : { '@context': 'https://schema.org', '@graph': graph }, body, ogType: 'article', canonical }) }
}

// ---------- Человек ----------

const LINKS = [['telegram', 'Telegram', (v) => `https://t.me/${v.replace(/^@/, '')}`], ['instagram', 'Instagram', (v) => `https://instagram.com/${v.replace(/^@/, '')}`],
  ['tiktok', 'TikTok', (v) => `https://www.tiktok.com/@${v.replace(/^@/, '')}`], ['youtube', 'YouTube', (v) => (/^https?:/.test(v) ? v : `https://youtube.com/@${v.replace(/^@/, '')}`)],
  ['facebook', 'Facebook', (v) => (/^https?:/.test(v) ? v : `https://facebook.com/${v}`)], ['vk', 'VK', (v) => (/^https?:/.test(v) ? v : `https://vk.com/${v}`)],
  ['website', 'Сайт', (v) => (/^https?:/.test(v) ? v : `https://${v}`)]]

function profilePage(p, key) {
  const path = uPath(key)
  // Город и страну человека на странице не показываем: public_profile не учитывает «скрыть местоположение»
  const place = ''
  const links = LINKS.filter(([k]) => typeof p.links?.[k] === 'string' && p.links[k].trim()).map(([k, t, url]) => [t, url(p.links[k].trim())])
  const posts = p.posts.map((x) => {
    const m = x.media?.[0]
    const cover = x.kind === 'video' ? m?.thumb : m?.path
    // Каждая публикация — своя страница /<ник>/<id>/ (или /p/<id>/)
    return `<a href="${esc(SHARE.pPath({ id: x.id, username: p.username }))}" class="pub-cell" title="${esc(short(x.caption, 120))}">${cover && MEDIA_RE.test(cover) ? `<img src="${esc(MEDIA + cover)}" alt="${esc(short(x.caption, 120))}" loading="lazy">` : `<span>${esc(short(x.caption, 140) || 'Публикация')}</span>`}${x.kind === 'video' ? '<span class="pub-cell-mark">▶</span>' : ''}</a>`
  }).join('')
  const channels = p.channels.map((c) => `<a href="${esc(cPath(c))}" class="pub-row">${avatar(c.photo_path ? MEDIA + c.photo_path : null, c.title, 40)}<div class="grow"><div class="pub-row-title">${esc(c.title)}</div><div class="pub-muted">${c.subscribers_count} ${plural(c.subscribers_count, 'подписчик', 'подписчика', 'подписчиков')}</div></div></a>`).join('')
  const body = frame(`<article class="pub-profile">${p.cover_url ? `<div class="pub-cover"><img src="${esc(p.cover_url)}" alt=""></div>` : ''}`
    + `<div class="pub-head">${avatar(p.photo, p.name, 88)}<div class="pub-head-text"><h1>${esc(p.name)}</h1>${p.username ? `<div class="pub-muted">@${esc(p.username)}</div>` : ''}${place ? `<div class="pub-muted">${esc(place)}</div>` : ''}</div></div>`
    + `<div class="pub-stats"><span><b>${p.posts_count}</b> ${plural(p.posts_count, 'публикация', 'публикации', 'публикаций')}</span><span><b>${p.friends_count}</b> ${plural(p.friends_count, 'друг', 'друга', 'друзей')}</span><span><b>${p.followers_count}</b> ${plural(p.followers_count, 'подписчик', 'подписчика', 'подписчиков')}</span></div>`
    + `${p.about ? `<p class="pub-about">${esc(p.about)}</p>` : ''}`
    + `${links.length ? `<div class="pub-links">${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow ugc">${esc(t)}</a>`).join('')}</div>` : ''}`
    + join_(`Чтобы написать ${p.name} или добавить в друзья, войдите в «Свои».`)
    + `<span hidden data-pv="${esc(p.id)}"></span><script src="/assets/js/pv.js" defer></script>`
    + `${channels ? `<section><h2 class="pub-h2">Каналы</h2><div class="pub-list">${channels}</div></section>` : ''}`
    + `<section><h2 class="pub-h2">Публикации</h2>${posts ? `<div class="pub-grid">${posts}</div>` : '<p class="pub-muted">Публикаций пока нет.</p>'}</section></article>`)
  const description = short(p.about) || `${p.name} в «Своих»${place ? ` · ${place}` : ''}. Русскоязычные в Европе.`
  const jsonld = {
    '@context': 'https://schema.org', '@type': 'ProfilePage', dateCreated: p.created_at, dateModified: p.updated_at || p.created_at,
    mainEntity: {
      '@type': 'Person', name: p.name, identifier: p.id, ...(p.username ? { alternateName: `@${p.username}` } : {}),
      ...(p.photo ? { image: p.photo } : {}), ...(p.about ? { description: short(p.about, 300) } : {}),
      ...(links.length ? { sameAs: links.map(([, u]) => u) } : {}),
      interactionStatistic: [{ '@type': 'InteractionCounter', interactionType: 'https://schema.org/FollowAction', userInteractionCount: p.followers_count }],
    },
  }
  return { path, html: page({ title: `${p.name}${p.username ? ` (@${p.username})` : ''} — Свои`, description, path, image: p.photo, jsonld, body, ogType: 'profile' }) }
}

// ---------- Канал ----------

function postMediaHtml(x, { full = false } = {}) {
  const m = Array.isArray(x.media) ? x.media[0] : null
  if (!m) return ''
  if (x.kind === 'audio') {
    const src = mediaUrl(m.path)
    if (!src) return ''
    const d = Math.round(Number(m.duration) || 0)
    return `<div class="pub-audio" style="display:flex;align-items:center;gap:10px;margin:4px 0 8px"><audio controls preload="none" src="${esc(src)}" style="flex:1;max-width:460px"></audio>${d ? `<span class="pub-muted small">${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}</span>` : ''}</div>`
  }
  if (x.kind === 'video') {
    const src = mediaUrl(m.path), poster = mediaUrl(m.thumb)
    if (full && src) return `<video controls preload="none" playsinline${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(src)}" style="width:100%;max-height:640px;border-radius:14px;background:#000"></video>`
    return poster ? `<img src="${esc(poster)}" alt="" loading="lazy">` : ''
  }
  const src = mediaUrl(m.path)
  return src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''
}
const postCover = (x) => { const m = Array.isArray(x.media) ? x.media[0] : null; return m ? mediaUrl(x.kind === 'video' ? m.thumb : x.kind === 'audio' ? null : m.path) : null }
const postHeadline = (body, fallback) => short(String(body || '').trim().split('\n')[0] || fallback, 110)
const linkBox = (url) => `<div class="pub-muted small" style="margin:6px 0 2px">Ссылка: <a href="${esc(url)}">${esc(url.replace('https://', '').replace(/\/$/, ''))}</a></div>`

function channelPage(c) {
  const path = cPath(c)
  const posts = c.posts.map((x) => {
    const href = c.handle ? cpPath(c.handle, x.id) : null
    const inner = `${postMediaHtml(x)}${x.body ? `<p class="pub-body">${esc(short(x.body, 600))}</p>` : ''}`
    const when = esc(date(x.created_at))
    // Голосовое — не ссылкой целиком, иначе нажатие на плеер откроет страницу поста
    if (href && x.kind !== 'audio') return `<a href="${esc(href)}" class="pub-post">${inner}<div class="pub-muted small">${when}</div></a>`
    return `<div class="pub-post">${inner}<div class="pub-muted small">${href ? `<a href="${esc(href)}">${when}</a>` : when}</div></div>`
  }).join('')
  const body = frame(`<article class="pub-channel"><div class="pub-head">${avatar(mediaUrl(c.photo_path), c.title, 72)}<div class="pub-head-text"><h1>${esc(c.title)}</h1>`
    + `<div class="pub-muted">${c.subscribers_count} ${plural(c.subscribers_count, 'подписчик', 'подписчика', 'подписчиков')} · ${c.posts_count} ${plural(c.posts_count, 'публикация', 'публикации', 'публикаций')}</div></div></div>`
    + (c.handle ? linkBox(SITE + path) : '')
    + `${c.description ? `<p class="pub-about">${esc(c.description)}</p>` : ''}${author(c.owner, 'автор канала')}`
    + `<div class="pub-join"><p>Подпишитесь на канал в приложении «Свои» — новые публикации будут приходить сразу.</p><div class="pub-join-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a><a href="/signup" class="pub-btn">Зарегистрироваться</a></div></div>`
    + `<h2 class="pub-h2">Публикации</h2>${posts ? `<div class="pub-feed">${posts}</div>` : '<p class="pub-muted">Публикаций пока нет.</p>'}</article>`)
  const jsonld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.title, description: short(c.description, 300), dateCreated: c.created_at, url: SITE + path,
    ...(c.posts.length ? { hasPart: c.posts.slice(0, 10).filter(() => c.handle).map((x) => ({ '@type': c.official ? 'NewsArticle' : 'SocialMediaPosting', headline: postHeadline(x.body, c.title), url: SITE + cpPath(c.handle, x.id), datePublished: x.created_at })) } : {}) }
  return { path, html: page({ title: `${c.title} — канал в «Своих»`, description: short(c.description) || `Канал «${c.title}» в «Своих»`, path, image: mediaUrl(c.photo_path), jsonld, body }) }
}

// ---------- Пост канала ----------

function channelPostPage(d, canonical) {
  const c = d.channel
  const path = cpPath(c.handle, d.id)
  const text = String(d.body || '').trim()
  const lines = text.split('\n')
  const kindName = { audio: 'Голосовое сообщение', video: 'Видео', photo: 'Фото' }[d.kind] || 'Публикация'
  const headline = postHeadline(text, `${kindName} в канале «${c.title}»`)
  const cut = lines[0].trim().length > 110 // длинная первая строка: заголовок обрезан — текст показываем целиком
  const bodyText = cut ? text : lines.slice(1).join('\n').trim()
  const rest = lines.slice(1).join(' ').trim()
  const description = short(rest || d.body, 160) || `Публикация канала «${c.title}» в «Своих»`
  const image = postCover(d)
  const isNews = !!c.official
  const ORG = { '@type': 'Organization', name: 'Свои', url: SITE, logo: { '@type': 'ImageObject', url: `${SITE}/assets/pwa/icon-512.png` } }
  const m = Array.isArray(d.media) ? d.media[0] : null
  const audioLd = d.kind === 'audio' && m && mediaUrl(m.path)
    ? { audio: { '@type': 'AudioObject', contentUrl: mediaUrl(m.path), encodingFormat: m.mime || 'audio/mp4', ...(m.duration ? { duration: `PT${Math.round(Number(m.duration))}S` } : {}) } } : {}
  const videoLd = d.kind === 'video' && m && mediaUrl(m.path)
    ? { video: { '@type': 'VideoObject', name: headline, description, contentUrl: mediaUrl(m.path), uploadDate: d.created_at, ...(mediaUrl(m.thumb) ? { thumbnailUrl: mediaUrl(m.thumb) } : {}) } } : {}
  const crumbs = [['Каналы', null], [c.title, cPath(c)], [headline, path]]
  const jsonld = { '@context': 'https://schema.org', '@graph': [
    { '@type': isNews ? 'NewsArticle' : 'SocialMediaPosting', headline, ...(isNews ? {} : { articleBody: short(d.body, 2000) }),
      description, datePublished: d.created_at, dateModified: d.edited_at || d.created_at, mainEntityOfPage: SITE + (canonical || path), url: SITE + path,
      ...(image ? { image: [image] } : {}),
      author: isNews ? ORG : (c.owner && c.owner.public ? { '@type': 'Person', name: c.owner.name, url: SITE + uPath(c.owner.username || c.owner.id) } : { '@type': 'Organization', name: c.title, url: SITE + cPath(c) }),
      publisher: ORG, isPartOf: { '@type': 'CollectionPage', name: c.title, url: SITE + cPath(c) }, inLanguage: 'ru', ...audioLd, ...videoLd },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, ...(h ? { item: SITE + h } : {}) })) },
  ] }
  const more = (d.more || []).map((x) => `<a href="${esc(cpPath(c.handle, x.id))}" class="pub-qrow"><div class="pub-row-title">${esc(postHeadline(x.body, c.title))}</div><div class="pub-muted small">${esc(date(x.created_at))}</div></a>`).join('')
  const body = frame(`<article class="pub-channel"><a href="${esc(cPath(c))}" class="pub-head" style="text-decoration:none">${avatar(mediaUrl(c.photo_path), c.title, 48)}<div class="pub-head-text"><div class="pub-row-title">${esc(c.title)}</div>`
    + `<div class="pub-muted small">${c.subscribers_count} ${plural(c.subscribers_count, 'подписчик', 'подписчика', 'подписчиков')}</div></div></a>`
    + `<div class="pub-post" style="margin-top:14px">${postMediaHtml(d, { full: true })}`
    + `<h1 class="pub-h1" style="font-size:22px;margin:10px 0 4px">${esc(headline)}</h1>`
    + `${bodyText ? `<p class="pub-body">${esc(bodyText)}</p>` : ''}`
    + `<div class="pub-muted small">${esc(date(d.created_at))}${d.views_count ? ` · ${d.views_count} ${plural(d.views_count, 'просмотр', 'просмотра', 'просмотров')}` : ''}</div></div>`
    + linkBox(SITE + path)
    + `<div class="pub-join"><p>Читайте канал «${esc(c.title)}» в приложении «Свои» — новые публикации будут приходить сразу.</p><div class="pub-join-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a><a href="${esc(cPath(c))}" class="pub-btn">Все публикации</a></div></div>`
    + (more ? `<h2 class="pub-h2">Ещё в канале</h2><div class="pub-list">${more}</div>` : '') + '</article>')
  // Видео: og:video (Telegram и Facebook могут показать плеер), картинка превью — обложка видео
  const vsrc = d.kind === 'video' && m ? mediaUrl(m.path) : null
  const vsize = m && Number(m.width) > 0 && Number(m.height) > 0 ? [Number(m.width), Number(m.height)] : null
  const head = vsrc ? [`<meta property="og:video" content="${esc(vsrc)}">`, `<meta property="og:video:secure_url" content="${esc(vsrc)}">`, '<meta property="og:video:type" content="video/mp4">',
    ...(vsize ? [`<meta property="og:video:width" content="${Math.round(vsize[0])}">`, `<meta property="og:video:height" content="${Math.round(vsize[1])}">`] : [])] : []
  return { path, html: page({ title: `${headline} — ${c.title}`, description, path, image, bigImage: !!(image && vsize), imageSize: vsize, jsonld, body, ogType: d.kind === 'video' ? 'video.other' : 'article', canonical, head }) }
}

// Заголовок, описание и теги превью (og:, twitter:) готовой страницы — для заглушек-переходов
const META_RE = /<meta (?:property="og:[a-z_:]+"|name="twitter:[a-z_:]+") content="[^"]*">/g
function metaOf(to) {
  const f = join(ROOT, fileOf(to))
  if (!existsSync(f)) return null
  const head = readFileSync(f, 'utf8').split('</head>')[0]
  const title = head.match(/<title>([^<]*)<\/title>/)?.[1]
  return title ? { title, description: head.match(/<meta name="description" content="([^"]*)">/)?.[1] || '', tags: (head.match(META_RE) || []).filter((t) => !t.includes('property="og:url"')) } : null
}

// Заглушка на другом адресе (старый адрес, /events/<id> официальной афиши…): сразу ведёт на страницу to
// (на GitHub Pages нет серверных 301). Мессенджеры и соцсети не выполняют JS — поэтому в заглушке те же
// заголовок и теги превью, что у страницы to: ссылка в WhatsApp или Telegram показывает нормальную карточку.
function redirectStub(to) {
  const url = SITE + to
  const m = metaOf(to)
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${m ? m.title : 'Свои'}</title>`
    + (m?.description ? `<meta name="description" content="${m.description}">` : '') + '<meta name="robots" content="noindex,follow">'
    + `<link rel="canonical" href="${esc(url)}">${m ? `<meta property="og:url" content="${esc(url)}">${m.tags.join('')}` : ''}`
    + `<meta http-equiv="refresh" content="0; url=${esc(to)}">`
    + `<script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script></head>`
    + `<body><p><a href="${esc(to)}">${m ? `${m.title}: ` : 'Страница переехала: '}${esc(url)}</a></p></body></html>\n`
}

// Страницы публикаций людей, объявлений, встреч, мест и историй (scripts/share-pages.mjs)
const SHARE = sharePages({ SITE, esc, short, date, plural, inCity, TZ, og: (spec) => og(spec), page, frame, avatar, author, crumbsNav, crumbsLD, linkBox, mediaUrl, postHeadline, uPath, shortOk, eventStatus, eventEnd, officialOrganizer })

// ---------- Список вопросов ----------

function questionsPage(list, model) {
  const rows = list.map((q) => `<a href="${esc(qPath(q))}" class="pub-qrow"><div class="pub-row-title">${esc(q.title)}</div>${q.body ? `<div class="pub-muted">${esc(short(q.body, 140))}</div>` : ''}`
    + `<div class="pub-muted small">${esc([q.city, `${q.answers_count} ${plural(q.answers_count, 'ответ', 'ответа', 'ответов')}`, date(q.created_at)].filter(Boolean).join(' · '))}</div></a>`).join('')
  const chips = (model?.list || []).filter((c) => c.voprosyPath).map((c) => `<a href="${esc(c.voprosyPath)}">${esc(c.name)} <b>${c.questions.length}</b></a>`).join('')
  const body = frame(`<h1 class="pub-h1">Вопросы своих</h1><p class="pub-muted">Документы, жильё, работа, врачи и переезд — отвечают те, кто уже прошёл через это.</p>`
    + (chips ? `<div class="seo-chips">${chips}</div>` : '')
    + (rows ? `<div class="pub-list">${rows}</div>` : '<p class="pub-muted">Вопросов пока нет.</p>') + join_('Задайте свой вопрос — свои в вашем городе подскажут.'))
  return page({
    title: 'Вопросы русскоязычных в Европе — Свои',
    description: 'Документы, жильё, работа, врачи, школы и переезд: ответы своих, кто уже прошёл через это в Италии, Германии, Испании и других странах.',
    path: '/questions', body, image: og({ label: 'Вопросы', title: 'Вопросы русскоязычных в Европе', sub: 'Ответы своих — тех, кто уже прошёл через это' }) || undefined,
    jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Вопросы своих', url: `${SITE}/questions`, inLanguage: 'ru',
      mainEntity: { '@type': 'ItemList', numberOfItems: list.length, itemListElement: list.slice(0, 50).map((q, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + qPath(q), name: q.title })) } },
    crumbsLD([['Вопросы', null]])] },
  })
}

// ---------- Оболочки разделов и 404 ----------

// 404: для адресов приложения (/chats/…, /u/…) и коротких ссылок /<имя>, ещё не попавших в пререндер, notfound.js подгружает приложение;
// для остальных — статическая страница «не найдено» со ссылками на города и разделы (без JS приложения)
function notFoundPage(hubs) {
  const popular = (hubs?.popular || []).slice(0, 12)
  const inner = '<div class="seo-404"><h1>Страница не найдена</h1>'
    + '<p class="seo-lead">Возможно, ссылка устарела или в адресе опечатка. Найдите нужное через поиск или начните с города.</p>'
    + '<form class="seo-search" action="/poisk/" method="get" role="search"><input type="search" name="q" placeholder="Город, вопрос или специалист" aria-label="Поиск по сайту"><button class="pub-btn pub-btn-main" type="submit">Найти</button></form>'
    + (popular.length ? `<h2 class="seo-h2">Города</h2><div class="seo-chips">${popular.map((c) => `<a href="${esc(c.path)}">${esc(c.name)}</a>`).join('')}<a href="/goroda/">Все города</a></div>` : '')
    + '<h2 class="seo-h2">Разделы</h2><div class="seo-chips"><a href="/goroda/">Города</a><a href="/questions">Вопросы</a><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a><a href="/afisha/">Афиша</a><a href="/help/">Помощь</a><a href="/">Главная</a></div></div>'
  // GitHub Pages отдаёт этот файл со статусом 404 на любой неизвестный адрес — в том числе на свежую публикацию,
  // которая ещё не попала в пререндер (раз в 30 минут). Мессенджеры не выполняют JS и берут превью отсюда —
  // поэтому заголовок и превью общие («Свои — русскоязычные в Европе»), а «Страница не найдена» ставит notfound.js,
  // только когда адрес действительно не нашёлся.
  // Статическое «не найдено» помечено seo-nf: пока грузится приложение, прячем только его (гостевые страницы приложения — тоже .pub, их не трогаем)
  let html = page({ title: 'Свои — русскоязычные в Европе', description: 'Вопросы, справочник, объявления, встречи и чаты городов: русскоязычные в Европе помогают друг другу. Откройте ссылку в «Своих».', path: '/404', robots: 'noindex', body: frame(inner).replace('<div class="pub">', '<div class="pub seo-nf">') })
  html = html.replace(/\s*<link rel="canonical"[^>]*>/, '').replace(/\s*<meta property="og:url"[^>]*>/, '').replace(/\s*<script src="\/assets\/js\/app-signed-in\.js"><\/script>/, '')
  return html.replace('<meta name="robots" content="noindex">', '<meta name="robots" content="noindex">\n  <script src="/assets/js/notfound.js"></script>\n  <style>.is-app #root>.seo-nf{display:none}</style>')
}

function readHubsJson() { try { return JSON.parse(readFileSync(join(ROOT, 'assets/hubs.json'), 'utf8')) } catch { return null } }

function buildShells() {
  for (const s of SECTIONS) write(`${s}.html`, SHELL)
  write('404.html', notFoundPage(readHubsJson()))
  console.log(`оболочки: ${SECTIONS.length} разделов и 404`)
}

// ---------- Пререндер ----------

async function listAll(kind) {
  const out = []
  for (let offset = 0; offset < 100000; offset += 1000) {
    const page_ = await rpc('public_sitemap', { p_kind: kind, p_offset: offset, p_limit: 1000 })
    out.push(...page_)
    if (page_.length < 1000) break
  }
  return out
}

// Удаляет из каталога всё, чего нет в keep. Ключ файла: c/x.html → /c/x, c/x/index.html → /c/x/
function cleanDir(dir, keep) {
  if (!existsSync(join(ROOT, dir))) return 0
  let removed = 0
  const walk = (rel) => {
    for (const f of readdirSync(join(ROOT, rel), { withFileTypes: true })) {
      const r = `${rel}/${f.name}`
      if (f.isDirectory()) {
        walk(r)
        if (!readdirSync(join(ROOT, r)).length) rmSync(join(ROOT, r), { recursive: true, force: true })
        continue
      }
      const key = f.name === 'index.html' ? `/${rel}/` : `/${r.replace(/\.html$/, '')}`
      if (!keep.has(key)) { rmSync(join(ROOT, r), { force: true }); removed++ }
    }
  }
  walk(dir)
  return removed
}

// Все вопросы (публичная лента; автор со скрытым местоположением приходит без города и страны)
async function listQuestions() {
  const out = []
  let before = null
  for (let i = 0; i < 500; i++) {
    const part = await rpc('public_questions', { p_limit: 100, p_before: before, p_country: null })
    out.push(...part)
    if (part.length < 100) break
    before = part[part.length - 1].created_at
  }
  return out
}

const sha = (v) => createHash('sha1').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, 12)

// Подвал «Популярные города»
const footHtml = (model) => (model.popular.length
  ? `<div class="pub-foot-cities"><b>Русские в городах:</b> ${model.popular.map((ct) => `<a href="${esc(ct.path)}">${esc(ct.name)}</a>`).join('')}<a href="/goroda/">Все города</a></div>`
  : '')

// Метки в официальных страницах: ссылки на хабы ставим, когда хабы уже известны
function hubMarks(html, model) {
  return html.replace('<!--FOOT-CITIES-->', () => FOOT || '')
    .replace(/<!--HUB:([A-Z]{2})\|([^>]*?)-->/g, (_, cc, name) => {
      const ct = model?.countries.get(cc)?.cities.get(name)
      return ct?.hub ? `<p class="seo-hub"><a href="${esc(ct.path)}">Русские ${esc(ct.loc)}: вопросы, специалисты${ct.events.length ? ', афиша' : ''} →</a></p>` : ''
    })
    .replace(/<!--HUBC:([A-Z]{2})-->/g, (_, cc) => { const c = model?.countries.get(cc); return c ? `<p class="seo-hub"><a href="${esc(c.path)}">Русские ${esc(c.loc)}: города, вопросы, справочник →</a></p>` : '' })
    .replace(/<!--HUBCHIP:([A-Z]{2})-->/g, (_, cc) => { const c = model?.countries.get(cc); return c ? `<a href="${esc(c.path)}">Русские ${esc(c.loc)}</a>` : '' })
}

// Индекс поиска по сайту (/poisk/): [заголовок, адрес, подпись, тип]
function searchIndex(model, index, questionsAll) {
  const out = []
  const seen = new Set()
  const add = (t, u, sub, k) => { if (!u || seen.has(u)) return; seen.add(u); out.push([t, u, sub || '', k]) }
  for (const c of model.list) {
    add(`Русские ${c.loc}`, c.path, `${c.name}: города, вопросы, гайды`, 'Страна')
    for (const ct of c.hubCities) add(`Русские ${ct.loc}`, ct.path, `${ct.name}, ${c.name}`, 'Город')
  }
  for (const q of questionsAll) { const m = model.meta.get(q.id); add(q.title, m?.path || qPath(q), [m?.city, m?.cc && country(m.cc)].filter(Boolean).join(', '), 'Вопрос') }
  for (const a of index?.articles || []) add(a.title, a.path, `${country(a.cc)} · ${a.topicLabel}`, 'Гайд')
  const cats = new Map()
  for (const p of index?.places || []) if (!cats.has(p.catPath)) cats.set(p.catPath, p)
  for (const [path, p] of cats) add(`${index.cats[p.cat][2]} ${inCity(p.city)}`, path, `${p.city}, ${country(p.cc)}`, 'Справочник')
  for (const p of index?.places || []) add(p.name, p.path, [p.specialty, p.city].filter(Boolean).join(' · '), 'Специалист')
  const soon = Date.now() - 2 * 3600 * 1000
  for (const e of index?.events || []) if (Date.parse(e.starts_at) >= soon) add(e.title, e.path, `${e.when} · ${e.city}`, 'Афиша')
  return out
}

function searchPage() {
  const body = frame('<div class="seo-poisk"><h1>Поиск по «Своим»</h1>'
    + '<form class="seo-search" action="/poisk/" method="get" role="search"><input type="search" name="q" id="poisk-q" placeholder="Например: стоматолог Милан, NIE Валенсия" aria-label="Поиск по сайту" autocomplete="off"><button class="pub-btn pub-btn-main" type="submit">Найти</button></form>'
    + '<p class="seo-sub" id="poisk-status">Города, вопросы, гайды и русскоязычные специалисты.</p><div class="seo-list" id="poisk-results"></div>'
    + '<div class="seo-chips"><a href="/goroda/">Города</a><a href="/questions">Вопросы</a><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a><a href="/afisha/">Афиша</a></div></div>')
  return staticPage({ title: 'Поиск — Свои', description: 'Поиск по городам, вопросам, гайдам и справочнику русскоязычных специалистов «Свои».', path: '/poisk/', robots: 'noindex,follow', body,
    head: ['<script src="/assets/js/poisk.js" defer></script>'] })
}

// Карта сайта: индекс /sitemap.xml и карты по типам /sitemap-<тип>.xml (в корне — так их адреса покрывают весь сайт)
function writeSitemaps(groups) {
  const xmlUrl = (u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${String(u.lastmod).slice(0, 10)}</lastmod>${u.priority ? `<priority>${u.priority}</priority>` : ''}</url>`
  const index = []
  const counts = {}
  for (const [name, urls] of Object.entries(groups)) {
    const file = `sitemap-${name}.xml`
    if (!urls.length) { if (existsSync(join(ROOT, file))) rmSync(join(ROOT, file)); continue }
    write(file, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(xmlUrl).join('\n')}\n</urlset>\n`)
    const last = urls.map((u) => String(u.lastmod)).sort().pop()
    index.push(`  <sitemap><loc>${SITE}/${file}</loc><lastmod>${new Date(last).toISOString().replace(/\.\d{3}Z$/, '+00:00')}</lastmod></sitemap>`)
    counts[name] = urls.length
  }
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${index.join('\n')}\n</sitemapindex>\n`)
  return counts
}

async function prerender() {
  const shellHash = createHash('sha1').update(SHELL).digest('hex').slice(0, 12)
  let state = { version: 0, shell: '', items: {} }
  try { state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { /* первый запуск */ }
  const versionFull = args.has('--full') || state.version !== RENDER_VERSION
  const ogOn = await initOg(ROOT)
  if (!ogOn) console.log('OG-картинки: @resvg/resvg-js не установлен — страницы берут общую картинку')

  // Списки: каналы, люди, все вопросы. Имена официальных аккаунтов «Свои · <город>» — для хабов
  const channelList = await listAll('channels')
  const handleOf = new Map(channelList.filter((c) => c.handle).map((c) => [c.id, c.handle]))
  for (const [id, h] of handleOf) HANDLES.set(id, h)
  const peopleList = await listAll('people')
  // Корень сайта: всё, что лежит в нём и создано не нами (state.names — папки имён прошлой сборки), плюс разделы приложения
  const prevNames = new Set(state.names || [])
  for (const f of readdirSync(ROOT, { withFileTypes: true })) {
    const n = (f.isDirectory() ? f.name : f.name.replace(/\.html$/, '')).toLowerCase()
    if (!prevNames.has(n)) TOP_TAKEN.add(n)
  }
  for (const s of [...SECTIONS, 'c', 'u', 'q', 'p', 's', 'b', 'i', 'go', 'get', 'app', 'og', 'assets', 'data', 'poisk', 'goroda', 'questions', 'channels', 'people', 'bots', 'admin']) TOP_TAKEN.add(s)
  const names = [...new Set([...handleOf.values(), ...peopleList.map((x) => x.key).filter((k) => !UUID_RE.test(k))])]
  for (let i = 0; i < names.length; i += 500) for (const n of await rpc('short_names_reserved', { p_names: names.slice(i, i + 500) }) || []) NAMES_RESERVED.add(n)
  const channelHref = (id) => (handleOf.has(id) ? cPath({ id, handle: handleOf.get(id) }) : null)
  const questionsAll = await listQuestions()
  const profileCache = new Map()
  const officialProfiles = []
  for (const x of peopleList) {
    if (!/^svoi\./.test(x.key) || !SAFE_KEY.test(x.key)) continue
    const prev = state.items?.[`people:${x.key}`]
    if (prev?.name && prev.at === x.at && !versionFull) { officialProfiles.push({ key: x.key, name: prev.name }); continue }
    const d = await rpc('public_profile', { p_key: x.key })
    if (!d) continue
    profileCache.set(x.key, d)
    officialProfiles.push({ key: x.key, name: d.name })
  }

  // Официальный контент «Свои»: справочник, гайды, афиша, помощь. По их сводке строим модель хабов —
  // она нужна и самим официальным страницам (ссылки на хабы, подвал с городами), и вопросам (крошки, похожие).
  // Если база не ответила — сборка падает целиком, ничего не коммитим; следующая попытка — через 30 минут.
  let model = null
  let officialIndex = null
  const official = await buildOfficial({ SITE, ROOT, rpc: rpcOfficial, write, page, esc, short, json, date, plural, country, slugify, channelHref,
    prevState: versionFull ? {} : state.official, og: ogOn ? og : null, toStatic,
    onIndex: (index) => {
      officialIndex = index
      model = buildHubModel({ index, questions: questionsAll, profiles: officialProfiles, channels: channelList, slugify, country, inCity, userPath: uPath, channelPath: cPath })
      FOOT = footHtml(model)
    },
    transform: (html) => hubMarks(html, model) })
  const canonOf = (id) => official.canonicalFor.get(id) || null

  // Подвал вошёл во все страницы: сменился список популярных городов — пересобираем всё
  const pageHash = sha(`${shellHash}|${FOOT}|og:${ogOn}`)
  const full = versionFull || state.shell !== pageHash
  const items = full ? {} : (state.items || {})
  const next = {}
  const keep = new Set()
  const groups = { static: [], hubs: [], questions: [], spravochnik: [], guides: [], afisha: [], help: [], channels: [], posts: [], people: [] }
  let built = 0, gone = 0

  const titleOfHandle = new Map(channelList.filter((c) => c.handle).map((c) => [c.handle, c.title]))
  const hubOf = (id) => model.forQuestion(id)
  const hubKey = (h) => (h ? sha([h.crumbs, h.cityName, h.city?.path, h.city?.events.length > 0, h.country?.voprosyPath, h.country?.questions.length, h.similar.map((o) => [o.id, o.title, o.answers_count])]) : '')
  const kinds = [
    ['questions', (x) => x.id, (x) => rpc('public_question', { p_id: x.id }), (d) => questionPage(d, canonOf(d.id), hubOf(d.id)), qPath, null, 'questions'],
    ['people', (x) => x.key, (x) => (profileCache.has(x.key) ? profileCache.get(x.key) : rpc('public_profile', { p_key: x.key })), (d, x) => profilePage(d, x.key), (x) => uPath(x.key), peopleList, 'people'],
    ['channels', (x) => x.id, (x) => rpc('public_channel', { p_id: x.id }), channelPage, cPath, channelList, 'channels'],
    // Посты публичных каналов: /c/<handle>/<id>/. Пост официального канала, ставший гайдом, — копия: canonical на гайд, в карту не идёт
    ['channel_posts', (x) => x.id, (x) => rpc('public_channel_post', { p_id: x.id }), (d) => channelPostPage(d, canonOf(d.id)), (x) => cpPath(x.handle, x.id), null, 'posts'],
  ]
  const news = [] // посты за 2 суток — в sitemap-news.xml
  const newsSince = Date.now() - 48 * 3600 * 1000
  const moved = [] // [старый адрес, новый] — когда у канала сменилась ссылка
  const oldPaths = [] // [адрес до коротких ссылок, нынешний]
  for (const [kind, idOf, load, render, pathOf, preloaded, group] of kinds) {
    const list = preloaded || await listAll(kind)
    for (const x of list) {
      const id = `${kind}:${idOf(x)}`
      if (kind === 'people' && !SAFE_KEY.test(x.key)) continue
      if (kind === 'channel_posts' && !x.handle) continue
      const prev = items[id]
      const expectedPath = pathOf(x)
      let path = prev?.path
      const canon = kind === 'questions' || kind === 'channel_posts' ? canonOf(x.id) : null
      const hk = kind === 'questions' ? hubKey(hubOf(x.id)) : ''
      let name = prev?.name
      let ogRel = prev?.og || null // картинка страницы вопроса: у нетронутых страниц её тоже надо сохранить
      if (!prev || prev.at !== x.at || prev.path !== expectedPath || (prev.canon || null) !== canon || (prev.hk || '') !== hk || !existsSync(join(ROOT, fileOf(prev.path)))
        || (ogRel && !existsSync(join(ROOT, ogRel)))) {
        const data = maskData(kind, await load(x))
        if (!data) { gone++; continue }
        const out = render(data, x)
        write(fileOf(out.path), out.html)
        path = out.path
        ogRel = out.og || null
        if (kind === 'people' && /^svoi\./.test(x.key)) name = data.name
        built++
      }
      if (ogRel) OG_CTX.ogKeep.add(ogRel)
      if (prev?.path && prev.path !== path) moved.push([prev.path, path])
      if (kind === 'channel_posts') oldPaths.push([`/c/${x.handle}/${x.id}/`, path])
      if (kind === 'people' && !UUID_RE.test(x.key)) oldPaths.push([`/u/${x.key}`, path])
      next[id] = { at: x.at, path, ...(canon ? { canon } : {}), ...(hk ? { hk } : {}), ...(ogRel ? { og: ogRel } : {}), ...(name && kind === 'people' ? { name } : {}) }
      keep.add(path)
      if (canon) continue // копия гайда — в карту не идёт
      groups[group].push({ loc: SITE + path, lastmod: x.at, priority: kind === 'questions' ? '0.8' : kind === 'channel_posts' ? '0.5' : '0.6' })
      if (kind === 'channel_posts' && Date.parse(x.created_at) >= newsSince) {
        news.push({ loc: SITE + path, date: x.created_at, title: x.title || `Публикация канала «${titleOfHandle.get(x.handle) || 'Свои'}»` })
      }
    }
  }

  // ---------- Своя ссылка у каждой публикации (076) ----------
  // Пост человека /<ник>/<id>/ (без ника — /p/<id>/), объявление /listings/<id>, встреча /events/<id>, место /directory/<id>, история /s/<id>.
  // Официальные встреча и место уже есть в /afisha/… и /spravochnik/… — по /events/<id> и /directory/<id> там заглушка с тем же превью.
  const officialTo = new Map([...(officialIndex?.places || []).map((x) => [`places:${x.id}`, x.path]), ...(officialIndex?.events || []).map((x) => [`events:${x.id}`, x.path])])
  const shareKinds = [
    ['posts', 'public_post', SHARE.post, (x) => SHARE.pPath(x), 'userposts'],
    ['listings', 'public_listing', SHARE.listing, (x) => `/listings/${x.id}`, 'listings'],
    ['events', 'public_event', SHARE.event, (x) => `/events/${x.id}`, 'events'],
    ['places', 'public_place', SHARE.place, (x) => `/directory/${x.id}`, 'places'],
    ['stories', 'public_story', SHARE.story, (x) => `/s/${x.id}`, null],
  ]
  for (const g of ['userposts', 'listings', 'events', 'places']) groups[g] = []
  const shareCount = {}
  for (const [kind, fn, render, pathOf, group] of shareKinds) {
    let list = null
    try {
      list = []
      for (let offset = 0; offset < 200000; offset += 1000) {
        const part = await rpc('public_share_sitemap', { p_kind: kind, p_offset: offset, p_limit: 1000 })
        list.push(...part)
        if (part.length < 1000) break
      }
    } catch (e) { console.log(`${kind}: список недоступен (${e.message.slice(0, 120)}) — страницы прошлой сборки остаются`); list = null }
    if (!list) { // база без 076 или не ответила — ничего не удаляем
      for (const [k, v] of Object.entries(state.items || {})) if (k.startsWith(`${kind}:`)) { next[k] = v; keep.add(v.path); if (v.og) OG_CTX.ogKeep.add(v.og) }
      continue
    }
    shareCount[kind] = list.length
    for (const x of list) {
      const id = `${kind}:${x.id}`
      const prev = items[id]
      const path = pathOf(x)
      const to = officialTo.get(id)
      const v = `${x.v}|${to || ''}|${SHARE_VERSION}`
      let ogRel = prev?.og || null
      let name = prev?.name || null
      if (!prev || prev.v !== v || prev.path !== path || !existsSync(join(ROOT, fileOf(path))) || (ogRel && !existsSync(join(ROOT, ogRel)))) {
        if (to && existsSync(join(ROOT, fileOf(to)))) {
          write(fileOf(path), redirectStub(to))
          ogRel = null
        } else {
          const d = await rpc(fn, { p_id: x.id })
          if (!d || d.expired) { gone++; continue }
          const out = render(d, path)
          write(fileOf(path), out.html)
          ogRel = out.og || null
          name = d.author?.name || null
        }
        built++
      }
      if (ogRel) OG_CTX.ogKeep.add(ogRel)
      next[id] = { at: x.at, v, path, ...(ogRel ? { og: ogRel } : {}),
        ...(kind === 'stories' ? { who: x.username && shortOk(x.username) ? `/${x.username}/` : `/u/${x.username || x.author_id}`, name } : {}) }
      keep.add(path)
      if (group && !to && !(kind === 'listings' && !x.active) && !(kind === 'events' && Date.parse(x.starts_at) < Date.now())) {
        groups[group].push({ loc: SITE + path, lastmod: x.at, priority: kind === 'posts' ? '0.5' : '0.6' })
      }
    }
  }
  // Истории: истекла или скрыта — на её адресе «История недоступна» со ссылкой на автора, 30 дней
  if (shareCount.stories !== undefined) {
    const nowMs = Date.now()
    const goneStories = Object.fromEntries(Object.entries(state.storiesGone || {}).filter(([, g]) => Date.parse(g.until) > nowMs))
    for (const [k, v] of Object.entries(state.items || {})) {
      if (!k.startsWith('stories:') || next[k]) continue
      goneStories[k.slice(8)] = { path: v.path, who: v.who || null, name: v.name || null, until: new Date(nowMs + 30 * 86400 * 1000).toISOString() }
    }
    for (const [sid, g] of Object.entries(goneStories)) {
      if (next[`stories:${sid}`]) { delete goneStories[sid]; continue }
      if (!existsSync(join(ROOT, fileOf(g.path))) || !readFileSync(join(ROOT, fileOf(g.path)), 'utf8').includes('История недоступна')) {
        write(fileOf(g.path), SHARE.storyGone(g.path, g.who, g.name))
      }
      keep.add(g.path)
    }
    state.storiesGoneNext = goneStories
  } else state.storiesGoneNext = state.storiesGone || {}
  // Шапки разделов: /events, /listings, /directory — и как events.html, и как events/index.html
  // (рядом лежит папка events/ со страницами; так раздел открывается при любом поведении GitHub Pages)
  for (const sct of ['events', 'listings', 'directory']) { write(`${sct}/index.html`, SHELL); keep.add(`/${sct}/`) }
  // Вопрос по короткой ссылке /q/<id> (так делятся приложения iOS и Android): заглушка с превью вопроса
  for (const q of questionsAll) {
    const full_ = next[`questions:${q.id}`]?.path
    if (!full_ || full_ === `/q/${q.id}`) continue
    const stub = redirectStub(full_)
    const f = join(ROOT, fileOf(`/q/${q.id}`))
    if (!existsSync(f) || readFileSync(f, 'utf8') !== stub) write(fileOf(`/q/${q.id}`), stub)
    keep.add(`/q/${q.id}`)
  }

  // Старые адреса каналов (/c/<uuid>-<название>, /c/<uuid>, прежние ссылки) — заглушки с переходом на новый адрес, 90 дней
  const now = Date.now()
  const redirects = Object.fromEntries(Object.entries(state.redirects || {}).filter(([, r]) => Date.parse(r.until) > now))
  const until = new Date(now + 90 * 86400 * 1000).toISOString()
  for (const [from, to] of moved) redirects[from] = { to, until }
  for (const c of channelList) {
    if (!c.handle) continue
    for (const from of [cOldPath(c), `/c/${c.id}`, `/c/${c.handle}/`]) if (from !== cPath(c)) redirects[from] = { to: cPath(c), until }
  }
  // Короткие ссылки: старые /c/<handle>/<пост>/ и /u/<ник> ведут на /<handle>/<пост>/ и /<ник>/
  for (const [from, to] of oldPaths) if (from !== to) redirects[from] = { to, until }
  let stubs = 0
  for (const [from, r] of Object.entries(redirects)) {
    if (keep.has(from)) { delete redirects[from]; continue } // адрес снова занят настоящей страницей
    let to = r.to
    for (let i = 0; i < 5 && redirects[to] && !keep.has(to); i++) to = redirects[to].to // цепочка переездов — сразу в конец
    if (!keep.has(to)) { delete redirects[from]; continue }
    r.to = to
    write(fileOf(from), redirectStub(to))
    keep.add(from)
    stubs++
  }
  let removed = cleanDir('q', keep) + cleanDir('u', keep) + cleanDir('c', keep) + cleanDir('p', keep) + cleanDir('s', keep)
    + cleanDir('listings', keep) + cleanDir('events', keep) + cleanDir('directory', keep)
  // Папки имён в корне (/<handle>/, /<ник>/): этой сборки и прошлой; чужие корневые пути не трогаем
  const nameDirs = new Set()
  for (const p of keep) { const seg = p.split('/')[1]; if (seg && !['q', 'u', 'c', 'p', 's', 'listings', 'events', 'directory'].includes(seg)) nameDirs.add(seg) }
  for (const n of new Set([...prevNames, ...nameDirs])) {
    if (TOP_TAKEN.has(n) || !SHORT_RE.test(n)) continue
    removed += cleanDir(n, keep)
    if (existsSync(join(ROOT, n)) && !readdirSync(join(ROOT, n)).length) rmSync(join(ROOT, n), { recursive: true, force: true })
  }

  // Хабы городов и стран
  const hubPages = buildHubs({ SITE, esc, short, date, plural, og: (spec) => (ogOn ? og(spec) : null), cats: officialIndex.cats, catOrder: officialIndex.catOrder,
    frame: (inner) => frame(inner).replace('<div class="pub">', '<div class="pub seo">'),
    staticPage: (opts) => staticPage(opts) }, model)
  const hubs = writeHubs({ ROOT, SITE, write }, hubPages, versionFull ? {} : state.hubs)
  groups.hubs.push(...hubs.sitemap)
  const hubData = hubsJson(model)
  write('assets/hubs.json', `${JSON.stringify(hubData, null, 1)}\n`)

  // Список свежих вопросов — /questions; поиск — /poisk/; 404 — с городами
  write('questions.html', questionsPage(questionsAll.slice(0, 100), model))
  write('poisk/index.html', searchPage())
  write('poisk/index.json', JSON.stringify(searchIndex(model, officialIndex, questionsAll)))
  write('404.html', notFoundPage(hubData))

  // Карта сайта: индекс + по типам
  const today = new Date().toISOString().slice(0, 10)
  for (const [p, pr] of [['/', '1.0'], ['/questions', '0.9'], ['/support/', '0.4'], ['/privacy/', '0.3'], ['/terms/', '0.3'], ['/child-safety/', '0.3']]) groups.static.push({ loc: SITE + p, lastmod: today, priority: pr })
  for (const u of official.sitemap) {
    const k = u.loc.slice(SITE.length).split('/')[1]
    ;(k === 'spravochnik' ? groups.spravochnik : k === 'guide' ? groups.guides : k === 'afisha' ? groups.afisha : groups.help).push(u)
  }
  const counts = writeSitemaps(groups)
  // Google News: публикации каналов за последние 2 суток (не больше 1000)
  const newsUrls = news.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 1000)
    .map((n) => `  <url><loc>${esc(n.loc)}</loc><news:news><news:publication><news:name>Свои</news:name><news:language>ru</news:language></news:publication>`
      + `<news:publication_date>${esc(new Date(n.date).toISOString().replace(/\.\d{3}Z$/, 'Z'))}</news:publication_date><news:title>${esc(n.title)}</news:title></news:news></url>`)
  write('sitemap-news.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${newsUrls.join('\n')}${newsUrls.length ? '\n' : ''}</urlset>\n`)
  write('robots.txt', [
    'User-agent: *', 'Allow: /',
    ...['/app/', '/go/', '/get/', '/poisk/', '/login', '/signup', '/feed', '/city', '/chats', '/communities', '/me', '/settings', '/admin', '/promo',
      '/reels', '/rewards', '/discover', '/likes', '/dating', '/steps', '/reminders', '/numbers', '/people/'].map((p) => `Disallow: ${p}`),
    '', `Sitemap: ${SITE}/sitemap.xml`, `Sitemap: ${SITE}/sitemap-news.xml`, '',
  ].join('\n'))
  const ogRemoved = ogOn ? ogClean(OG_CTX) : 0

  writeFileSync(STATE_FILE, `${JSON.stringify({ version: RENDER_VERSION, shell: pageHash, updated: new Date().toISOString(), items: next,
    official: official.state, canonicalFor: [...official.canonicalFor], hubs: hubs.state, redirects, names: [...nameDirs].sort(), storiesGone: state.storiesGoneNext }, null, 1)}\n`)
  console.log(`пререндер: обновлено ${built}, всего ${keep.size} (переходов со старых адресов ${stubs}), удалено ${removed}, недоступно ${gone}, вопросов ${questionsAll.length}, в news-карте ${newsUrls.length}${full ? ' (полная пересборка)' : ''}`)
  console.log(`хабы: страниц ${hubPages.length} (в поиске ${hubs.sitemap.length}), обновлено ${hubs.changed}, удалено ${hubs.removed}; OG-картинок новых ${OG_CTX.ogMade}, всего ${OG_CTX.ogKeep.size}, удалено ${ogRemoved}`)
  console.log(`карта сайта: ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  console.log(`публикации (076): ${Object.entries(shareCount).map(([k, v]) => `${k} ${v}`).join(', ') || 'база без 076'}`)
}

// Сборка — только при запуске файла (node scripts/site-build.mjs); импорт ради slugify ничего не пишет
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildShells()
  if (!args.has('--shells')) await prerender()
}
