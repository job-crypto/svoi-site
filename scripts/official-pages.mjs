// «Свои» — статические страницы официального контента для гостей и Google:
//   /spravochnik/…  справочник (места официальных аккаунтов)
//   /guide/…        материалы официальных каналов и «Первые шаги»
//   /afisha/…       события официальных аккаунтов
// Страницы без приложения (только app.css + /assets/seo.css), чтобы их не перехватывал app.js.
// Данные — из anon-функций public_official_* (миграция 049). Только официальный контент.
import { existsSync, readdirSync, readFileSync, rmSync, rmdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { HELP, HELP_SUPPORT } from './help-content.mjs'

export const OFFICIAL_DIRS = ['spravochnik', 'guide', 'afisha', 'help']

// ---------- Справочники ----------

const CATS = {
  doctor: ['vrachi', 'Врачи', 'Русскоязычные врачи'],
  lawyer: ['yuristy', 'Юристы и нотариусы', 'Русскоязычные юристы и нотариусы'],
  docs: ['dokumenty', 'Документы и учреждения', 'Документы и учреждения'],
  translator: ['perevodchiki', 'Переводчики', 'Русскоязычные переводчики'],
  beauty: ['krasota', 'Красота', 'Русскоязычные мастера красоты'],
  repair: ['remont', 'Ремонт', 'Русскоязычные мастера по ремонту'],
  auto: ['avto', 'Авто', 'Русскоязычные автосервисы и автошколы'],
  kids: ['deti', 'Детям', 'Русскоязычные сады, школы и кружки для детей'],
  education: ['obrazovanie', 'Учёба и курсы', 'Русскоязычные школы и курсы'],
  food: ['kafe', 'Кафе и рестораны', 'Кафе и рестораны со своей кухней'],
  shop: ['magaziny', 'Магазины', 'Русские и восточноевропейские магазины'],
  realty: ['nedvizhimost', 'Недвижимость', 'Русскоязычные агентства недвижимости'],
  finance: ['finansy', 'Бухгалтеры и финансы', 'Русскоязычные бухгалтеры и консультанты'],
  other: ['drugoe', 'Другое', 'Другие русскоязычные специалисты'],
}
const CAT_ORDER = Object.keys(CATS)
const LD_TYPE = { doctor: 'Physician', lawyer: 'Attorney', docs: 'GovernmentOffice', food: 'Restaurant', shop: 'Store',
  beauty: 'BeautySalon', auto: 'AutoRepair', realty: 'RealEstateAgent', finance: 'AccountingService' }

const TOPICS = {
  first_steps: ['pervye-shagi', 'Первые шаги'],
  docs: ['dokumenty', 'Документы и ВНЖ'],
  work: ['rabota', 'Работа'],
  housing: ['zhile', 'Жильё'],
  health: ['zdorove', 'Здоровье'],
  kids: ['deti-i-shkola', 'Дети и школа'],
  money: ['dengi-i-nalogi', 'Деньги и налоги'],
}
const TOPIC_ORDER = Object.keys(TOPICS)

// Город в предложном падеже: «в Берлине», «во Франкфурте-на-Майне», «в Валенсии»
const CITY_IN = { 'Франкфурт-на-Майне': 'Франкфурте-на-Майне', 'Карловы Вары': 'Карловых Варах', 'Санта-Крус-де-Тенерифе': 'Санта-Крус-де-Тенерифе' }
function locative(n) {
  if (CITY_IN[n]) return CITY_IN[n]
  if (/\s/.test(n) || /[^а-яё-]/i.test(n)) return n
  if (n.includes('-')) { const p = n.split('-'); p[p.length - 1] = locative(p[p.length - 1]); return p.join('-') }
  if (/ия$/i.test(n)) return `${n.slice(0, -1)}и`
  if (/[аяьй]$/i.test(n)) return `${n.slice(0, -1)}е`
  if (/[оеиуюэы]$/i.test(n)) return n
  return `${n}е`
}
export const inCity = (n) => { const w = locative(n); return `${/^[вф][^аеёиоуыэюя]/i.test(w) ? 'во' : 'в'} ${w}` }

export const TZ = { PT: 'Europe/Lisbon', GB: 'Europe/London', IE: 'Europe/Dublin', CY: 'Asia/Nicosia', GR: 'Europe/Athens', FI: 'Europe/Helsinki',
  BG: 'Europe/Sofia', RO: 'Europe/Bucharest', LT: 'Europe/Vilnius', LV: 'Europe/Riga', EE: 'Europe/Tallinn' }

// ---------- Событие для поисковиков (schema.org Event) — общее для /afisha/… и /events/<id> ----------
// Только реальные данные, ничего не додумываем. Статуса и окончания в базе пока нет: отменённое событие
// снимается (is_removed) и пропадает с сайта, поэтому всё опубликованное — «по плану» (EventScheduled).
// Если база начнёт отдавать status / ends_at / duration_min — они подхватятся здесь сами.
const EVENT_STATUS = { scheduled: 'EventScheduled', cancelled: 'EventCancelled', canceled: 'EventCancelled',
  postponed: 'EventPostponed', rescheduled: 'EventRescheduled', moved_online: 'EventMovedOnline' }
export const eventStatus = (e) => `https://schema.org/${EVENT_STATUS[String(e?.status || '').toLowerCase()] || 'EventScheduled'}`
export function eventEnd(e) {
  const start = Date.parse(e?.starts_at)
  if (!(start > 0)) return null
  const end = Date.parse(e?.ends_at)
  if (end > start) return new Date(end).toISOString()
  const min = Number(e?.duration_min)
  return min > 0 && min <= 7 * 24 * 60 ? new Date(start + min * 60000).toISOString() : null
}
// Организатор официального события. Афиша: из строки описания «Организатор — <название>, билеты — <ссылка>»
// (её пишет content/afisha/build_sql.py из поля organizer); «указан на странице билетов» — неизвестен: не указываем.
// «Свои» ставим, только если в описании нет пометки «Свои» не организатор (так помечено каждое событие афиши).
export function officialOrganizer(description, org) {
  const text = String(description || '')
  const m = /^Организатор — (.+), билеты — https?:\/\/\S+\s*$/m.exec(text)
  const name = m ? m[1].trim() : ''
  if (name && !/указан на странице/i.test(name)) return { '@type': 'Organization', name }
  return /«Свои» не организатор/i.test(text) ? null : org
}
export const httpsImage = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>\\]+$/i.test(u) ? u : null)

