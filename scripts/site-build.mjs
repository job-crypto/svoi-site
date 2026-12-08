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
import { buildOfficial, fixtureRpc } from './official-pages.mjs'

const ROOT = join(dirname(new URL(import.meta.url).pathname), '..')
const SITE = 'https://svoiapp.info'
const API = 'https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/'
const KEY = 'sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP'
const MEDIA = 'https://pddxelakwkveimmwieux.supabase.co/storage/v1/object/public/posts/'
const RENDER_VERSION = 4 // поменять — и все страницы пересоберутся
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
const cPath = (c) => { const s = slugify(c.title); return `/c/${c.id}${s ? `-${s}` : ''}` }
const uPath = (key) => `/u/${key}`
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

function page({ title, description, path, image, jsonld, body, robots = 'index,follow', ogType = 'website', canonical }) {
  const url = SITE + path
  let html = SHELL
    .replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${esc(description)}">`)
    .replace(/<meta name="robots" content="[^"]*">/, `<meta name="robots" content="${robots}">`)
  const head = [
    `<link rel="canonical" href="${esc(canonical ? SITE + canonical : url)}">`,
    `<meta property="og:site_name" content="Свои">`,
    `<meta property="og:type" content="${ogType}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(image || `${SITE}/assets/og.jpg`)}">`,
    `<meta property="og:locale" content="ru_RU">`,
    `<meta name="twitter:card" content="${image ? 'summary' : 'summary_large_image'}">`,
    jsonld ? `<script type="application/ld+json">${json(jsonld)}</script>` : '',
  ].filter(Boolean).join('\n  ')
  html = html.replace('</head>', `  ${head}\n</head>`)
  return html.replace('<div id="root"></div>', `<div id="root">${body}</div>`)
}

const avatar = (src, name, size) => (src
  ? `<img class="avatar" src="${esc(src)}" alt="" width="${size}" height="${size}" style="width:${size}px;height:${size}px" loading="lazy">`
  : `<div class="avatar-fallback" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.4)}px">${esc((name || '?').trim().charAt(0).toUpperCase())}</div>`)

