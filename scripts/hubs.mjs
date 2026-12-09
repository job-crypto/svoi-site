// «Свои» — хабы городов и стран: главные посадочные страницы для поиска
//   /goroda/                     — все города и страны
//   /<страна>/                   — «Русские в Италии»: города, вопросы, гайды, справочник, афиша, официальные аккаунты
//   /<страна>/<город>/           — «Русские в Милане»: вопросы, специалисты по категориям, афиша, гайды страны, аккаунт города
//   /<страна>/voprosy/[N/]       — все вопросы страны (по 50 на страницу), если их от 3
//   /<страна>/<город>/voprosy/   — все вопросы города, если их от 3
// Специалисты и афиша города уже есть в /spravochnik/… и /afisha/… — хаб ссылается на них, а не копирует.
// Хаб с малым количеством материалов получает noindex (страница есть для людей, но в поиск не идёт).
// Данные — только публичные: вопросы без скрытого местоположения, официальный справочник, афиша и гайды «Свои».
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'

const PER_PAGE = 50
const MIN_VOPROSY = 3 // страница «все вопросы» — от стольких вопросов
const CITY_MIN = 3 // хаб города создаём от такого «веса» (места + 2×вопросы + 2×события + 2×аккаунт)
const CITY_INDEX = 6 // …и пускаем в поиск от такого
const COUNTRY_INDEX = 6
// Адреса в корне сайта, которые уже заняты — страна с таким slug хаба не получит
const RESERVED = new Set(['app', 'assets', 'c', 'q', 'u', 'b', 'go', 'get', 'og', 'data', 'help', 'guide', 'afisha', 'spravochnik', 'goroda', 'poisk',
  'sitemaps', 'support', 'privacy', 'terms', 'child-safety', 'developers', 'questions', 'channels', 'bots', 'people', 'admin', 'me'])

// «в Италии», «во Франции», «на Кипре»
const COUNTRY_IN = { CY: 'на Кипре', MT: 'на Мальте', NL: 'в Нидерландах', GB: 'в Великобритании', US: 'в США', AE: 'в ОАЭ', ME: 'в Черногории' }
// Города официальных аккаунтов, которых может не быть в справочнике, — чтобы знать страну
const CITY_CC = { 'Гаага': 'NL', 'Роттердам': 'NL', 'Утрехт': 'NL', 'Амстердам': 'NL', 'Берн': 'CH', 'Цюрих': 'CH', 'Женева': 'CH', 'Базель': 'CH',
  'Ларнака': 'CY', 'Пафос': 'CY', 'Никосия': 'CY', 'Лимасол': 'CY' }

const STOP = new Set(['как', 'что', 'где', 'если', 'можно', 'нужно', 'через', 'после', 'есть', 'какой', 'какие', 'какая', 'какое', 'вопрос', 'недели',
  'чтобы', 'когда', 'сколько', 'надо', 'меня', 'мне', 'ли', 'для', 'это', 'или', 'при', 'без', 'уже', 'еще', 'ещё', 'только', 'переехал', 'переехала',
  'подскажите', 'пожалуйста', 'вообще', 'кто', 'нибудь', 'свои', 'своих', 'русскоязычные', 'русскоязычных', 'русские'])
