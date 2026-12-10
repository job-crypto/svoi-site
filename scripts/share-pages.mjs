// «Свои» — своя страница у каждой публикации (миграция 076): пост человека (фото, текст, видео и Reels),
// объявление, встреча, место справочника, история. Страницы статические (200) — по ним мессенджеры
// и соцсети строят карточку-превью: заголовок, описание, картинка (своя или ч/б OG-карточка).
// Весь текст пользователей экранируется (esc), JSON-LD — через json() (без «<»), ссылки — только http(s).

export function sharePages(ctx) {
  const { SITE, esc, short, date, plural, inCity, TZ, og, page, frame, avatar, author, crumbsNav, crumbsLD, linkBox, mediaUrl, postHeadline, uPath, shortOk, eventStatus, eventEnd, officialOrganizer } = ctx

  const httpsUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>\\]+$/i.test(u) ? u : null)
  const webUrl = (u) => (typeof u === 'string' && /^https?:\/\/[^\s"'<>\\]+$/i.test(u) ? u : null)
  const authorPath = (a) => (a?.public && (a.username || a.id) ? uPath(a.username || a.id) : null)
  /** Пост человека: /<ник>/<id>/; без ника (или ник не может жить в корне) — /p/<id>/ */
  const pPath = (x) => { const u = String(x.username || '').toLowerCase(); return u && shortOk(u) ? `/${u}/${x.id}/` : `/p/${x.id}/` }
  const tzOf = (cc) => TZ[String(cc || '').toUpperCase()] || 'Europe/Berlin'
  const whenOf = (iso, cc) => new Date(iso).toLocaleString('ru-RU', { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: tzOf(cc) })
  const ogRel = (u) => (u ? u.slice(SITE.length + 1) : null)
  const openApp = (text) => `<div class="pub-join"><p>${esc(text || 'Смотрите, отвечайте и пишите в приложении «Свои» — это бесплатно.')}</p>`
    + '<div class="pub-join-actions"><a href="/get/" class="pub-btn pub-btn-main">Открыть в приложении</a><a href="/get/" class="pub-btn">Скачать «Свои»</a><a href="/signup" class="pub-btn">Регистрация</a></div></div>'
  const ORG = { '@type': 'Organization', name: 'Свои', url: SITE, logo: { '@type': 'ImageObject', url: `${SITE}/assets/pwa/icon-512.png` } }
  const headOf = (a, name, sub) => `${avatar(a.photo, name, 48)}<div class="pub-head-text"><div class="pub-row-title">${esc(name)}</div>${sub ? `<div class="pub-muted small">${esc(sub)}</div>` : ''}</div>`
  const headLink = (who, inner) => (who ? `<a href="${esc(who)}" class="pub-head" style="text-decoration:none">${inner}</a>` : `<div class="pub-head">${inner}</div>`)

  // ---------- Публикация человека ----------
  function post(d, path) {
    const a = d.author || {}
    const name = a.name || 'Участник'
    const media = (Array.isArray(d.media) ? d.media : []).filter((m) => m && typeof m === 'object')
    const m = media[0]
    const isVideo = d.kind === 'video'
    const text = String(d.caption || '').trim()
    const kindName = isVideo ? 'Видео' : media.length ? 'Фото' : 'Запись'
    const headline = postHeadline(text, `${kindName} — ${name}`)
    const title = text ? `${headline} — ${name} в «Своих»` : `${kindName} — ${name} в «Своих»`
    const description = short(text, 160) || `${kindName}: ${name} в «Своих» — русскоязычные в Европе.`
    const videoSrc = isVideo && m ? mediaUrl(m.path) : null
    const cover = m ? mediaUrl(isVideo ? m.thumb : m.path) : null
    const size = m && Number(m.width) > 0 && Number(m.height) > 0 ? [Number(m.width), Number(m.height)] : null
    const card = cover ? null : og({ label: 'Публикация', title: text ? headline : `${kindName} — ${name}`, sub: `${name} в «Своих»` })
    const mediaHtml = isVideo
      ? (videoSrc ? `<video controls preload="none" playsinline${cover ? ` poster="${esc(cover)}"` : ''} src="${esc(videoSrc)}" style="width:100%;max-height:640px;border-radius:14px;background:#000"></video>` : '')
      : media.slice(0, 10).map((x) => mediaUrl(x.path)).filter(Boolean).map((src) => `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" style="width:100%;border-radius:14px;margin:0 0 8px">`).join('')
    const who = authorPath(a)
    const more = (d.more || []).map((x) => {
      const mm = Array.isArray(x.media) ? x.media[0] : null
      const c = mm ? mediaUrl(x.kind === 'video' ? mm.thumb : mm.path) : null
      return `<a href="${esc(pPath({ id: x.id, username: a.username }))}" class="pub-cell" title="${esc(short(x.caption, 120))}">${c ? `<img src="${esc(c)}" alt="${esc(short(x.caption, 120))}" loading="lazy">` : `<span>${esc(short(x.caption, 140) || 'Публикация')}</span>`}${x.kind === 'video' ? '<span class="pub-cell-mark">▶</span>' : ''}</a>`
    }).join('')
    const stats = [date(d.created_at), d.likes_count > 0 && `${d.likes_count} ${plural(d.likes_count, 'отметка «нравится»', 'отметки «нравится»', 'отметок «нравится»')}`,
      d.comments_count > 0 && `${d.comments_count} ${plural(d.comments_count, 'комментарий', 'комментария', 'комментариев')}`].filter(Boolean).join(' · ')
    const body = frame(`<article class="pub-channel">${headLink(who, headOf(a, name, a.username ? `@${a.username}` : ''))}`
      + `<div class="pub-post" style="margin-top:14px">${mediaHtml}${text ? `<p class="pub-body">${esc(text)}</p>` : ''}<div class="pub-muted small">${esc(stats)}</div></div>`
      + linkBox(SITE + path) + openApp(`Ставьте «нравится», комментируйте и пишите ${name} в приложении «Свои».`)
      + (more ? `<h2 class="pub-h2">Ещё публикации</h2><div class="pub-grid">${more}</div>` : '')
      + (who ? `<p><a href="${esc(who)}" class="pub-btn">Страница ${esc(name)}</a></p>` : '') + '</article>')
    const jsonld = { '@context': 'https://schema.org', '@type': 'SocialMediaPosting', headline, url: SITE + path, mainEntityOfPage: SITE + path,
      datePublished: d.created_at, author: { '@type': 'Person', name, ...(who ? { url: SITE + who } : {}) }, publisher: ORG, inLanguage: 'ru',
      ...(text ? { articleBody: short(text, 2000) } : {}), ...(cover ? { image: [cover] } : {}),
      ...(videoSrc ? { video: { '@type': 'VideoObject', name: headline, description, contentUrl: videoSrc, uploadDate: d.created_at,
        ...(cover ? { thumbnailUrl: cover } : {}), ...(Number(m.duration) > 0 ? { duration: `PT${Math.round(Number(m.duration))}S` } : {}) } } : {}) }
    // Видео: og:video — Telegram и Facebook могут показать плеер; картинка превью — обложка (кадр) видео
    const head = videoSrc ? [`<meta property="og:video" content="${esc(videoSrc)}">`, `<meta property="og:video:secure_url" content="${esc(videoSrc)}">`, '<meta property="og:video:type" content="video/mp4">',
      ...(size ? [`<meta property="og:video:width" content="${Math.round(size[0])}">`, `<meta property="og:video:height" content="${Math.round(size[1])}">`] : [])] : []
    return { path, og: ogRel(card), html: page({ title, description, path, image: cover || card || undefined, bigImage: true, imageSize: cover ? size : null,
      jsonld, body, ogType: isVideo ? 'video.other' : 'article', head }) }
  }

  // ---------- Объявление ----------
  const LISTING_KIND = { housing: 'Жильё', job: 'Работа', market: 'Барахолка', ride: 'Попутчики и передачи', help: 'Просьба о помощи' }
  const DEAL = { offer: 'Предлагаю', seek: 'Ищу', free: 'Отдам даром' }
  function listing(d, path) {
    const kind = LISTING_KIND[d.kind] || 'Объявление'
    const where = d.city ? inCity(d.city) : 'в Европе'
    const route = d.kind === 'ride' && (d.from_city || d.to_city) ? `${d.from_city || '…'} → ${d.to_city || '…'}${d.travel_date ? `, ${date(d.travel_date)}` : ''}` : ''
    const closed = !!(d.is_closed || d.expired)
    const title = `${d.title}${d.price ? ` — ${d.price}` : ''} · ${kind} ${where} — «Свои»`
    const description = short([route, d.body].filter(Boolean).join('. '), 160) || `${kind} ${where}. Объявления русскоязычных в Европе — «Свои».`
    const photos = (Array.isArray(d.photos) ? d.photos : []).map(httpsUrl).filter(Boolean)
    const card = photos[0] ? null : og({ label: d.city ? `${kind} · ${d.city}` : kind, title: d.title, sub: d.price || route || 'Объявления русскоязычных в Европе' })
    const tags = [kind, d.deal && DEAL[d.deal], d.city, closed && 'Закрыто'].filter(Boolean)
    const crumbs = [['Объявления', '/listings'], [kind, null]]
    const body = frame(`<article class="pub-question">${crumbsNav(crumbs)}<div class="pub-tags">${tags.map((t) => `<span class="pub-tag">${esc(t)}</span>`).join('')}</div>`
      + `<h1>${esc(d.title)}</h1>${d.price ? `<p class="pub-row-title" style="font-size:20px;margin:4px 0 10px">${esc(d.price)}</p>` : ''}${route ? `<p class="pub-muted">${esc(route)}${d.takes_parcel ? ' · беру передачи' : ''}</p>` : ''}`
      + (photos.length ? `<div class="pub-photos">${photos.slice(0, 8).map((s) => `<img src="${esc(s)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : '')
      + (d.body ? `<p class="pub-body">${esc(d.body)}</p>` : '') + author(d.author, date(d.posted_at || d.created_at))
      + linkBox(SITE + path)
      + openApp(closed ? 'Объявление закрыто. Другие объявления вашего города — в приложении «Свои».' : 'Контакты и сообщения автору — после входа в «Свои». Это бесплатно.') + '</article>')
    return { path, og: ogRel(card), html: page({ title, description, path, image: photos[0] || card || undefined, bigImage: true, body, ogType: 'article', robots: closed ? 'noindex,follow' : 'index,follow',
      jsonld: { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage', name: d.title, description, url: SITE + path, inLanguage: 'ru', datePublished: d.created_at }, crumbsLD(crumbs)] } }) }
  }

  // ---------- Встреча и афиша ----------
  function event(d, path) {
    const when = whenOf(d.starts_at, d.country)
    const placeLine = [d.place, d.city].filter(Boolean).join(', ')
    const past = Date.parse(d.starts_at) < Date.now() - 6 * 3600 * 1000
    const title = `${d.title} — ${when}${d.city ? `, ${d.city}` : ''} · «Свои»`
    const description = short([`${when}${placeLine ? `, ${placeLine}` : ''}`, d.description].filter(Boolean).join('. '), 160)
    const cover = httpsUrl(d.cover_url)
    const card = cover ? null : og({ label: d.city ? `${d.official ? 'Афиша' : 'Встреча'} · ${d.city}` : 'Встреча', title: d.title, sub: `${when}${d.place ? ` · ${d.place}` : ''}` })
    const crumbs = [['Встречи и афиша', '/afisha/'], [d.title, null]]
    const body = frame(`<article class="pub-question">${crumbsNav(crumbs)}<div class="pub-tags"><span class="pub-tag">${d.official ? 'Афиша' : 'Встреча'}</span>${d.city ? `<span class="pub-tag">${esc(d.city)}</span>` : ''}${past ? '<span class="pub-tag">Прошла</span>' : ''}</div>`
      + (cover ? `<div class="pub-cover"><img src="${esc(cover)}" alt=""></div>` : '')
      + `<h1>${esc(d.title)}</h1><p class="pub-row-title" style="margin:4px 0">${esc(when)}</p>${placeLine ? `<p class="pub-muted">${esc(placeLine)}</p>` : ''}`
      + (d.going > 0 ? `<p class="pub-muted small">Идут: ${Number(d.going)}</p>` : '') + (d.description ? `<p class="pub-body">${esc(d.description)}</p>` : '')
      + (!d.official && d.author ? author(d.author, 'Организатор встречи') : '')
      + linkBox(SITE + path) + openApp(past ? 'Встреча уже прошла. Ближайшие встречи вашего города — в приложении «Свои».' : 'Отметьтесь «Иду» и общайтесь в чате встречи — в приложении «Свои».') + '</article>')
    // Организатор: встреча человека — автор (имя и ссылка на публичный профиль), автор не публичный или база
    // не отдала автора — «Свои»; официальное событие — как в афише (officialOrganizer). performer не указываем:
    // у встречи земляков нет выступающих, автор — организатор, а не исполнитель.
    const who = !d.official ? authorPath(d.author) : null
    const organizer = d.official ? officialOrganizer(d.description, ORG)
      : who && d.author?.name ? { '@type': 'Person', name: d.author.name, url: SITE + who } : ORG
    const endDate = eventEnd(d)
    const jsonld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'Event', name: d.title, url: SITE + path, startDate: d.starts_at, ...(endDate ? { endDate } : {}),
      eventStatus: eventStatus(d), eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
      ...(d.description ? { description: short(d.description, 500) } : {}), image: [cover || card || `${SITE}/assets/og.jpg`],
      location: { '@type': 'Place', name: d.place || d.city || 'Европа', address: { '@type': 'PostalAddress', ...(d.city ? { addressLocality: d.city } : {}), ...(d.country ? { addressCountry: d.country } : {}) } },
      ...(organizer ? { organizer } : {}) }, crumbsLD(crumbs)] }
    return { path, og: ogRel(card), html: page({ title, description, path, image: cover || card || undefined, bigImage: true, body, ogType: 'article', robots: past ? 'noindex,follow' : 'index,follow', jsonld }) }
  }

  // ---------- Место справочника ----------
  const PLACE_CAT = { doctor: 'Врач', lawyer: 'Юрист, нотариус', docs: 'Документы', translator: 'Переводчик', beauty: 'Красота', repair: 'Ремонт', auto: 'Авто', kids: 'Детям',
    education: 'Учёба и курсы', food: 'Кафе, ресторан', shop: 'Магазин', realty: 'Недвижимость', finance: 'Бухгалтер, финансы', other: 'Специалист' }
  function place(d, path) {
    const cat = PLACE_CAT[d.category] || 'Специалист'
    const where = d.city ? inCity(d.city) : 'в Европе'
    const title = `${d.name} — ${cat.toLowerCase()} ${where}, говорит по-русски · «Свои»`
    const description = short(d.description, 160) || `${d.name}: ${cat.toLowerCase()} ${where}. Справочник русскоязычных специалистов «Свои».`
    const photos = (Array.isArray(d.photos) ? d.photos : []).map(httpsUrl).filter(Boolean)
    const card = photos[0] ? null : og({ label: d.city ? `Справочник · ${d.city}` : 'Справочник', title: d.name, sub: cat })
    const link = webUrl(d.link)
    const rating = d.reviews_count > 0 && d.rating ? `★ ${Number(d.rating).toFixed(1)} · ${d.reviews_count} ${plural(d.reviews_count, 'отзыв', 'отзыва', 'отзывов')}` : ''
    const crumbs = [['Справочник', '/spravochnik/'], [cat, null]]
    const body = frame(`<article class="pub-question">${crumbsNav(crumbs)}<div class="pub-tags"><span class="pub-tag">${esc(cat)}</span>${d.city ? `<span class="pub-tag">${esc(d.city)}</span>` : ''}</div>`
      + `<h1>${esc(d.name)}</h1>${rating ? `<p class="pub-muted">${esc(rating)}</p>` : ''}${d.address ? `<p class="pub-muted">${esc(d.address)}</p>` : ''}`
      + (d.phone ? `<p class="pub-muted">Телефон: ${esc(d.phone)}</p>` : '')
      + (link ? `<p class="pub-muted">Сайт: <a href="${esc(link)}" target="_blank" rel="noopener nofollow ugc">${esc(link.replace(/^https?:\/\//, '').replace(/\/$/, '').slice(0, 60))}</a></p>` : '')
      + (photos.length ? `<div class="pub-photos">${photos.slice(0, 6).map((s) => `<img src="${esc(s)}" alt="" loading="lazy" decoding="async">`).join('')}</div>` : '')
      + (d.description ? `<p class="pub-body">${esc(d.description)}</p>` : '')
      + linkBox(SITE + path) + openApp('Отзывы, контакты и вопросы специалисту — в приложении «Свои».') + '</article>')
    const jsonld = { '@context': 'https://schema.org', '@graph': [{ '@type': 'LocalBusiness', name: d.name, url: SITE + path, ...(d.description ? { description: short(d.description, 500) } : {}),
      ...(photos[0] ? { image: photos.slice(0, 3) } : {}), knowsLanguage: 'ru',
      address: { '@type': 'PostalAddress', ...(d.address ? { streetAddress: d.address } : {}), ...(d.city ? { addressLocality: d.city } : {}), ...(d.country ? { addressCountry: d.country } : {}) },
      ...(d.reviews_count > 0 && d.rating ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: Number(d.rating), reviewCount: d.reviews_count } } : {}) }, crumbsLD(crumbs)] }
    return { path, og: ogRel(card), html: page({ title, description, path, image: photos[0] || card || undefined, bigImage: true, body, ogType: 'article', jsonld }) }
  }

  // ---------- История (живёт 24 ч) ----------
  function story(d, path) {
    const a = d.author || {}
    const name = a.name || 'Участник'
    const m = d.media && typeof d.media === 'object' && !Array.isArray(d.media) ? d.media : null
    const isVideo = d.kind === 'video'
    const cover = m ? mediaUrl(isVideo ? m.thumb : (m.thumb || m.path)) : null
    const videoSrc = isVideo && m ? mediaUrl(m.path) : null
    const text = String(d.caption || '').trim()
    const who = authorPath(a)
    const title = `${name} — история в «Своих»`
    const description = short(text, 160) || `${name} — история в «Своих». Истории видны 24 часа.`
    const card = cover ? null : og({ label: 'История', title: text ? postHeadline(text, name) : `История ${name}`, sub: `${name} в «Своих»` })
    const media = videoSrc ? `<video controls preload="none" playsinline${cover ? ` poster="${esc(cover)}"` : ''} src="${esc(videoSrc)}" style="width:100%;border-radius:14px;background:#000"></video>`
      : cover ? `<img src="${esc(cover)}" alt="" style="width:100%;border-radius:14px">` : ''
    const body = frame(`<article class="pub-channel">${headLink(who, headOf(a, name, `История · видна до ${whenOf(d.expires_at)}`))}`
      + `<div class="pub-post" style="margin-top:14px;max-width:420px">${media}${text ? `<p class="pub-body">${esc(text)}</p>` : ''}</div>`
      + linkBox(SITE + path) + openApp(`Смотрите истории ${name} и отвечайте в приложении «Свои».`) + '</article>')
    return { path, og: ogRel(card), html: page({ title, description, path, image: cover || card || undefined, bigImage: true, body, robots: 'noindex,follow' }) }
  }

  // История истекла или скрыта: понятная страница со ссылкой на автора (держим 30 дней)
  function storyGone(path, who, name) {
    const body = frame(`<div class="seo-404"><h1>История недоступна</h1><p class="seo-lead">Истории в «Своих» видны 24 часа — ${name ? `эта история ${esc(name)} уже исчезла` : 'эта уже исчезла'}.</p>`
      + (who ? `<div class="seo-chips"><a href="${esc(who)}">Страница ${esc(name || 'автора')}</a></div>` : '') + openApp('Новые истории своих — в приложении «Свои».') + '</div>')
    return page({ title: `История недоступна${name ? ` · ${name}` : ''} — «Свои»`, description: `Истории в «Своих» видны 24 часа.${name ? ` Страница ${name} — по ссылке.` : ''}`, path, body, robots: 'noindex,follow' })
  }

  return { pPath, authorPath, post, listing, event, place, story, storyGone }
}
