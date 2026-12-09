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
const RENDER_VERSION = 5 // поменять — и все страницы пересоберутся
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
const cOldPath = (c) => { const s = slugify(c.title); return `/c/${c.id}${s ? `-${s}` : ''}` }
const HANDLES = new Map() // id канала → handle (в профилях и вопросах handle не приходит)
const cPath = (c) => { const h = c.handle || HANDLES.get(c.id); return h ? `/c/${h}/` : cOldPath(c) } // короткая ссылка канала: /c/<handle>/
const cpPath = (handle, id) => `/c/${handle}/${id}/` // отдельный пост канала
const fileOf = (path) => (path.endsWith('/') ? `${path.slice(1)}index.html` : `${path.slice(1)}.html`)
const MEDIA_RE = /^[A-Za-z0-9_./-]+$/
const mediaUrl = (p) => (p && MEDIA_RE.test(p) ? MEDIA + p : null)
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
const linkBox = (url) => `<div class="pub-muted small" style="margin:6px 0 2px">Ссылка: <a href="${esc(url)}">${esc(url.replace('https://', ''))}</a></div>`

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
      author: isNews ? ORG : (c.owner && c.owner.public ? { '@type': 'Person', name: c.owner.name, url: SITE + `/u/${c.owner.username || c.owner.id}` } : { '@type': 'Organization', name: c.title, url: SITE + cPath(c) }),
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
  return { path, html: page({ title: `${headline} — ${c.title}`, description, path, image, jsonld, body, ogType: 'article', canonical }) }
}