const stems = (t) => new Set(String(t || '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)).map((w) => w.slice(0, 5)))

export function buildHubModel({ index, questions, profiles, channels, slugify, country, inCity, userPath = (k) => `/u/${k}`, channelPath = (ch) => `/c/${ch.handle}/`, now = Date.now() }) {
  const cName = (cc) => country(cc)
  const cSlug = (cc) => slugify(country(cc)) || cc.toLowerCase()
  const countryIn = (cc) => COUNTRY_IN[cc] || inCity(cName(cc))
  const countries = new Map()
  const C = (cc) => {
    cc = String(cc || '').toUpperCase()
    if (!/^[A-Z]{2}$/.test(cc) || cc === 'EU' || cc === 'XX') return null
    if (!countries.has(cc)) {
      countries.set(cc, { cc, name: cName(cc), slug: cSlug(cc), loc: countryIn(cc), cities: new Map(), questions: [], articles: [], events: [],
        places: 0, account: null, news: null, channels: [], spravPath: null, guidePath: null })
    }
    return countries.get(cc)
  }
  const city = (cc, name) => {
    const c = C(cc)
    if (!c || !name) return null
    if (!c.cities.has(name)) {
      c.cities.set(name, { name, cc: c.cc, slug: slugify(name), loc: inCity(name), places: [], questions: [], events: [], account: null,
        spravPath: null, afishaPath: null, catPaths: new Map() })
    }
    return c.cities.get(name)
  }

  for (const p of index?.places || []) {
    const ct = city(p.cc, p.city)
    if (!ct) continue
    ct.places.push(p)
    ct.spravPath = p.cityPath
    ct.catPaths.set(p.cat, p.catPath)
    C(p.cc).places++
    C(p.cc).spravPath = p.countryPath
  }
  const soon = now - 2 * 3600 * 1000
  for (const e of index?.events || []) {
    if (Date.parse(e.starts_at) < soon) continue
    const ct = city(e.cc, e.city)
    if (!ct) continue
    ct.events.push(e)
    ct.afishaPath = e.cityPath
    C(e.cc).events.push(e)
  }
  for (const a of index?.articles || []) { const c = C(a.cc); if (c) { c.articles.push(a); c.guidePath = a.countryPath } }
  for (const q of questions || []) if (q.city) city(q.country, q.city) // города из вопросов — до аккаунтов, чтобы «Свои · Турин» нашёл свой город

  // Официальные аккаунты: «Свои · Милан», «Свои · Италия», «Свои · Новости Италии» (svoi.news.it)
  const byCountryName = new Map([...countries.values()].map((c) => [c.name, c]))
  for (const pr of profiles || []) {
    const m = String(pr.name || '').match(/^Свои\s*·\s*(.+)$/)
    if (!m || !/^svoi\./.test(pr.key)) continue
    const label = m[1].trim()
    const acc = { key: pr.key, name: pr.name, path: userPath(pr.key) }
    const news = pr.key.match(/^svoi\.news\.([a-z]{2})$/)
    if (news) { const c = C(news[1]); if (c) c.news = acc; continue }
    const ctry = byCountryName.get(label) || [...countries.values()].find((c) => c.name === label)
    if (ctry) { ctry.account = acc; continue }
    let found = null
    for (const c of countries.values()) if (c.cities.has(label)) { found = c.cities.get(label); break }
    if (!found && CITY_CC[label]) found = city(CITY_CC[label], label)
    if (found) found.account = acc
  }
  // Каналы стран: «Италия · Документы»
  for (const ch of channels || []) {
    const m = String(ch.title || '').match(/^(.+?)\s*·\s*(.+)$/)
    if (!m || !ch.handle) continue
    const c = byCountryName.get(m[1].trim())
    if (c) c.channels.push({ title: ch.title, topic: m[2].trim(), path: channelPath(ch) })
  }

  // Вопросы: город из поля; если поле пустое, а в заголовке ровно один город этой страны — к нему.
  // Страны нет (автор скрыл местоположение) — вопрос не попадает ни в город, ни в страну.
  const meta = new Map()
  const formsOf = (name) => {
    const n = name.toLowerCase().replace(/ё/g, 'е')
    const loc = inCity(name).replace(/^во? /, '').toLowerCase().replace(/ё/g, 'е')
    const gen = /ия$/.test(n) ? `${n.slice(0, -1)}и` : /[ая]$/.test(n) ? `${n.slice(0, -1)}ы` : /[ьй]$/.test(n) ? `${n.slice(0, -1)}я` : /[бвгджзклмнпрстфхцчшщ]$/.test(n) ? `${n}а` : n
    return [...new Set([n, loc, gen])].filter((f) => f.length >= 3)
  }
  const cityForms = new Map() // cc -> [[city, [forms]]]
  for (const c of countries.values()) cityForms.set(c.cc, [...c.cities.keys()].map((n) => [n, formsOf(n)]))
  const hasWord = (text, f) => new RegExp(`(^|[^а-яa-z])${f.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&')}([^а-яa-z]|$)`).test(text)
  for (const q of questions || []) {
    const c = C(q.country)
    let cityName = q.city || ''
    if (c && !cityName) {
      const text = String(q.title || '').toLowerCase().replace(/ё/g, 'е')
      const hits = (cityForms.get(c.cc) || []).filter(([, forms]) => forms.some((f) => hasWord(text, f)))
      if (hits.length === 1) cityName = hits[0][0]
    }
    const ct = c && cityName ? city(c.cc, cityName) : null
    const m = { id: q.id, title: q.title, body: q.body, topic: q.topic, cc: c ? c.cc : null, city: ct ? ct.name : null, cityField: q.city || '',
      created_at: q.created_at, answers_count: q.answers_count || 0, path: null, stems: stems(`${q.title} ${q.title} ${q.body || ''}`) }
    meta.set(q.id, m)
    if (c) c.questions.push(m)
    if (ct) ct.questions.push(m)
  }

  // Вес, пороги, адреса
  for (const c of countries.values()) {
    if (RESERVED.has(c.slug)) { countries.delete(c.cc); continue }
    c.path = `/${c.slug}/`
    for (const ct of c.cities.values()) {
      ct.score = ct.places.length + 2 * ct.questions.length + 2 * ct.events.length + (ct.account ? 2 : 0)
      ct.stable = ct.places.length + 2 * ct.questions.length + (ct.account ? 2 : 0) // без событий — для подвала (события уходят каждый день)
      ct.hub = Boolean(ct.score >= CITY_MIN && (ct.places.length || ct.questions.length || ct.events.length) && ct.slug && ct.slug !== 'voprosy')
      ct.indexable = ct.hub && ct.score >= CITY_INDEX
      ct.path = ct.hub ? `${c.path}${ct.slug}/` : null
      ct.voprosyPath = ct.hub && ct.questions.length >= MIN_VOPROSY ? `${ct.path}voprosy/` : null
    }
    c.hubCities = [...c.cities.values()].filter((ct) => ct.hub).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru'))
    c.score = c.places + 2 * c.questions.length + c.articles.length + 2 * c.events.length + (c.account ? 2 : 0) + (c.news ? 2 : 0)
    c.hub = Boolean(c.slug) && (c.hubCities.length > 0 || c.articles.length > 0 || c.questions.length > 0)
    c.indexable = c.hub && c.score >= COUNTRY_INDEX
    c.voprosyPath = c.hub && c.questions.length >= MIN_VOPROSY ? `${c.path}voprosy/` : null
    if (!c.hub) countries.delete(c.cc)
  }
  for (const m of meta.values()) m.path = `/q/${m.id}${slugify(m.title) ? `-${slugify(m.title)}` : ''}`

  const list = [...countries.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'ru'))
  const popular = list.flatMap((c) => c.hubCities.filter((ct) => ct.indexable)).sort((a, b) => b.stable - a.stable || a.name.localeCompare(b.name, 'ru')).slice(0, 14)
    .sort((a, b) => a.name.localeCompare(b.name, 'ru')) // по алфавиту: подвал всех страниц меняется, только когда меняется сам список городов

  // Для страницы вопроса: крошки Страна › Город › Вопросы, ссылки на хабы, похожие вопросы
  function forQuestion(id) {
    const m = meta.get(id)
    if (!m) return null
    const c = m.cc ? countries.get(m.cc) : null
    const ct = c && m.city ? c.cities.get(m.city) : null
    const crumbs = []
    if (c) crumbs.push([c.name, c.path])
    if (ct && ct.hub) crumbs.push([ct.name, ct.path])
    crumbs.push(['Вопросы', (ct && ct.voprosyPath) || (c && c.voprosyPath) || '/questions'])
    const scored = []
    for (const o of meta.values()) {
      if (o.id === id) continue
      let shared = 0
      for (const s of m.stems) if (o.stems.has(s)) shared++
      const sameCity = m.city && o.city === m.city && o.cc === m.cc
      if (!shared && !sameCity) continue
      const score = 3 * shared + (o.topic && o.topic === m.topic ? 2 : 0) + (sameCity ? 3 : 0) + (m.cc && o.cc === m.cc ? 2 : 0) + Math.min(o.answers_count, 3) * 0.2
      scored.push([score, o])
    }
    scored.sort((a, b) => b[0] - a[0] || String(b[1].created_at).localeCompare(String(a[1].created_at)))
    const similar = scored.slice(0, 5).map(([, o]) => o)
    return { meta: m, country: c, city: ct && ct.hub ? ct : null, cityName: m.city, crumbs, similar }
  }

  return { countries, list, popular, meta, forQuestion, cName, countryIn }
}

// ---------- Страницы ----------

export function buildHubs(ctx, model) {
  const { SITE, esc, short, date, plural, staticPage, og } = ctx
  const pages = []
  const nQ = (n) => `${n} ${plural(n, 'вопрос', 'вопроса', 'вопросов')}`
  const nP = (n) => `${n} ${plural(n, 'специалист', 'специалиста', 'специалистов')}`
  const nE = (n) => `${n} ${plural(n, 'событие', 'события', 'событий')}`
  const nA = (n) => `${n} ${plural(n, 'ответ', 'ответа', 'ответов')}`
  const nG = (n) => `${n} ${plural(n, 'гайд', 'гайда', 'гайдов')}`
  const link = (href, text, cls) => `<a href="${esc(href)}"${cls ? ` class="${cls}"` : ''}>${esc(text)}</a>`
  const crumbsHtml = (items) => `<nav class="seo-crumbs" aria-label="Навигация">${items.map(([t, h], i) => (i ? '<span aria-hidden="true">›</span>' : '') + (h ? link(h, t) : `<span>${esc(t)}</span>`)).join('')}</nav>`
  const crumbsLd = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, ...(h ? { item: SITE + h } : {}) })) })
  const ORG = { '@type': 'Organization', name: 'Свои', url: SITE }
  const qItem = (q, showCity = true) => `<a class="seo-item" href="${esc(q.path)}"><div class="seo-item-t">${esc(q.title)}</div>`
    + `<div class="seo-item-s">${esc([showCity && q.city, nA(q.answers_count), date(q.created_at)].filter(Boolean).join(' · '))}</div></a>`
  const eItem = (e) => `<a class="seo-item" href="${esc(e.path)}"><div class="seo-date">${esc(e.when)}</div><div class="seo-item-t">${esc(e.title)}</div><div class="seo-item-s">${esc([e.place, e.city].filter(Boolean).join(', '))}</div></a>`
  const aItem = (a) => `<a class="seo-item" href="${esc(a.path)}"><div class="seo-item-t">${esc(a.title)}</div>${a.summary ? `<div class="seo-item-s">${esc(short(a.summary, 140))}</div>` : ''}</a>`
  const pItem = (p) => `<a class="seo-item" href="${esc(p.path)}"><div class="seo-item-t">${esc(p.name)}</div>${p.specialty || p.langs ? `<div class="seo-item-s">${esc([p.specialty, p.langs && `Языки: ${p.langs}`].filter(Boolean).join(' · '))}</div>` : ''}</a>`
  const more = (href, text) => `<p class="seo-more"><a href="${esc(href)}">${esc(text)} →</a></p>`
  const app = (extra = '') => `<div class="seo-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a>${extra}</div>`
  const acctCard = (acc, text) => `<a class="seo-acct" href="${esc(acc.path)}"><img src="/assets/pwa/icon-64.png" alt="" width="40" height="40" loading="lazy"><span><b>${esc(acc.name)}</b><small>${esc(text)}</small></span></a>`
  const guidePick = (arts, n) => [...arts].sort((a, b) => (a.topic === 'first_steps' ? 0 : a.topic === 'docs' ? 1 : 2) - (b.topic === 'first_steps' ? 0 : b.topic === 'docs' ? 1 : 2)
    || (a.kind === 'step' ? a.sort : 999) - (b.kind === 'step' ? b.sort : 999) || String(b.created).localeCompare(String(a.created))).slice(0, n)
  const robotsOf = (ok) => (ok ? 'index,follow' : 'noindex,follow')
  const facts = (items) => `<div class="seo-facts">${items.filter(([n]) => n).map(([n, t, href]) => `<a href="${esc(href)}"><b>${n}</b><span>${esc(t)}</span></a>`).join('')}</div>`

  // ---------- город ----------
  for (const c of model.list) for (const ct of c.hubCities) {
    const path = ct.path
    const qs = [...ct.questions].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    const countryQs = c.questions.filter((q) => q.city !== ct.name).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, Math.max(0, 6 - qs.length))
    const cats = (ctx.catOrder || []).filter((k) => ct.places.some((p) => p.cat === k))
    const evs = [...ct.events].sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
    const parts = [qs.length || countryQs.length ? 'вопросы' : '', ct.places.length ? 'специалисты' : '', evs.length ? 'афиша' : ''].filter(Boolean)
    const h1 = `Русские ${ct.loc}`
    const title = `${h1} — ${parts.join(', ') || 'вопросы и гайды'} | Свои`
    const catNames = cats.slice(0, 4).map((k) => ctx.cats[k][1].toLowerCase())
    const description = short(`Русскоязычные ${ct.loc} (${c.name}): ${[qs.length ? nQ(qs.length) + ' с ответами своих' : 'вопросы и ответы своих',
      ct.places.length ? `${nP(ct.places.length)} — ${catNames.join(', ')}` : '', evs.length ? `афиша: ${nE(evs.length)}` : '', c.articles.length ? 'гайды по документам и переезду' : ''].filter(Boolean).join('; ')}.`, 158)
    const crumbs = [['Города', '/goroda/'], [c.name, c.path], [ct.name, null]]
    const others = c.hubCities.filter((x) => x !== ct)
    const sec = []
    sec.push(crumbsHtml(crumbs) + `<h1>${esc(h1)}</h1>`
      + `<p class="seo-lead">${esc(`Свои ${ct.loc}: вопросы и ответы тех, кто уже прошёл через переезд, русскоязычные специалисты${evs.length ? ', ближайшие события' : ''} и гайды по документам — ${c.name}.`)}</p>`
      + facts([[qs.length, plural(qs.length, 'вопрос', 'вопроса', 'вопросов'), '#voprosy'], [ct.places.length, plural(ct.places.length, 'специалист', 'специалиста', 'специалистов'), '#spetsialisty'],
        [evs.length, plural(evs.length, 'событие', 'события', 'событий'), '#afisha'], [c.articles.length, plural(c.articles.length, 'гайд', 'гайда', 'гайдов'), '#gaydy']]))
    if (ct.account) sec.push(acctCard(ct.account, `Официальный аккаунт города: новости, вопрос недели, встречи ${ct.loc}`) + app(`<a href="/signup" class="pub-btn">Задать вопрос</a>`))
    else sec.push(app(`<a href="/signup" class="pub-btn">Задать вопрос</a>`))
    // вопросы
    sec.push(`<h2 class="seo-h2" id="voprosy">Вопросы ${esc(ct.loc)}</h2>`
      + (qs.length ? `<div class="seo-list">${qs.slice(0, 10).map((q) => qItem(q, false)).join('')}</div>${ct.voprosyPath ? more(ct.voprosyPath, `Все вопросы ${ct.loc}`) : ''}`
        : `<p class="seo-sub">Вопросов ${esc(ct.loc)} пока нет — задайте первый в приложении, свои подскажут.</p>`)
      + (countryQs.length ? `<h2 class="seo-h2">Вопросы ${esc(c.loc)}</h2><div class="seo-list">${countryQs.map((q) => qItem(q)).join('')}</div>${more(c.voprosyPath || '/questions', `Все вопросы ${c.loc}`)}` : ''))
    // специалисты
    if (cats.length) {
      sec.push(`<h2 class="seo-h2" id="spetsialisty">Русскоязычные специалисты ${esc(ct.loc)}</h2><div class="seo-chips">${cats.map((k) => `<a href="${esc(ct.catPaths.get(k))}">${esc(ctx.cats[k][1])} <b>${ct.places.filter((p) => p.cat === k).length}</b></a>`).join('')}</div>`
        + cats.slice(0, 6).map((k) => {
          const list = ct.places.filter((p) => p.cat === k).sort((a, b) => b.rich - a.rich || a.name.localeCompare(b.name, 'ru'))
          return `<h3 class="seo-h3">${esc(ctx.cats[k][2])} ${esc(ct.loc)}</h3><div class="seo-list">${list.slice(0, 3).map(pItem).join('')}</div>${list.length > 3 ? more(ct.catPaths.get(k), `Все: ${ctx.cats[k][1].toLowerCase()} (${list.length})`) : ''}`
        }).join('')
        + more(ct.spravPath, `Весь справочник ${ct.loc}`))
    }
    if (evs.length) sec.push(`<h2 class="seo-h2" id="afisha">Афиша ${esc(ct.loc)}</h2><div class="seo-list">${evs.slice(0, 6).map(eItem).join('')}</div>${ct.afishaPath ? more(ct.afishaPath, `Вся афиша ${ct.loc}`) : ''}`)
    if (c.articles.length) sec.push(`<h2 class="seo-h2" id="gaydy">Гайды: ${esc(c.name)}</h2><div class="seo-list">${guidePick(c.articles, 6).map(aItem).join('')}</div>${more(c.guidePath, `Все гайды: ${c.name}`)}`)
    if (others.length) sec.push(`<h2 class="seo-h2">Другие города: ${esc(c.name)}</h2><div class="seo-chips">${others.slice(0, 24).map((x) => link(x.path, x.name)).join('')}${link(c.path, `Вся страна: ${c.name}`)}</div>`)
    sec.push(`<div class="pub-join"><p>«Свои» — приложение для русскоязычных в Европе: чат города, вопросы, справочник, объявления и встречи ${esc(ct.loc)}.</p><div class="pub-join-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a><a href="/signup" class="pub-btn">Регистрация</a></div></div>`)
    const graph = [{
      '@type': 'CollectionPage', name: h1, description, url: SITE + path, inLanguage: 'ru', isPartOf: { '@type': 'WebSite', name: 'Свои', url: SITE },
      about: { '@type': 'City', name: ct.name, containedInPlace: { '@type': 'Country', name: c.name } }, publisher: ORG,
      ...(qs.length ? { mainEntity: { '@type': 'ItemList', name: `Вопросы ${ct.loc}`, numberOfItems: qs.length, itemListElement: qs.slice(0, 10).map((q, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + q.path, name: q.title })) } } : {}),
    }, crumbsLd(crumbs)]
    pages.push({ path, priority: ct.indexable ? '0.9' : '0.5', index: ct.indexable, kind: 'city', html: staticPage({
      title, description, path, robots: robotsOf(ct.indexable), jsonld: { '@context': 'https://schema.org', '@graph': graph },
      image: og({ label: c.name, title: h1, sub: 'Вопросы · специалисты · афиша · гайды', variant: 'light' }),
      body: ctx.frame(sec.join(''), 'goroda') }) })
  }

  // ---------- страна ----------
  for (const c of model.list) {
    const path = c.path
    const qs = [...c.questions].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    const evs = [...c.events].sort((a, b) => String(a.starts_at).localeCompare(String(b.starts_at)))
    const h1 = `Русские ${c.loc}`
    const cityNames = c.hubCities.slice(0, 6).map((x) => x.name)
    const title = `${h1} — ${[c.hubCities.length ? 'города' : '', qs.length ? 'вопросы' : '', c.articles.length ? 'гайды' : '', c.places ? 'специалисты' : ''].filter(Boolean).join(', ')} | Свои`
    const description = short(`Русскоязычные ${c.loc}: ${[cityNames.length ? cityNames.join(', ') : '', qs.length ? nQ(qs.length) : '', c.articles.length ? nG(c.articles.length) + ' по документам, работе и жилью' : '', c.places ? nP(c.places) : ''].filter(Boolean).join(' · ')}.`, 158)
    const crumbs = [['Города', '/goroda/'], [c.name, null]]
    const sec = []
    sec.push(crumbsHtml(crumbs) + `<h1>${esc(h1)}</h1><p class="seo-lead">${esc(`Свои ${c.loc}: города, вопросы и ответы, гайды по документам и переезду, русскоязычные врачи, юристы и переводчики${evs.length ? ', афиша' : ''}.`)}</p>`
      + facts([[c.hubCities.length, plural(c.hubCities.length, 'город', 'города', 'городов'), '#goroda'], [qs.length, plural(qs.length, 'вопрос', 'вопроса', 'вопросов'), '#voprosy'],
        [c.articles.length, plural(c.articles.length, 'гайд', 'гайда', 'гайдов'), '#gaydy'], [c.places, plural(c.places, 'специалист', 'специалиста', 'специалистов'), c.spravPath || '#']]))
    const accs = [c.account && acctCard(c.account, `Официальный аккаунт: главное ${c.loc}`), c.news && acctCard(c.news, `Новости ${c.loc} — коротко и по делу`)].filter(Boolean)
    if (accs.length) sec.push(`<div class="seo-accts">${accs.join('')}</div>`)
    sec.push(app(`<a href="/signup" class="pub-btn">Задать вопрос</a>`))
    if (c.hubCities.length) {
      sec.push(`<h2 class="seo-h2" id="goroda">Города</h2><div class="seo-list">${c.hubCities.map((ct) => `<a class="seo-item" href="${esc(ct.path)}"><div class="seo-item-t">Русские ${esc(ct.loc)}</div>`
        + `<div class="seo-item-s">${esc([ct.questions.length && nQ(ct.questions.length), ct.places.length && nP(ct.places.length), ct.events.length && nE(ct.events.length)].filter(Boolean).join(' · '))}</div></a>`).join('')}</div>`)
    }
    if (qs.length) sec.push(`<h2 class="seo-h2" id="voprosy">Вопросы ${esc(c.loc)}</h2><div class="seo-list">${qs.slice(0, 10).map((q) => qItem(q)).join('')}</div>${more(c.voprosyPath || '/questions', `Все вопросы ${c.loc}`)}`)
    if (c.articles.length) {
      const topics = [...new Map(c.articles.map((a) => [a.topic, a])).values()]
      sec.push(`<h2 class="seo-h2" id="gaydy">Гайды ${esc(c.loc)}</h2><div class="seo-chips">${topics.map((a) => `<a href="${esc(a.topicPath)}">${esc(a.topicLabel)} <b>${c.articles.filter((x) => x.topic === a.topic).length}</b></a>`).join('')}</div>`
        + `<div class="seo-list">${guidePick(c.articles, 8).map(aItem).join('')}</div>${more(c.guidePath, `Все гайды: ${c.name}`)}`)
    }
    if (c.channels.length) sec.push(`<h2 class="seo-h2">Каналы ${esc(c.loc)}</h2><div class="seo-chips">${c.channels.map((ch) => link(ch.path, ch.topic)).join('')}</div>`)
    if (c.spravPath) sec.push(`<h2 class="seo-h2">Справочник</h2><p class="seo-sub">${esc(`Русскоязычные врачи, юристы, переводчики и учреждения ${c.loc}: ${nP(c.places)}.`)}</p>${more(c.spravPath, `Справочник: ${c.name}`)}`)
    if (evs.length) sec.push(`<h2 class="seo-h2" id="afisha">Афиша ${esc(c.loc)}</h2><div class="seo-list">${evs.slice(0, 6).map(eItem).join('')}</div>${more('/afisha/', 'Вся афиша')}`)
    sec.push(`<div class="pub-join"><p>«Свои» — приложение для русскоязычных в Европе: чаты городов, вопросы, справочник, объявления и встречи.</p><div class="pub-join-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a><a href="/signup" class="pub-btn">Регистрация</a></div></div>`)
    const graph = [{
      '@type': 'CollectionPage', name: h1, description, url: SITE + path, inLanguage: 'ru', isPartOf: { '@type': 'WebSite', name: 'Свои', url: SITE },
      about: { '@type': 'Country', name: c.name }, publisher: ORG,
      ...(c.hubCities.length ? { mainEntity: { '@type': 'ItemList', name: `Города: ${c.name}`, numberOfItems: c.hubCities.length, itemListElement: c.hubCities.map((ct, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + ct.path, name: `Русские ${ct.loc}` })) } } : {}),
    }, crumbsLd(crumbs)]
    pages.push({ path, priority: c.indexable ? '0.9' : '0.5', index: c.indexable, kind: 'country', html: staticPage({
      title, description, path, robots: robotsOf(c.indexable), jsonld: { '@context': 'https://schema.org', '@graph': graph },
      image: og({ label: 'Страна', title: h1, sub: 'Города · вопросы · гайды · справочник', variant: 'light' }),
      body: ctx.frame(sec.join(''), 'goroda') }) })
  }

  // ---------- все вопросы страны / города, по 50 на страницу ----------
  const voprosy = (base, list, { h1, loc, crumbsBase, label, scope }) => {
    const sorted = [...list].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    const total = Math.max(1, Math.ceil(sorted.length / PER_PAGE))
    for (let n = 1; n <= total; n++) {
      const path = n === 1 ? base : `${base}${n}/`
      const part = sorted.slice((n - 1) * PER_PAGE, n * PER_PAGE)
      const suffix = n > 1 ? ` — страница ${n}` : ''
      const crumbs = [...crumbsBase, ['Вопросы', n > 1 ? base : null], ...(n > 1 ? [[`Страница ${n}`, null]] : [])]
      const answered = sorted.filter((q) => q.answers_count > 0).length
      const description = short(n > 1
        ? `Вопросы русскоязычных ${loc}, страница ${n} из ${total}: ${part.slice(0, 2).map((q) => q.title).join(' · ')}`
        : `${nQ(sorted.length)} русскоязычных ${loc}, ${answered} с ответами своих: ${part.slice(0, 2).map((q) => q.title).join(' · ')}`, 158)
      const nav = total > 1 ? `<nav class="seo-pages" aria-label="Страницы">${Array.from({ length: total }, (_, i) => i + 1).map((i) => (i === n ? `<span>${i}</span>` : link(i === 1 ? base : `${base}${i}/`, String(i)))).join('')}</nav>` : ''
      const head = [n > 1 ? `<link rel="prev" href="${esc(SITE + (n === 2 ? base : `${base}${n - 1}/`))}">` : '', n < total ? `<link rel="next" href="${esc(SITE + `${base}${n + 1}/`)}">` : ''].filter(Boolean)
      pages.push({ path, priority: n === 1 ? '0.8' : '0.5', index: true, kind: 'voprosy', html: staticPage({
        title: `${h1}${suffix} — ответы своих | Свои`, description, path, head,
        jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: `${h1}${suffix}`, url: SITE + path, inLanguage: 'ru',
          mainEntity: { '@type': 'ItemList', numberOfItems: part.length, itemListElement: part.map((q, i) => ({ '@type': 'ListItem', position: (n - 1) * PER_PAGE + i + 1, url: SITE + q.path, name: q.title })) } }, crumbsLd(crumbs)] },
        image: og({ label, title: h1, sub: 'Ответы русскоязычных — тех, кто уже прошёл через это', variant: 'dark' }),
        body: ctx.frame(crumbsHtml(crumbs) + `<h1>${esc(h1)}${esc(suffix)}</h1><p class="seo-sub">${esc(`${nQ(sorted.length)} · документы, жильё, работа, врачи и переезд ${loc}`)}</p>`
          + `<div class="seo-list">${part.map((q) => qItem(q, scope === 'country')).join('')}</div>${nav}`
          + app(`<a href="/signup" class="pub-btn">Задать вопрос</a>`), 'goroda') }) })
    }
  }
  for (const c of model.list) {
    if (c.voprosyPath) voprosy(c.voprosyPath, c.questions, { h1: `Вопросы русскоязычных ${c.loc}`, loc: c.loc, crumbsBase: [['Города', '/goroda/'], [c.name, c.path]], label: `Вопросы · ${c.name}`, scope: 'country' })
    for (const ct of c.hubCities) if (ct.voprosyPath) voprosy(ct.voprosyPath, ct.questions, { h1: `Вопросы русскоязычных ${ct.loc}`, loc: ct.loc, crumbsBase: [['Города', '/goroda/'], [c.name, c.path], [ct.name, ct.path]], label: `Вопросы · ${ct.name}`, scope: 'city' })
  }

  // ---------- /goroda/ ----------
  {
    const path = '/goroda/'
    const nCities = model.list.reduce((n, c) => n + c.hubCities.length, 0)
    const description = short(`Русскоязычные в ${nCities} ${plural(nCities, 'городе', 'городах', 'городах')} Европы: ${model.popular.slice(0, 8).map((x) => x.name).join(', ')}. Вопросы, специалисты, афиша и гайды.`, 158)
    const body = ctx.frame(crumbsHtml([['Города', null]]) + '<h1>Города своих</h1>'
      + '<p class="seo-lead">Русскоязычные в Европе: выберите страну или город — там вопросы и ответы своих, русскоязычные врачи и юристы, афиша и гайды по документам.</p>'
      + `<form class="seo-search" action="/poisk/" method="get" role="search"><input type="search" name="q" placeholder="Город, вопрос или специалист" aria-label="Поиск по сайту"><button class="pub-btn pub-btn-main" type="submit">Найти</button></form>`
      + (model.popular.length ? `<h2 class="seo-h2">Популярные города</h2><div class="seo-chips">${model.popular.map((x) => link(x.path, x.name)).join('')}</div>` : '')
      + model.list.map((c) => `<h2 class="seo-h2"><a href="${esc(c.path)}">${esc(c.name)}</a></h2>`
        + (c.hubCities.length ? `<div class="seo-chips">${c.hubCities.map((ct) => `<a href="${esc(ct.path)}">${esc(ct.name)} <b>${ct.places.length + ct.questions.length + ct.events.length}</b></a>`).join('')}</div>` : `<p class="seo-sub">${link(c.path, `Русские ${c.loc}: вопросы и гайды`)}</p>`)).join('')
      + app(), 'goroda')
    pages.push({ path, priority: '0.9', index: true, kind: 'goroda', html: staticPage({
      title: 'Русскоязычные в городах Европы — вопросы, специалисты, афиша | Свои', description, path, body,
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Города своих', url: SITE + path, inLanguage: 'ru',
        mainEntity: { '@type': 'ItemList', numberOfItems: model.list.length, itemListElement: model.list.map((c, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + c.path, name: `Русские ${c.loc}` })) } },
      crumbsLd([['Города', null]])] },
      image: og({ label: 'Города', title: 'Русскоязычные в городах Европы', sub: 'Вопросы · специалисты · афиша · гайды', variant: 'light' }) }) })
  }
  return pages
}