export async function buildOfficial(ctx) {
  const { SITE, rpc, write, page, esc, short, json, date, plural, country, slugify, ROOT, prevState } = ctx
  const chHref = (id) => (ctx.channelHref && ctx.channelHref(id)) || `/c/${id}` // короткая ссылка канала, если есть
  const keep = new Set()
  const pages = [] // { path, html, priority }
  // Сводка для хабов городов и стран (scripts/hubs.mjs): что есть и по каким адресам
  const index = { cats: CATS, catOrder: CAT_ORDER, topics: TOPICS, places: [], events: [], articles: [], cSlug: null }

  // ---------- общее ----------
  const cSlug = (cc) => slugify(country(cc)) || cc.toLowerCase()
  const cName = (cc) => country(cc)
  const link = (href, text, cls = '') => `<a href="${esc(href)}"${cls ? ` class="${cls}"` : ''}>${esc(text)}</a>`
  const extLink = (href, text) => `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(text)}</a>`
  const host = (u) => { try { return new URL(u).host.replace(/^www\./, '') } catch { return u } }
  const isUrl = (u) => /^https?:\/\/[^\s]+$/i.test(String(u || '').trim())
  const linkify = (text) => esc(text).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»"]/g, (u) => `<a href="${u}" target="_blank" rel="noopener nofollow">${u}</a>`)
  const crumbsHtml = (items) => `<nav class="seo-crumbs" aria-label="Навигация">${items.map(([t, h], i) => (i ? '<span aria-hidden="true">›</span>' : '') + (h ? link(h, t) : `<span>${esc(t)}</span>`)).join('')}</nav>`
  const crumbsLd = (items) => ({ '@type': 'BreadcrumbList', itemListElement: items.map(([t, h], i) => ({ '@type': 'ListItem', position: i + 1, name: t, ...(h ? { item: SITE + h } : {}) })) })
  const ORG = { '@type': 'Organization', name: 'Свои', url: SITE, logo: `${SITE}/assets/pwa/icon-512.png` }

  function frame(inner, active, { events } = {}) {
    const nav = [['/goroda/', 'Города', 'goroda'], ['/spravochnik/', 'Справочник', 'spravochnik'], ['/guide/', 'Гайды', 'guide'], ['/questions', 'Вопросы', 'questions'],
      ...(events ? [['/afisha/', 'Афиша', 'afisha']] : [])]
    return `<div class="pub seo"><header class="pub-top"><a href="/" class="pub-brand" aria-label="Свои — на главную"><img src="/assets/svoi-logo.png" alt="Свои" width="93" height="26"></a>`
      + `<nav class="seo-nav">${nav.map(([h, t, k]) => `<a href="${h}"${k === active ? ' class="on"' : ''}>${t}</a>`).join('')}</nav><span class="grow"></span>`
      + `<a href="/login" class="pub-btn">Войти</a><a href="/signup" class="pub-btn pub-btn-main">Регистрация</a></header>`
      + `<main class="pub-main">${inner}</main>`
      + `<footer class="pub-foot"><div><b>Свои</b> — русскоязычные в Европе помогают друг другу: вопросы, справочник, объявления, встречи и чаты городов.</div><!--FOOT-CITIES-->`
      + `<div class="pub-foot-links"><a href="/goroda/">Города</a><a href="/spravochnik/">Справочник</a><a href="/guide/">Гайды</a><a href="/get/">Скачать приложение</a><a href="/help/">Помощь</a><a href="/support/">Поддержка</a><a href="/privacy/">Конфиденциальность</a><a href="/terms/">Условия</a></div></footer></div>`
  }
  const appButtons = (webPath, webText = 'Открыть на сайте') => `<div class="seo-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a>${webPath ? `<a href="${esc(webPath)}" class="pub-btn">${esc(webText)}</a>` : ''}</div>`

  // og — подпись для картинки соцсетей 1200×630 (scripts/og.mjs); своя картинка события (image) важнее
  function emit(path, { title, description, jsonld, body, priority, ogType = 'website', image, og }) {
    const ogUrl = !image && og && ctx.og ? ctx.og(og) : null
    let html = page({ title, description, path, jsonld, body, ogType, image: image || ogUrl || undefined, bigImage: !!ogUrl })
    html = ctx.toStatic ? ctx.toStatic(html) : html.replace(/\s*<script type="module"[^>]*src="\/app\/assets\/app\.js"><\/script>/, '')
    if (!html.includes('href="/assets/seo.css"')) html = html.replace('</head>', '  <link rel="stylesheet" href="/assets/seo.css">\n</head>')
    pages.push({ path, html, priority })
  }

  async function listAll(fn) {
    const out = []
    for (let offset = 0; offset < 100000; offset += 1000) {
      const part = await rpc(fn, { p_offset: offset, p_limit: 1000 })
      out.push(...part)
      if (part.length < 1000) break
    }
    return out
  }

  const [places, guides, events] = await Promise.all([
    listAll('public_official_places'), listAll('public_official_guides'), listAll('public_official_events')])
  const hasEvents = events.length > 0

  // =====================================================================
  //  Справочник
  // =====================================================================
  function parsePlace(p) {
    const lines = String(p.description || '').split('\n')
    const di = lines.findIndex((l) => /^Из открытых источников/.test(l.trim()))
    const disclaimer = di >= 0 ? lines.slice(di).join('\n').trim() : ''
    const out = { specialty: '', note: [], langs: '', email: '', source: '', checked: '', office: '', disclaimer }
    for (const raw of (di >= 0 ? lines.slice(0, di) : lines)) {
      const l = raw.trim()
      if (!l) continue
      let m
      if ((m = l.match(/^Языки:\s*(.+)$/))) out.langs = m[1].replace(/[.\s]+$/, '')
      else if ((m = l.match(/^Почта:\s*(\S+@\S+)/))) out.email = m[1]
      else if ((m = l.match(/^Источник:\s*(\S+)(?:\s*\(проверено\s*([\d.]+)\))?/))) { out.source = m[1]; out.checked = m[2] || '' }
      else if (/^Добавлено командой/.test(l)) out.office = l
      else if (!out.specialty) out.specialty = l.replace(/\.$/, '')
      else out.note.push(l)
    }
    return out
  }

  const byCountry = new Map() // cc -> Map(city -> Map(cat -> [places]))
  for (const p of places) {
    if (!CATS[p.category]) p.category = 'other'
    const cc = String(p.country).toUpperCase()
    if (!byCountry.has(cc)) byCountry.set(cc, new Map())
    const cities = byCountry.get(cc)
    if (!cities.has(p.city)) cities.set(p.city, new Map())
    const cats = cities.get(p.city)
    if (!cats.has(p.category)) cats.set(p.category, [])
    cats.get(p.category).push(p)
  }
  const countryList = [...byCountry.keys()].sort((a, b) => cName(a).localeCompare(cName(b), 'ru'))
  const cityPath = (cc, city) => `/spravochnik/${cSlug(cc)}/${slugify(city)}/`
  const catPath = (cc, city, cat) => `${cityPath(cc, city)}${CATS[cat][0]}/`
  const placeSlugs = new Map()
  for (const [cc, cities] of byCountry) for (const [city, cats] of cities) for (const [cat, list] of cats) {
    const used = new Set()
    list.sort((a, b) => a.name.localeCompare(b.name, 'ru'))
    for (const p of list) {
      let s = slugify(p.name) || 'zapis'
      if (used.has(s)) s = `${s}-${String(p.id).slice(0, 6)}`
      used.add(s)
      placeSlugs.set(p.id, `${catPath(cc, city, cat)}${s}/`)
    }
  }
  const countPlaces = (cats) => [...cats.values()].reduce((n, l) => n + l.length, 0)
  index.cSlug = cSlug
  for (const [cc, cities] of byCountry) for (const [city, cats] of cities) for (const [cat, list] of cats) for (const p of list) {
    const x = parsePlace(p)
    index.places.push({ id: p.id, cc, city, cat, name: p.name, specialty: x.specialty, langs: x.langs, path: placeSlugs.get(p.id),
      catPath: catPath(cc, city, cat), cityPath: cityPath(cc, city), countryPath: `/spravochnik/${cSlug(cc)}/`,
      rich: (p.phone ? 1 : 0) + (p.address ? 1 : 0) + (isUrl(p.link) ? 1 : 0) + (x.langs ? 1 : 0) })
  }
  const nPlaces = (n) => `${n} ${plural(n, 'запись', 'записи', 'записей')}`

  if (places.length) {
    // /spravochnik/
    const rows = countryList.map((cc) => {
      const cities = byCountry.get(cc)
      const n = [...cities.values()].reduce((s, c) => s + countPlaces(c), 0)
      return `<a class="seo-item" href="/spravochnik/${cSlug(cc)}/"><div class="seo-item-t">${esc(cName(cc))}</div><div class="seo-item-s">${esc([...cities.keys()].sort((a, b) => a.localeCompare(b, 'ru')).join(', '))} · ${nPlaces(n)}</div></a>`
    }).join('')
    const crumbs = [['Справочник', null]]
    emit('/spravochnik/', {
      title: 'Справочник русскоязычных специалистов в Европе — Свои',
      description: 'Русскоязычные врачи, юристы, нотариусы, переводчики и учреждения в городах Европы. Из официальных реестров и сайтов специалистов.',
      priority: '0.7', og: { label: 'Справочник', title: 'Русскоязычные специалисты в Европе', sub: 'Врачи, юристы, переводчики, учреждения', variant: 'light' },
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Справочник «Свои»', url: `${SITE}/spravochnik/` }, crumbsLd(crumbs)] },
      body: frame(`<h1>Справочник своих</h1><p class="seo-lead">Русскоязычные врачи, юристы, нотариусы, переводчики и полезные учреждения в городах Европы. Данные — из официальных реестров и сайтов самих специалистов.</p>`
        + `<div class="seo-list">${rows}</div>` + appButtons('/directory', 'Справочник на сайте'), 'spravochnik', { events: hasEvents }),
    })

    for (const cc of countryList) {
      const cities = byCountry.get(cc)
      const cityNames = [...cities.keys()].sort((a, b) => countPlaces(cities.get(b)) - countPlaces(cities.get(a)) || a.localeCompare(b, 'ru'))
      // /spravochnik/<страна>/
      const crumbsC = [['Справочник', '/spravochnik/'], [cName(cc), null]]
      emit(`/spravochnik/${cSlug(cc)}/`, {
        title: `Русскоязычные специалисты: ${cName(cc)} — справочник «Свои»`,
        description: short(`Русскоязычные врачи, юристы, переводчики и учреждения: ${cName(cc)}. ${cityNames.join(', ')}.`),
        priority: '0.7', og: { label: 'Справочник', title: `Русскоязычные специалисты: ${cName(cc)}`, sub: cityNames.slice(0, 4).join(', '), variant: 'light' },
        jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: `Справочник: ${cName(cc)}`, url: `${SITE}/spravochnik/${cSlug(cc)}/` }, crumbsLd(crumbsC)] },
        body: frame(crumbsHtml(crumbsC) + `<h1>${esc(cName(cc))}: справочник своих</h1><p class="seo-sub">Выберите город.</p>`
          + `<div class="seo-list">${cityNames.map((city) => {
            const cats = cities.get(city)
            return `<a class="seo-item" href="${esc(cityPath(cc, city))}"><div class="seo-item-t">${esc(city)}</div><div class="seo-item-s">${esc(CAT_ORDER.filter((k) => cats.has(k)).map((k) => CATS[k][1]).join(', '))} · ${nPlaces(countPlaces(cats))}</div></a>`
          }).join('')}</div>`, 'spravochnik', { events: hasEvents }),
      })

      for (const city of cityNames) {
        const cats = cities.get(city)
        const catKeys = CAT_ORDER.filter((k) => cats.has(k))
        const chips = (active) => `<div class="seo-chips">${catKeys.map((k) => `<a href="${esc(catPath(cc, city, k))}"${k === active ? ' class="on"' : ''}>${esc(CATS[k][1])} <b>${cats.get(k).length}</b></a>`).join('')}</div>`
        const item = (p) => { const x = parsePlace(p); return `<a class="seo-item" href="${esc(placeSlugs.get(p.id))}"><div class="seo-item-t">${esc(p.name)}</div><div class="seo-item-s">${esc([x.specialty, x.langs && `Языки: ${x.langs}`].filter(Boolean).join(' · '))}</div></a>` }
        // /spravochnik/<страна>/<город>/
        const crumbsCity = [['Справочник', '/spravochnik/'], [cName(cc), `/spravochnik/${cSlug(cc)}/`], [city, null]]
        // Одна картинка для соцсетей на город: её же берут страницы категорий и записей (иначе — сотни почти одинаковых файлов)
        const ogCity = { label: 'Справочник', title: `Русскоязычные специалисты ${inCity(city)}`, sub: `${city}, ${cName(cc)}`, variant: 'light' }
        emit(cityPath(cc, city), {
          title: `Русскоязычные специалисты ${inCity(city)} — справочник «Свои»`,
          description: short(`${catKeys.map((k) => CATS[k][1]).join(', ')} ${inCity(city)}, говорят по-русски. Адреса, телефоны и источники.`),
          priority: '0.7', og: ogCity,
          jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: `Справочник: ${city}`, url: SITE + cityPath(cc, city) }, crumbsLd(crumbsCity)] },
          body: frame(crumbsHtml(crumbsCity) + `<h1>Русскоязычные специалисты ${esc(inCity(city))}</h1>${chips(null)}`
            + catKeys.map((k) => `<h2 class="seo-h2">${esc(CATS[k][1])}</h2><div class="seo-list">${cats.get(k).map(item).join('')}</div>`).join('')
            + `<!--HUB:${cc}|${city}-->` + appButtons('/directory', 'Справочник на сайте'), 'spravochnik', { events: hasEvents }),
        })

        for (const k of catKeys) {
          const list = cats.get(k)
          const path = catPath(cc, city, k)
          const h1 = `${CATS[k][2]} ${inCity(city)}`
          const crumbsCat = [['Справочник', '/spravochnik/'], [cName(cc), `/spravochnik/${cSlug(cc)}/`], [city, cityPath(cc, city)], [CATS[k][1], null]]
          const ogCat = ogCity
          emit(path, {
            title: `${h1} — справочник «Свои»`, og: ogCat,
            description: short(`${h1}: ${list.slice(0, 4).map((p) => p.name).join(', ')}${list.length > 4 ? ' и другие' : ''}. Адреса, телефоны, источники.`),
            priority: '0.7',
            jsonld: { '@context': 'https://schema.org', '@graph': [
              { '@type': 'ItemList', name: h1, numberOfItems: list.length, itemListElement: list.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + placeSlugs.get(p.id), name: p.name })) },
              crumbsLd(crumbsCat)] },
            body: frame(crumbsHtml(crumbsCat) + `<h1>${esc(h1)}</h1>${chips(k)}<div class="seo-list">${list.map(item).join('')}</div>`
              + `<div class="seo-note">Из открытых источников. «Свои» не проверяли лично и не рекомендуют.\nЭто вы? Напишите в поддержку — исправим или уберём.</div>`
              + `<!--HUB:${cc}|${city}-->` + appButtons('/directory', 'Справочник на сайте'), 'spravochnik', { events: hasEvents }),
          })

          // /spravochnik/<страна>/<город>/<категория>/<запись>/
          for (const p of list) {
            const x = parsePlace(p)
            const pPath = placeSlugs.get(p.id)
            const crumbsP = [...crumbsCat.slice(0, 3), [CATS[k][1], path], [p.name, null]]
            const kv = [
              x.langs && ['Языки', esc(x.langs)],
              p.address && ['Адрес', `${esc(p.address)}<br><a href="${esc(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name}, ${p.address}`)}`)}" target="_blank" rel="noopener">Открыть на карте</a>`],
              p.phone && ['Телефон', `<a href="tel:${esc(p.phone.replace(/[^\d+]/g, ''))}">${esc(p.phone)}</a>`],
              x.email && ['Почта', `<a href="mailto:${esc(x.email)}">${esc(x.email)}</a>`],
              isUrl(p.link) && ['Сайт', extLink(p.link, host(p.link))],
            ].filter(Boolean)
            const others = list.filter((o) => o.id !== p.id).slice(0, 6)
            const ldType = LD_TYPE[k] || 'LocalBusiness'
            const twin = list.some((o) => o.id !== p.id && o.name === p.name) // сеть с несколькими адресами — в заголовок добавляем адрес
            emit(pPath, {
              title: `${p.name}${twin && p.address ? `, ${short(p.address, 40)}` : ''} — ${CATS[k][1].toLowerCase()}, ${city} · Свои`,
              description: short(`${p.name}, ${city}: ${[x.specialty, x.note[0], x.langs && `Языки: ${x.langs}`, p.address].filter(Boolean).join('. ')}`),
              priority: '0.6', ogType: 'article', og: ogCat,
              jsonld: { '@context': 'https://schema.org', '@graph': [{
                '@type': ldType, name: p.name, url: SITE + pPath,
                ...(x.specialty ? { description: short([x.specialty, ...x.note].join(' '), 300) } : {}),
                ...(p.address ? { address: { '@type': 'PostalAddress', streetAddress: p.address, addressLocality: city, addressCountry: cc } } : {}),
                ...(p.phone ? { telephone: p.phone } : {}), ...(x.email ? { email: x.email } : {}),
                ...(isUrl(p.link) ? { sameAs: [p.link] } : {}),
                ...(x.langs ? { knowsLanguage: x.langs.split(/,\s*/) } : {}),
              }, crumbsLd(crumbsP)] },
              body: frame(crumbsHtml(crumbsP) + `<article><h1>${esc(p.name)}</h1>`
                + `<p class="seo-sub">${esc(CATS[k][1])} · ${esc(city)}, ${esc(cName(cc))}</p>`
                + (x.specialty ? `<p class="seo-lead">${esc(x.specialty)}</p>` : '')
                + (x.note.length ? `<div class="seo-text">${x.note.map((l) => `<p>${linkify(l)}</p>`).join('')}</div>` : '')
                + (kv.length ? `<dl class="seo-kv">${kv.map(([kk, v]) => `<div><dt>${kk}</dt><dd>${v}</dd></div>`).join('')}</dl>` : '')
                + (x.source || x.office ? `<div class="seo-src">${x.source ? `Источник: ${isUrl(x.source) ? extLink(x.source, host(x.source)) : esc(x.source)}${x.checked ? ` (проверено ${esc(x.checked)})` : ''}` : ''}${x.office ? `<div>${esc(x.office)}</div>` : ''}</div>` : '')
                + (x.disclaimer ? `<div class="seo-note">${esc(x.disclaimer)}</div>` : '')
                + appButtons(`/directory/${p.id}`)
                + (others.length ? `<h2 class="seo-h2">Ещё ${esc(CATS[k][1].toLowerCase())} ${esc(inCity(city))}</h2><div class="seo-list">${others.map(item).join('')}</div>` : '')
                + '</article>', 'spravochnik', { events: hasEvents }),
            })
          }
        }
      }
    }
  }

  // =====================================================================
  //  Гайды
  // =====================================================================
  function parsePost(g) {
    const lines = String(g.body || '').replace(/\r/g, '').split('\n')
    const title = (lines.shift() || '').replace(/^[#*\s]+|[*\s]+$/g, '').trim()
    const si = lines.findIndex((l) => /^\s*Источники:?\s*$/i.test(l))
    const srcLines = si >= 0 ? lines.slice(si + 1) : []
    const text = (si >= 0 ? lines.slice(0, si) : lines).join('\n').trim()
    const paras = text.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean)
    const sources = srcLines.map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(.*?)\s*[—–-]\s*(https?:\/\/\S+)\s*$/) || l.match(/^()(https?:\/\/\S+)$/)
      return m ? { title: m[1] || host(m[2]), url: m[2] } : null
    }).filter(Boolean)
    return { title, summary: paras[0] || '', paras: paras.slice(1), sources }
  }
  const paraHtml = (p) => {
    const ls = p.split('\n').map((l) => l.trim()).filter(Boolean)
    if (ls.length > 1 && ls.every((l) => /^[—•\-–]\s+/.test(l))) return `<ul>${ls.map((l) => `<li>${linkify(l.replace(/^[—•\-–]\s+/, ''))}</li>`).join('')}</ul>`
    return `<p>${ls.map(linkify).join('<br>')}</p>`
  }

  const articles = [] // { cc, topic, slug, path, title, summary, paras, sources, at, created, kind, channel_id, channel_title, board_post_id, link }
  for (const g of guides) {
    const cc = String(g.country || '').toUpperCase()
    if (!cc) continue
    let topic = g.topic
    let parsed
    if (g.kind === 'step') {
      parsed = { title: g.title, summary: '', paras: String(g.body || '').split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean), sources: isUrl(g.link) ? [{ title: host(g.link), url: g.link }] : [] }
      topic = 'first_steps'
    } else {
      parsed = parsePost(g)
      if (!TOPICS[topic]) {
        const t = String(g.channel_title || '').split('·').pop().trim()
        topic = slugify(t) || 'raznoe'
        if (!TOPICS[topic]) TOPICS[topic] = [topic, t || 'Разное']
      }
    }
    if (!parsed.title || parsed.title.length < 3) continue
    articles.push({ ...parsed, cc, topic, kind: g.kind, id: g.id, at: g.at, created: g.created_at, sort: g.sort || 0,
      channel_id: g.channel_id, channel_title: g.channel_title, board_post_id: g.board_post_id })
  }
  const gCountries = [...new Set(articles.map((a) => a.cc))].sort((a, b) => cName(a).localeCompare(cName(b), 'ru'))
  const topicPath = (cc, t) => `/guide/${cSlug(cc)}/${TOPICS[t][0]}/`
  const topicsOf = (cc) => { const s = new Set(articles.filter((a) => a.cc === cc).map((a) => a.topic)); return [...TOPIC_ORDER.filter((t) => s.has(t)), ...[...s].filter((t) => !TOPIC_ORDER.includes(t))] }
  for (const cc of gCountries) for (const t of topicsOf(cc)) {
    const used = new Set()
    const list = articles.filter((a) => a.cc === cc && a.topic === t).sort((a, b) => (a.kind === 'step' ? a.sort - b.sort : 0) || String(a.created).localeCompare(String(b.created)))
    for (const a of list) {
      let s = slugify(a.title) || 'material'
      if (used.has(s)) s = `${s}-${String(a.id).slice(0, 6)}`
      used.add(s)
      a.path = `${topicPath(cc, t)}${s}/`
    }
  }
  const canonicalFor = new Map(articles.filter((a) => a.board_post_id).map((a) => [a.board_post_id, a.path]))
  for (const a of articles) if (a.kind === 'post' && a.id) canonicalFor.set(a.id, a.path) // пост официального канала /c/<handle>/<id>/ — копия гайда
  for (const a of articles) {
    if (a.path) index.articles.push({ cc: a.cc, topic: a.topic, topicLabel: TOPICS[a.topic]?.[1] || '', topicPath: topicPath(a.cc, a.topic),
      countryPath: `/guide/${cSlug(a.cc)}/`, title: a.title, summary: short(a.summary || a.paras[0] || '', 200), path: a.path, kind: a.kind, sort: a.sort, created: a.created })
  }
  const aItem = (a) => `<a class="seo-item" href="${esc(a.path)}"><div class="seo-item-t">${esc(a.title)}</div>${a.summary || a.paras[0] ? `<div class="seo-item-s">${esc(short(a.summary || a.paras[0], 160))}</div>` : ''}</a>`

  if (articles.length) {
    const crumbsG = [['Гайды', null]]
    emit('/guide/', {
      title: 'Гайды для русскоязычных в Европе: документы, работа, жильё — Свои',
      description: 'Как получить ВНЖ, налоговый номер, найти врача и жильё в Европе: короткие гайды команды «Свои» по официальным источникам.',
      priority: '0.8', og: { label: 'Гайды', title: 'Гайды для русскоязычных в Европе', sub: 'Документы, работа, жильё, здоровье' },
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Гайды «Свои»', url: `${SITE}/guide/` }, crumbsLd(crumbsG)] },
      body: frame(`<h1>Гайды для своих</h1><p class="seo-lead">Документы, работа, жильё, здоровье, деньги и школа — коротко и по официальным источникам. Выберите страну.</p>`
        + `<div class="seo-list">${gCountries.map((cc) => `<a class="seo-item" href="/guide/${cSlug(cc)}/"><div class="seo-item-t">${esc(cName(cc))}</div><div class="seo-item-s">${esc(topicsOf(cc).map((t) => TOPICS[t][1]).join(', '))}</div></a>`).join('')}</div>`, 'guide', { events: hasEvents }),
    })
    for (const cc of gCountries) {
      const ts = topicsOf(cc)
      const chips = (active) => `<div class="seo-chips">${ts.map((t) => `<a href="${esc(topicPath(cc, t))}"${t === active ? ' class="on"' : ''}>${esc(TOPICS[t][1])} <b>${articles.filter((a) => a.cc === cc && a.topic === t).length}</b></a>`).join('')}</div>`
      const crumbsC = [['Гайды', '/guide/'], [cName(cc), null]]
      emit(`/guide/${cSlug(cc)}/`, {
        title: `${cName(cc)}: гайды для русскоязычных — документы, работа, жильё · Свои`,
        description: short(`${cName(cc)} для своих: ${ts.map((t) => TOPICS[t][1].toLowerCase()).join(', ')}. Коротко и по официальным источникам.`),
        priority: '0.8', og: { label: 'Гайды', title: `${cName(cc)}: гайды для своих`, sub: 'Документы, работа, жильё, здоровье' },
        jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: `Гайды: ${cName(cc)}`, url: `${SITE}/guide/${cSlug(cc)}/` }, crumbsLd(crumbsC)] },
        body: frame(crumbsHtml(crumbsC) + `<h1>${esc(cName(cc))}: гайды для своих</h1>${chips(null)}<!--HUBC:${cc}-->`
          + ts.map((t) => `<h2 class="seo-h2">${esc(TOPICS[t][1])}</h2><div class="seo-list">${articles.filter((a) => a.cc === cc && a.topic === t).slice(0, 8).map(aItem).join('')}</div>`
            + (articles.filter((a) => a.cc === cc && a.topic === t).length > 8 ? `<p><a class="pub-btn" href="${esc(topicPath(cc, t))}">Все материалы: ${esc(TOPICS[t][1].toLowerCase())}</a></p>` : '')).join(''), 'guide', { events: hasEvents }),
      })
      for (const t of ts) {
        const list = articles.filter((a) => a.cc === cc && a.topic === t)
        const crumbsT = [['Гайды', '/guide/'], [cName(cc), `/guide/${cSlug(cc)}/`], [TOPICS[t][1], null]]
        emit(topicPath(cc, t), {
          title: `${TOPICS[t][1]} — ${cName(cc)}: гайды для русскоязычных · Свои`,
          description: short(`${TOPICS[t][1]}, ${cName(cc)}: ${list.slice(0, 3).map((a) => a.title).join(' · ')}`),
          priority: '0.8', og: { label: `Гайды · ${cName(cc)}`, title: `${TOPICS[t][1]}: ${cName(cc)}`, sub: 'Коротко и по официальным источникам' },
          jsonld: { '@context': 'https://schema.org', '@graph': [
            { '@type': 'ItemList', name: `${TOPICS[t][1]} — ${cName(cc)}`, itemListElement: list.map((a, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + a.path, name: a.title })) },
            crumbsLd(crumbsT)] },
          body: frame(crumbsHtml(crumbsT) + `<h1>${esc(TOPICS[t][1])}: ${esc(cName(cc))}</h1>${chips(t)}<div class="seo-list">${list.map(aItem).join('')}</div>`
            + appButtons(t === 'first_steps' ? '/steps' : null), 'guide', { events: hasEvents }),
        })
        for (const a of list) {
          const crumbsA = [...crumbsT.slice(0, 2), [TOPICS[t][1], topicPath(cc, t)], [a.title, null]]
          const others = list.filter((o) => o !== a).slice(0, 6)
          const isQ = /\?\s*$/.test(a.title)
          const answerText = [a.summary, ...a.paras].filter(Boolean).join('\n\n')
          const graph = [{
            '@type': 'Article', headline: short(a.title, 110), description: short(a.summary || a.paras[0] || a.title, 300),
            datePublished: a.created, dateModified: a.at || a.created, inLanguage: 'ru', mainEntityOfPage: SITE + a.path,
            author: ORG, publisher: ORG,
            ...(a.sources.length ? { citation: a.sources.map((s) => s.url) } : {}),
          }, crumbsLd(crumbsA)]
          if (isQ && answerText) graph.push({ '@type': 'FAQPage', mainEntity: [{ '@type': 'Question', name: a.title, acceptedAnswer: { '@type': 'Answer', text: short(answerText, 3000) } }] })
          emit(a.path, {
            title: `${a.title} — ${cName(cc)} · Свои`,
            description: short(a.summary || a.paras[0] || a.title),
            priority: '0.8', ogType: 'article', og: { label: `Гайд · ${cName(cc)}`, title: a.title, sub: TOPICS[t][1] },
            jsonld: { '@context': 'https://schema.org', '@graph': graph },
            body: frame(crumbsHtml(crumbsA) + `<article><h1>${esc(a.title)}</h1>`
              + (a.summary ? `<p class="seo-lead">${linkify(a.summary)}</p>` : '')
              + `<div class="seo-text">${a.paras.map(paraHtml).join('')}</div>`
              + (a.sources.length ? `<div class="seo-src"><b>Источники</b><ul>${a.sources.map((s) => `<li>${extLink(s.url, s.title)}</li>`).join('')}</ul></div>` : '')
              + `<div class="seo-by">${a.kind === 'post' && a.channel_id ? `Канал ${link(chHref(a.channel_id), a.channel_title || 'Свои')}` : 'Команда «Свои»'} · обновлено ${esc(date(a.at || a.created))}</div>`
              + `<div class="seo-note">Правила меняются. Перед подачей документов проверьте актуальные условия на официальном сайте ведомства.</div>`
              + appButtons(a.kind === 'post' && a.channel_id ? chHref(a.channel_id) : '/steps', a.kind === 'post' ? 'Канал на сайте' : 'Первые шаги на сайте')
              + (others.length ? `<h2 class="seo-h2">Ещё: ${esc(TOPICS[t][1].toLowerCase())}</h2><div class="seo-list">${others.map(aItem).join('')}</div>` : '')
              + `<h2 class="seo-h2">Другие темы</h2><div class="seo-chips">${ts.filter((x) => x !== t).map((x) => link(topicPath(cc, x), TOPICS[x][1])).join('')}${byCountry.has(cc) ? link(`/spravochnik/${cSlug(cc)}/`, `Справочник: ${cName(cc)}`) : ''}<!--HUBCHIP:${cc}--></div>`
              + '</article>', 'guide', { events: hasEvents }),
          })
        }
      }
    }
  }

  // =====================================================================
  //  Афиша
  // =====================================================================
  if (hasEvents) {
    const evCities = new Map()
    for (const e of events) {
      const key = `${String(e.country).toUpperCase()}|${e.city}`
      if (!evCities.has(key)) evCities.set(key, [])
      evCities.get(key).push(e)
    }
    const when = (e) => new Date(e.starts_at).toLocaleString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: TZ[String(e.country).toUpperCase()] || 'Europe/Berlin' })
    const ecPath = (city) => `/afisha/${slugify(city)}/`
    const evPaths = new Map()
    for (const [, list] of evCities) {
      const used = new Set()
      for (const e of list) {
        let s = slugify(e.title) || 'sobytie'
        if (used.has(s)) s = `${s}-${String(e.id).slice(0, 6)}`
        used.add(s)
        evPaths.set(e.id, `${ecPath(e.city)}${s}/`)
      }
    }
    for (const e of events) index.events.push({ id: e.id, cc: String(e.country).toUpperCase(), city: e.city, title: e.title, place: e.place || '',
      starts_at: e.starts_at, when: when(e), path: evPaths.get(e.id), cityPath: ecPath(e.city) })
    const eItem = (e) => `<a class="seo-item" href="${esc(evPaths.get(e.id))}"><div class="seo-date">${esc(when(e))}</div><div class="seo-item-t">${esc(e.title)}</div><div class="seo-item-s">${esc([e.place, e.city].filter(Boolean).join(', '))}</div></a>`
    const cityKeys = [...evCities.keys()].sort((a, b) => evCities.get(b).length - evCities.get(a).length)
    const crumbsE = [['Афиша', null]]
    emit('/afisha/', {
      title: 'Афиша для русскоязычных в Европе: концерты, спектакли, встречи — Свои',
      description: short(`Русскоязычные концерты, спектакли и лекции: ${cityKeys.map((k) => k.split('|')[1]).join(', ')}.`),
      priority: '0.7', og: { label: 'Афиша', title: 'Афиша для русскоязычных в Европе', sub: 'Концерты, спектакли, встречи', variant: 'light' },
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Афиша «Свои»', url: `${SITE}/afisha/` }, crumbsLd(crumbsE)] },
      body: frame(`<h1>Афиша для своих</h1><p class="seo-lead">Русскоязычные концерты, спектакли и лекции в городах Европы. Билеты — у организаторов.</p>`
        + `<div class="seo-chips">${cityKeys.map((k) => { const city = k.split('|')[1]; return `<a href="${esc(ecPath(city))}">${esc(city)} <b>${evCities.get(k).length}</b></a>` }).join('')}</div>`
        + `<div class="seo-list">${events.slice(0, 40).map(eItem).join('')}</div>`, 'afisha', { events: true }),
    })
    const doneCity = new Set()
    for (const k of cityKeys) {
      const [cc, city] = k.split('|')
      const list = evCities.get(k)
      if (doneCity.has(slugify(city))) continue // один и тот же город в разных странах — редкость; берём первый
      doneCity.add(slugify(city))
      const crumbsEC = [['Афиша', '/afisha/'], [city, null]]
      const ogEC = { label: 'Афиша', title: `Афиша ${inCity(city)}`, sub: `${city}, ${cName(cc)}`, variant: 'light' } // её же берут события без своей обложки
      emit(ecPath(city), {
        title: `Афиша ${inCity(city)} для русскоязычных — Свои`,
        description: short(`Русскоязычные события ${inCity(city)}: ${list.slice(0, 3).map((e) => e.title).join(' · ')}`),
        priority: '0.7', og: ogEC,
        jsonld: { '@context': 'https://schema.org', '@graph': [
          { '@type': 'ItemList', name: `Афиша: ${city}`, itemListElement: list.map((e, i) => ({ '@type': 'ListItem', position: i + 1, url: SITE + evPaths.get(e.id), name: e.title })) },
          crumbsLd(crumbsEC)] },
        body: frame(crumbsHtml(crumbsEC) + `<h1>Афиша ${esc(inCity(city))}</h1><div class="seo-list">${list.map(eItem).join('')}</div><!--HUB:${cc}|${city}-->`, 'afisha', { events: true }),
      })
      for (const e of list) {
        const path = evPaths.get(e.id)
        const crumbsEv = [['Афиша', '/afisha/'], [city, ecPath(city)], [e.title, null]]
        const cover = httpsImage(e.cover_url)
        // Картинка: обложка события; нет — карточка афиши города (она же og:image страницы); нет и её — общая картинка сайта
        const image = cover || (ctx.og ? ctx.og(ogEC) : null) || `${SITE}/assets/og.jpg`
        const organizer = officialOrganizer(e.description, ORG)
        const endDate = eventEnd(e)
        emit(path, {
          title: `${e.title} — ${city}, ${new Date(e.starts_at).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: TZ[cc] || 'Europe/Berlin' })} · Свои`,
          description: short(`${when(e)}, ${[e.place, city].filter(Boolean).join(', ')}. ${e.description || ''}`),
          priority: '0.6', ogType: 'article', image: cover || undefined, og: ogEC,
          jsonld: { '@context': 'https://schema.org', '@graph': [{
            '@type': 'Event', name: e.title, url: SITE + path, startDate: e.starts_at, ...(endDate ? { endDate } : {}),
            eventStatus: eventStatus(e), eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
            location: { '@type': 'Place', name: e.place || city, address: { '@type': 'PostalAddress', addressLocality: city, addressCountry: cc } },
            image: [image], ...(e.description ? { description: short(e.description, 500) } : {}), ...(organizer ? { organizer } : {}),
            // performer не указываем: в данных афиши нет отдельного поля «исполнитель» (только свободный текст описания)
          }, crumbsLd(crumbsEv)] },
          body: frame(crumbsHtml(crumbsEv) + `<article><div class="seo-date">${esc(when(e))}</div><h1>${esc(e.title)}</h1>`
            + `<p class="seo-sub">${esc([e.place, city, cName(cc)].filter(Boolean).join(', '))}</p>`
            + (cover ? `<div class="seo-cover"><img src="${esc(cover)}" alt="" loading="lazy"></div>` : '')
            + (e.description ? `<div class="seo-text">${String(e.description).split(/\n\s*\n/).map((p) => `<p>${linkify(p.trim()).replace(/\n/g, '<br>')}</p>`).join('')}</div>` : '')
            + (/не организатор/i.test(e.description || '') ? '' : `<div class="seo-note">Событие проводит организатор, а не «Свои». Время, место и билеты уточняйте у организатора.</div>`)
            + appButtons(`/events/${e.id}`)
            + (list.length > 1 ? `<h2 class="seo-h2">Ещё ${esc(inCity(city))}</h2><div class="seo-list">${list.filter((x) => x !== e).slice(0, 6).map(eItem).join('')}</div>` : '')
            + '</article>', 'afisha', { events: true }),
        })
      }
    }
  }


  // ---------- Помощь: /help/ и /help/<тема>/ (тексты — scripts/help-content.mjs) ----------
  {
    const paras = (text) => String(text).split(/\n\s*\n/).map((b) => {
      const lines = b.trim().split('\n')
      if (lines.every((l) => /^(\d+\.|—)\s/.test(l))) {
        const ordered = /^\d+\./.test(lines[0])
        const items = lines.map((l) => `<li>${linkify(l.replace(/^(\d+\.|—)\s*/, ''))}</li>`).join('')
        return ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`
      }
      if (lines.length > 1 && lines.slice(1).every((l) => /^(\d+\.|—)\s/.test(l))) {
        const ordered = /^\d+\./.test(lines[1])
        const items = lines.slice(1).map((l) => `<li>${linkify(l.replace(/^(\d+\.|—)\s*/, ''))}</li>`).join('')
        return `<p>${linkify(lines[0])}</p>` + (ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`)
      }
      return `<p>${lines.map((l) => linkify(l)).join('<br>')}</p>`
    }).join('')
    const all = [...HELP, { slug: 'podderzhka', title: 'Поддержка, идеи и ошибки', short: 'Как написать в поддержку, предложить идею или сообщить об ошибке.', body: HELP_SUPPORT.map((x) => x.body).join('\n\n'), sections: HELP_SUPPORT }]
    const crumbsH = [['Помощь', null]]
    const ogHelp = { label: 'Помощь', title: 'Как пользоваться «Свои»', sub: 'Короткие инструкции' }
    emit('/help/', {
      title: 'Помощь — как пользоваться «Свои»',
      description: short('Как задать вопрос своим, найти русскоязычного специалиста, разместить объявление, пойти на встречу, пожаловаться, удалить аккаунт и написать в поддержку «Свои».'),
      priority: '0.6', og: ogHelp,
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'CollectionPage', name: 'Помощь «Свои»', url: `${SITE}/help/` }, crumbsLd(crumbsH)] },
      body: frame(crumbsHtml(crumbsH) + '<h1>Помощь</h1><p class="seo-sub">Короткие инструкции: как пользоваться «Свои» в приложении и на сайте.</p>'
        + `<div class="seo-list">${all.map((h) => `<a class="seo-item" href="/help/${h.slug}/"><div class="seo-item-t">${esc(h.title)}</div><div class="seo-item-s">${esc(h.short)}</div></a>`).join('')}</div>`, 'help'),
    })
    for (const h of all) {
      const crumbsI = [['Помощь', '/help/'], [h.title, null]]
      emit(`/help/${h.slug}/`, {
        title: `${h.title} — помощь «Свои»`,
        description: short(h.short),
        priority: '0.5', ogType: 'article', og: ogHelp,
        jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'Article', headline: h.title, description: h.short, author: ORG, publisher: ORG, mainEntityOfPage: `${SITE}/help/${h.slug}/` }, crumbsLd(crumbsI)] },
        body: frame(crumbsHtml(crumbsI) + `<article><h1>${esc(h.title)}</h1><div class="seo-text">${h.sections ? h.sections.map((x) => `<h2>${esc(x.title)}</h2>${paras(x.body)}`).join('') : paras(h.body)}</div>`
          + appButtons(null)
          + `<h2 class="seo-h2">Ещё в помощи</h2><div class="seo-list">${all.filter((x) => x !== h).map((x) => `<a class="seo-item" href="/help/${x.slug}/"><div class="seo-item-t">${esc(x.title)}</div></a>`).join('')}</div>`
          + '</article>', 'help'),
      })
    }
  }

  // ---------- запись файлов, lastmod, уборка ----------
  const prev = prevState || {}
  const next = {}
  const sitemap = []
  const now = new Date().toISOString()
  let changed = 0
  if (ctx.onIndex) await ctx.onIndex(index)
  for (const p of pages) {
    if (ctx.transform) p.html = ctx.transform(p.html)
    const rel = `${p.path.slice(1)}index.html`
    const h = createHash('sha1').update(p.html).digest('hex').slice(0, 16)
    const was = prev[p.path]
    const at = was && was.h === h && existsSync(join(ROOT, rel)) ? was.at : now
    if (!was || was.h !== h || !existsSync(join(ROOT, rel))) { write(rel, p.html); changed++ }
    next[p.path] = { h, at }
    keep.add(rel)
    sitemap.push({ loc: SITE + p.path, lastmod: at, priority: p.priority })
  }
  let removed = 0
  const walk = (dir) => {
    const abs = join(ROOT, dir)
    if (!existsSync(abs)) return
    for (const f of readdirSync(abs)) {
      const rel = `${dir}/${f}`
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel)
      else if (!keep.has(rel)) { rmSync(join(ROOT, rel), { force: true }); removed++ }
    }
    if (readdirSync(abs).length === 0) rmdirSync(abs)
  }
  for (const d of OFFICIAL_DIRS) walk(d)
  console.log(`официальные страницы: всего ${pages.length}, обновлено ${changed}, удалено ${removed} (мест ${places.length}, материалов ${articles.length}, событий ${events.length})`)
  return { sitemap, state: next, canonicalFor, index }
}

// Для проверки без сети: SEO_FIXTURES=<папка> — public_official_*.json вместо запросов к базе
export function fixtureRpc(dir, realRpc) {
  return async (name, body) => {
    if (!name.startsWith('public_official_')) return realRpc(name, body)
    const f = join(dir, `${name}.json`)
    const all = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []
    const o = body?.p_offset || 0
    return all.slice(o, o + (body?.p_limit || 1000))
  }
}