// Заглушка на старом адресе: сразу ведёт на новый (на GitHub Pages нет серверных 301)
function redirectStub(to) {
  const url = SITE + to
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Свои</title><meta name="robots" content="noindex,follow">`
    + `<link rel="canonical" href="${esc(url)}"><meta http-equiv="refresh" content="0; url=${esc(to)}">`
    + `<script>location.replace(${JSON.stringify(to)}+location.search+location.hash)</script></head>`
    + `<body><p><a href="${esc(to)}">Страница переехала: ${esc(url)}</a></p></body></html>\n`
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
  const channelList = await listAll('channels')
  const handleOf = new Map(channelList.filter((c) => c.handle).map((c) => [c.id, c.handle]))
  for (const [id, h] of handleOf) HANDLES.set(id, h)
  const channelHref = (id) => (handleOf.has(id) ? `/c/${handleOf.get(id)}/` : null)
  let official = { sitemap: [], state: state.official || {}, canonicalFor: new Map(state.canonicalFor || []) }
  try {
    official = await buildOfficial({ SITE, ROOT, rpc: rpcOfficial, write, page, esc, short, json, date, plural, country, slugify, channelHref, prevState: full ? {} : state.official })
  } catch (e) {
    console.log(`официальные страницы пропущены: ${e.message}`)
    official.sitemap = Object.entries(official.state).map(([p, v]) => ({ loc: SITE + p, lastmod: v.at, priority: '0.6' }))
  }
  const canonOf = (id) => official.canonicalFor.get(id) || null

  const titleOfHandle = new Map(channelList.filter((c) => c.handle).map((c) => [c.handle, c.title]))
  const kinds = [
    ['questions', (x) => x.id, (x) => rpc('public_question', { p_id: x.id }), (d) => questionPage(d, canonOf(d.id)), qPath, null],
    ['people', (x) => x.key, (x) => rpc('public_profile', { p_key: x.key }), (d, x) => profilePage(d, x.key), (x) => uPath(x.key), null],
    ['channels', (x) => x.id, (x) => rpc('public_channel', { p_id: x.id }), channelPage, cPath, channelList],
    // Посты публичных каналов: /c/<handle>/<id>/. Пост официального канала, ставший гайдом, — копия: canonical на гайд, в карту не идёт
    ['channel_posts', (x) => x.id, (x) => rpc('public_channel_post', { p_id: x.id }), (d) => channelPostPage(d, canonOf(d.id)), (x) => cpPath(x.handle, x.id), null],
  ]
  const news = [] // посты за 2 суток — в sitemap-news.xml
  const newsSince = Date.now() - 48 * 3600 * 1000
  const moved = [] // [старый адрес, новый] — когда у канала сменилась ссылка
  for (const [kind, idOf, load, render, pathOf, preloaded] of kinds) {
    const list = preloaded || await listAll(kind)
    for (const x of list) {
      const id = `${kind}:${idOf(x)}`
      if (kind === 'people' && !SAFE_KEY.test(x.key)) continue
      if (kind === 'channel_posts' && !x.handle) continue
      const prev = items[id]
      const expectedPath = pathOf(x)
      let path = prev?.path
      const canon = kind === 'questions' || kind === 'channel_posts' ? canonOf(x.id) : null
      if (!prev || prev.at !== x.at || prev.path !== expectedPath || (prev.canon || null) !== canon || !existsSync(join(ROOT, fileOf(prev.path)))) {
        const data = await load(x)
        if (!data) { gone++; continue }
        const out = render(data, x)
        write(fileOf(out.path), out.html)
        path = out.path
        built++
      }
      if (prev?.path && prev.path !== path) moved.push([prev.path, path])
      next[id] = canon ? { at: x.at, path, canon } : { at: x.at, path }
      keep.add(path)
      if (canon) continue // копия гайда — в карту не идёт
      sitemap.push({ loc: SITE + path, lastmod: x.at, priority: kind === 'questions' ? '0.8' : kind === 'channel_posts' ? '0.5' : '0.6' })
      if (kind === 'channel_posts' && Date.parse(x.created_at) >= newsSince) {
        news.push({ loc: SITE + path, date: x.created_at, title: x.title || `Публикация канала «${titleOfHandle.get(x.handle) || 'Свои'}»` })
      }
    }
  }

  // Старые адреса каналов (/c/<uuid>-<название>, /c/<uuid>, прежние ссылки) — заглушки с переходом на новый адрес, 90 дней
  const now = Date.now()
  const redirects = Object.fromEntries(Object.entries(state.redirects || {}).filter(([, r]) => Date.parse(r.until) > now))
  const until = new Date(now + 90 * 86400 * 1000).toISOString()
  for (const [from, to] of moved) redirects[from] = { to, until }
  for (const c of channelList) {
    if (!c.handle) continue
    for (const from of [cOldPath(c), `/c/${c.id}`]) redirects[from] = { to: cPath(c), until }
  }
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
  // Google News: публикации каналов за последние 2 суток (не больше 1000)
  const newsUrls = news.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 1000)
    .map((n) => `  <url><loc>${esc(n.loc)}</loc><news:news><news:publication><news:name>Свои</news:name><news:language>ru</news:language></news:publication>`
      + `<news:publication_date>${esc(new Date(n.date).toISOString().replace(/\.\d{3}Z$/, 'Z'))}</news:publication_date><news:title>${esc(n.title)}</news:title></news:news></url>`)
  write('sitemap-news.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${newsUrls.join('\n')}${newsUrls.length ? '\n' : ''}</urlset>\n`)
  write('robots.txt', [
    'User-agent: *', 'Allow: /',
    ...['/app/', '/go/', '/get/', '/login', '/signup', '/feed', '/city', '/chats', '/communities', '/me', '/settings', '/admin', '/promo',
      '/reels', '/rewards', '/discover', '/likes', '/dating', '/steps', '/reminders', '/numbers', '/people/'].map((p) => `Disallow: ${p}`),
    '', `Sitemap: ${SITE}/sitemap.xml`, `Sitemap: ${SITE}/sitemap-news.xml`, '',
  ].join('\n'))

  writeFileSync(STATE_FILE, `${JSON.stringify({ version: RENDER_VERSION, shell: shellHash, updated: new Date().toISOString(), items: next,
    official: official.state, canonicalFor: [...official.canonicalFor], redirects }, null, 1)}\n`)
  console.log(`пререндер: обновлено ${built}, всего ${keep.size} (переходов со старых адресов ${stubs}), удалено ${removed}, недоступно ${gone}, вопросов в списке ${latest.length}, в news-карте ${newsUrls.length}${full ? ' (полная пересборка)' : ''}`)
}

buildShells()
if (!args.has('--shells')) await prerender()