// Сводка для главной и подвала: assets/hubs.json
export function hubsJson(model) {
  return {
    updated: new Date().toISOString(),
    goroda: '/goroda/',
    popular: model.popular.map((ct) => ({ name: ct.name, cc: ct.cc, path: ct.path, loc: ct.loc })),
    countries: model.list.map((c) => ({ cc: c.cc, name: c.name, loc: c.loc, path: c.path, voprosy: c.voprosyPath, indexable: c.indexable,
      counts: { cities: c.hubCities.length, questions: c.questions.length, guides: c.articles.length, places: c.places, events: c.events.length },
      account: c.account?.path || null, news: c.news?.path || null,
      cities: c.hubCities.map((ct) => ({ name: ct.name, loc: ct.loc, path: ct.path, voprosy: ct.voprosyPath, indexable: ct.indexable, account: ct.account?.path || null,
        counts: { questions: ct.questions.length, places: ct.places.length, events: ct.events.length } })) })),
  }
}

// Запись страниц хабов: файл переписываем только при изменении, lastmod — время последнего изменения.
// Убираем только то, что раньше создали сами (по прошлому состоянию).
export function writeHubs(ctx, pages, prevState) {
  const { ROOT, SITE, write } = ctx
  const prev = prevState || {}
  const next = {}
  const sitemap = []
  const now = new Date().toISOString()
  let changed = 0, removed = 0
  for (const p of pages) {
    const rel = `${p.path.slice(1)}index.html`
    const h = createHash('sha1').update(p.html).digest('hex').slice(0, 16)
    const was = prev[p.path]
    const exists = existsSync(join(ROOT, rel))
    const at = was && was.h === h && exists ? was.at : now
    if (!was || was.h !== h || !exists) { write(rel, p.html); changed++ }
    next[p.path] = { h, at, kind: p.kind, index: p.index }
    if (p.index) sitemap.push({ loc: SITE + p.path, lastmod: at, priority: p.priority })
  }
  for (const path of Object.keys(prev)) {
    if (next[path] || !/^\/[a-z0-9-]+\/(?:[a-z0-9-]+\/){0,3}$/.test(path)) continue
    const file = join(ROOT, `${path.slice(1)}index.html`)
    if (existsSync(file)) { rmSync(file, { force: true }); removed++ }
    for (let d = dirname(file); d.length > ROOT.length + 1; d = dirname(d)) { // пустые папки — тоже
      try { if (readdirSync(d).length) break; rmSync(d, { recursive: true, force: true }) } catch { break }
    }
  }
  return { sitemap, state: next, changed, removed }
}