function frame(inner) {
  return `<div class="pub"><header class="pub-top"><a href="/" class="pub-brand" aria-label="Свои — на главную"><img src="/assets/svoi-logo.png" alt="Свои"></a>`
    + `<nav class="pub-nav"><a href="/questions">Вопросы</a></nav><span class="grow"></span>`
    + `<a href="/login" class="pub-btn">Войти</a><a href="/signup" class="pub-btn pub-btn-main">Регистрация</a></header>`
    + `<main class="pub-main">${inner}</main>`
    + `<footer class="pub-foot"><div><b>Свои</b> — русскоязычные в Европе помогают друг другу: вопросы, справочник, объявления, встречи и чаты городов.</div>`
    + `<div class="pub-foot-links"><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a><a href="/get/">Скачать приложение</a><a href="/help/">Помощь</a><a href="/support/">Поддержка</a><a href="/privacy/">Конфиденциальность</a><a href="/terms/">Условия</a></div></footer></div>`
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

function questionPage(q, canonical) {
  const path = qPath(q)
  const place = [q.city, q.country && country(q.country)].filter(Boolean).join(', ')
  const n = q.answers.length
  const description = short(q.body) || `${n} ${plural(n, 'ответ', 'ответа', 'ответов')} от своих${place ? ` · ${place}` : ''}`
  const answers = q.answers.map((a) => `<div class="${a.is_best ? 'pub-answer best' : 'pub-answer'}" id="a-${esc(a.id)}">`
    + `${a.is_best ? '<div class="pub-best">✓ Лучший ответ</div>' : ''}${author(a.author, date(a.created_at), 24)}`
    + `<p class="pub-body">${esc(a.body)}</p>${a.thanks_count > 0 ? `<div class="pub-muted small">Спасибо: ${a.thanks_count}</div>` : ''}</div>`).join('')
  const body = frame(`<article class="pub-question"><div class="pub-tags">${place ? `<span class="pub-tag">${esc(place)}</span>` : ''}${q.is_closed ? '<span class="pub-tag">Закрыт</span>' : ''}</div>`
    + `<h1>${esc(q.title)}</h1>${q.body ? `<p class="pub-body">${esc(q.body)}</p>` : ''}`
    + `${q.photos?.length ? `<div class="pub-photos">${q.photos.slice(0, 6).map((s) => `<img src="${esc(s)}" alt="" loading="lazy">`).join('')}</div>` : ''}`
    + author(q.author, date(q.created_at))
    + `<h2 class="pub-h2">${n ? `${n} ${plural(n, 'ответ', 'ответа', 'ответов')}` : 'Ответы'}</h2>`
    + (n ? `<div class="pub-answers">${answers}</div>` : '<p class="pub-muted">Пока никто не ответил. Знаете ответ — помогите, это быстро.</p>')
    + join_('Знаете ответ или похожая ситуация? Войдите, чтобы ответить или задать свой вопрос.') + '</article>')
  const toAnswer = (a) => ({ '@type': 'Answer', text: a.body, dateCreated: a.created_at, upvoteCount: a.thanks_count || 0, url: `${SITE}${path}#a-${a.id}`, author: personLD(a.author) || { '@type': 'Person', name: 'Участник' } })
  const best = q.answers.find((a) => a.is_best)
  const jsonld = n ? {
    '@context': 'https://schema.org', '@type': 'QAPage',
    mainEntity: {
      '@type': 'Question', name: q.title, text: q.body || q.title, answerCount: n, dateCreated: q.created_at,
      author: personLD(q.author) || { '@type': 'Person', name: 'Участник' },
      ...(best ? { acceptedAnswer: toAnswer(best) } : {}),
      suggestedAnswer: q.answers.filter((a) => !a.is_best).slice(0, 20).map(toAnswer),
    },
  } : null
  return { path, html: page({ title: `${q.title} — вопросы «Свои»`, description, path, jsonld: canonical ? null : jsonld, body, ogType: 'article', canonical }) }
}

// ---------- Человек ----------

const LINKS = [['telegram', 'Telegram', (v) => `https://t.me/${v.replace(/^@/, '')}`], ['instagram', 'Instagram', (v) => `https://instagram.com/${v.replace(/^@/, '')}`],
  ['tiktok', 'TikTok', (v) => `https://www.tiktok.com/@${v.replace(/^@/, '')}`], ['youtube', 'YouTube', (v) => (/^https?:/.test(v) ? v : `https://youtube.com/@${v.replace(/^@/, '')}`)],
  ['facebook', 'Facebook', (v) => (/^https?:/.test(v) ? v : `https://facebook.com/${v}`)], ['vk', 'VK', (v) => (/^https?:/.test(v) ? v : `https://vk.com/${v}`)],
  ['website', 'Сайт', (v) => (/^https?:/.test(v) ? v : `https://${v}`)]]

function profilePage(p, key) {
  const path = uPath(key)
  const place = [p.city, p.country && country(p.country)].filter(Boolean).join(', ')
  const links = LINKS.filter(([k]) => typeof p.links?.[k] === 'string' && p.links[k].trim()).map(([k, t, url]) => [t, url(p.links[k].trim())])
  const posts = p.posts.map((x) => {
    const m = x.media?.[0]
    const cover = x.kind === 'video' ? m?.thumb : m?.path
    return `<figure class="pub-cell" title="${esc(short(x.caption, 120))}">${cover ? `<img src="${esc(MEDIA + cover)}" alt="${esc(short(x.caption, 120))}" loading="lazy">` : `<span>${esc(short(x.caption, 140) || 'Публикация')}</span>`}${x.kind === 'video' ? '<span class="pub-cell-mark">▶</span>' : ''}</figure>`
  }).join('')
  const channels = p.channels.map((c) => `<a href="${esc(cPath(c))}" class="pub-row">${avatar(c.photo_path ? MEDIA + c.photo_path : null, c.title, 40)}<div class="grow"><div class="pub-row-title">${esc(c.title)}</div><div class="pub-muted">${c.subscribers_count} ${plural(c.subscribers_count, 'подписчик', 'подписчика', 'подписчиков')}</div></div></a>`).join('')
  const body = frame(`<article class="pub-profile">${p.cover_url ? `<div class="pub-cover"><img src="${esc(p.cover_url)}" alt=""></div>` : ''}`
    + `<div class="pub-head">${avatar(p.photo, p.name, 88)}<div class="pub-head-text"><h1>${esc(p.name)}</h1>${p.username ? `<div class="pub-muted">@${esc(p.username)}</div>` : ''}${place ? `<div class="pub-muted">${esc(place)}</div>` : ''}</div></div>`
    + `<div class="pub-stats"><span><b>${p.posts_count}</b> ${plural(p.posts_count, 'публикация', 'публикации', 'публикаций')}</span><span><b>${p.friends_count}</b> ${plural(p.friends_count, 'друг', 'друга', 'друзей')}</span><span><b>${p.followers_count}</b> ${plural(p.followers_count, 'подписчик', 'подписчика', 'подписчиков')}</span></div>`
    + `${p.about ? `<p class="pub-about">${esc(p.about)}</p>` : ''}`
    + `${links.length ? `<div class="pub-links">${links.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener nofollow ugc">${esc(t)}</a>`).join('')}</div>` : ''}`
    + join_(`Чтобы написать ${p.name} или добавить в друзья, войдите в «Свои».`)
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

function channelPage(c) {
  const path = cPath(c)
  const posts = c.posts.map((x) => {
    const m = x.media?.[0]
    const cover = m ? (x.kind === 'video' ? m.thumb : m.path) : null
    return `<div class="pub-post">${cover ? `<img src="${esc(MEDIA + cover)}" alt="" loading="lazy">` : ''}${x.body ? `<p class="pub-body">${esc(x.body)}</p>` : ''}<div class="pub-muted small">${esc(date(x.created_at))}</div></div>`
  }).join('')
  const body = frame(`<article class="pub-channel"><div class="pub-head">${avatar(c.photo_path ? MEDIA + c.photo_path : null, c.title, 72)}<div class="pub-head-text"><h1>${esc(c.title)}</h1>`
    + `<div class="pub-muted">${c.subscribers_count} ${plural(c.subscribers_count, 'подписчик', 'подписчика', 'подписчиков')} · ${c.posts_count} ${plural(c.posts_count, 'публикация', 'публикации', 'публикаций')}</div></div></div>`
    + `${c.description ? `<p class="pub-about">${esc(c.description)}</p>` : ''}${author(c.owner, 'автор канала')}`
    + join_('Подпишитесь на канал в приложении «Свои» — новые публикации будут приходить сразу.')
    + `<h2 class="pub-h2">Публикации</h2>${posts ? `<div class="pub-feed">${posts}</div>` : '<p class="pub-muted">Публикаций пока нет.</p>'}</article>`)
  const jsonld = { '@context': 'https://schema.org', '@type': 'CollectionPage', name: c.title, description: short(c.description, 300), dateCreated: c.created_at, url: SITE + path }
  return { path, html: page({ title: `${c.title} — канал в «Своих»`, description: short(c.description) || `Канал «${c.title}» в «Своих»`, path, image: c.photo_path ? MEDIA + c.photo_path : null, jsonld, body }) }
}

// ---------- Список вопросов ----------

function questionsPage(list) {
  const rows = list.map((q) => `<a href="${esc(qPath(q))}" class="pub-qrow"><div class="pub-row-title">${esc(q.title)}</div>${q.body ? `<div class="pub-muted">${esc(short(q.body, 140))}</div>` : ''}`
    + `<div class="pub-muted small">${esc([q.city, `${q.answers_count} ${plural(q.answers_count, 'ответ', 'ответа', 'ответов')}`, date(q.created_at)].filter(Boolean).join(' · '))}</div></a>`).join('')
  const body = frame(`<h1 class="pub-h1">Вопросы своих</h1><p class="pub-muted">Документы, жильё, работа, врачи и переезд — отвечают те, кто уже прошёл через это.</p>`
    + (rows ? `<div class="pub-list">${rows}</div>` : '<p class="pub-muted">Вопросов пока нет.</p>') + join_('Задайте свой вопрос — свои в вашем городе подскажут.'))
  return page({
    title: 'Вопросы русскоязычных в Европе — Свои',
    description: 'Документы, жильё, работа, врачи, школы и переезд: ответы своих, кто уже прошёл через это в Италии, Германии, Испании и других странах.',
    path: '/questions', body,
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Вопросы своих', url: `${SITE}/questions` },
  })
}

// ---------- Оболочки разделов и 404 ----------

function buildShells() {
  for (const s of SECTIONS) write(`${s}.html`, SHELL)
  // 404 — та же оболочка: открывает любые адреса приложения (/chats/…, новые вопросы) и ведёт /go/<имя> на ссылки продвижения
  const notFound = SHELL.replace('<meta name="robots" content="noindex">', '<meta name="robots" content="noindex">\n  <script src="/assets/js/notfound.js"></script>')
  write('404.html', notFound)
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

function cleanDir(dir, keep) {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return 0
  let removed = 0
  for (const f of readdirSync(abs)) {
    if (!keep.has(`/${dir}/${f.replace(/\.html$/, '')}`)) { rmSync(join(abs, f), { recursive: true, force: true }); removed++ }
  }
  return removed
}

async function prerender() {
  const shellHash = createHash('sha1').update(SHELL).digest('hex').slice(0, 12)
  let state = { version: 0, shell: '', items: {} }
  try { state = JSON.parse(readFileSync(STATE_FILE, 'utf8')) } catch { /* первый запуск */ }
  const full = args.has('--full') || state.version !== RENDER_VERSION || state.shell !== shellHash
  const items = full ? {} : (state.items || {})
  const next = {}
  const keep = new Set()
  const sitemap = []
  let built = 0, gone = 0

  // Официальный контент «Свои»: справочник, гайды, афиша (отдельные статические страницы).
  // Если функций 049 в базе ещё нет или запрос упал — старые страницы и их строки в карте сайта остаются.
  let official = { sitemap: [], state: state.official || {}, canonicalFor: new Map(state.canonicalFor || []) }
  try {
    official = await buildOfficial({ SITE, ROOT, rpc: rpcOfficial, write, page, esc, short, json, date, plural, country, slugify, prevState: full ? {} : state.official })
  } catch (e) {
    console.log(`официальные страницы пропущены: ${e.message}`)
    official.sitemap = Object.entries(official.state).map(([p, v]) => ({ loc: SITE + p, lastmod: v.at, priority: '0.6' }))
  }
  const canonOf = (id) => official.canonicalFor.get(id) || null

  const kinds = [
    ['questions', (x) => x.id, (x) => rpc('public_question', { p_id: x.id }), (d) => questionPage(d, canonOf(d.id))],
    ['people', (x) => x.key, (x) => rpc('public_profile', { p_key: x.key }), (d, x) => profilePage(d, x.key)],
    ['channels', (x) => x.id, (x) => rpc('public_channel', { p_id: x.id }), channelPage],
  ]
  for (const [kind, idOf, load, render] of kinds) {
    const list = await listAll(kind)
    for (const x of list) {
      const id = `${kind}:${idOf(x)}`
      if (kind === 'people' && !SAFE_KEY.test(x.key)) continue
      const prev = items[id]
      const expectedPath = kind === 'questions' ? qPath(x) : kind === 'channels' ? cPath(x) : uPath(x.key)
      let path = prev?.path
      const canon = kind === 'questions' ? canonOf(x.id) : null
      if (!prev || prev.at !== x.at || prev.path !== expectedPath || (prev.canon || null) !== canon || !existsSync(join(ROOT, `${prev.path.slice(1)}.html`))) {
        const data = await load(x)
        if (!data) { gone++; continue }
        const out = render(data, x)
        write(`${out.path.slice(1)}.html`, out.html)
        path = out.path
        built++
      }
      next[id] = canon ? { at: x.at, path, canon } : { at: x.at, path }
      keep.add(path)
      if (!canon) sitemap.push({ loc: SITE + path, lastmod: x.at, priority: kind === 'questions' ? '0.8' : '0.6' }) // копия гайда — в карту не идёт
    }
  }
  const removed = cleanDir('q', keep) + cleanDir('u', keep) + cleanDir('c', keep)

  // Список свежих вопросов — страница /questions
  const latest = await rpc('public_questions', { p_limit: 100, p_before: null, p_country: null })
  write('questions.html', questionsPage(latest))

  // Карта сайта и robots.txt
  const today = new Date().toISOString().slice(0, 10)
  const statics = [['/', '1.0'], ['/questions', '0.9'], ['/support/', '0.4'], ['/privacy/', '0.3'], ['/terms/', '0.3'], ['/child-safety/', '0.3']]
    .map(([p, pr]) => ({ loc: SITE + p, lastmod: today, priority: pr }))
  const urls = [...statics, ...official.sitemap, ...sitemap].map((u) => `  <url><loc>${esc(u.loc)}</loc><lastmod>${String(u.lastmod).slice(0, 10)}</lastmod><priority>${u.priority}</priority></url>`)
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`)
  write('robots.txt', [
    'User-agent: *', 'Allow: /',
    ...['/app/', '/go/', '/get/', '/login', '/signup', '/feed', '/city', '/chats', '/communities', '/me', '/settings', '/admin', '/promo',
      '/reels', '/rewards', '/discover', '/likes', '/dating', '/steps', '/reminders', '/numbers', '/people/'].map((p) => `Disallow: ${p}`),
    '', `Sitemap: ${SITE}/sitemap.xml`, '',
  ].join('\n'))

  writeFileSync(STATE_FILE, `${JSON.stringify({ version: RENDER_VERSION, shell: shellHash, updated: new Date().toISOString(), items: next,
    official: official.state, canonicalFor: [...official.canonicalFor] }, null, 1)}\n`)
  console.log(`пререндер: обновлено ${built}, всего ${keep.size}, удалено ${removed}, недоступно ${gone}, вопросов в списке ${latest.length}${full ? ' (полная пересборка)' : ''}`)
}

buildShells()
if (!args.has('--shells')) await prerender()
