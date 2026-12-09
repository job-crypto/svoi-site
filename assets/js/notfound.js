// 404. Адреса приложения (/chats/…, /u/…, /q/…) открывает веб-приложение — подгружаем его;
// для остальных остаётся статическая страница «не найдено» со ссылками на города и разделы.
// Короткие ссылки /<имя> и /<имя>/<пост>: канал или человек, ещё не попавший в пререндер (сайт собирается раз в 30 минут).
// Гостю сначала спрашиваем базу (resolve_handle): нашлось — открываем приложение, нет — остаётся «не найдено».
// Свежие публикации (/p/<id>, /s/<id> — история, /listings/<id>, /events/<id>, /directory/<id>) тоже открывает приложение.
// Заголовок страницы в 404.html общий («Свои — русскоязычные в Европе»: его видят мессенджеры, они не выполняют JS);
// «Страница не найдена» ставим здесь — только когда адрес действительно не нашёлся.
// Ссылки продвижения /go/<имя> ведём на /go/?l=<имя> с меткой и источником.
(function () {
  var path = location.pathname;
  var m = path.match(/^\/go\/([A-Za-z0-9_-]{2,32})\/?$/);
  if (m) {
    var q = new URLSearchParams(location.search);
    q.set("l", m[1].toLowerCase());
    if (document.referrer && !q.get("r")) q.set("r", document.referrer);
    location.replace("/go/?" + q.toString());
    return;
  }
  // Приглашения /i/<код> (реферальная программа 1.4) — на страницу /i/?c=<код>
  var inv = path.match(/^\/i\/([A-Za-z2-9]{5,12})\/?$/);
  if (inv) { location.replace("/i/?c=" + inv[1].toLowerCase()); return; }
  var root = document.documentElement;
  var notFound = function () { document.title = "Страница не найдена — Свои"; };
  var app = function () {
    if (root.className.indexOf("is-app") < 0) root.className += " is-app";
    var s = document.createElement("script");
    s.type = "module";
    s.crossOrigin = "anonymous";
    s.src = "/app/assets/app.js";
    document.head.appendChild(s);
  };
  var APP = /^\/(admin|b|bots|c|channels|chats|city|communities|dating|directory|discover|events|feed|likes|listings|login|me|numbers|p|people|promo|q|questions|reels|reminders|rewards|s|settings|signup|steps|u)(\/|$)/;
  if (APP.test(path)) return app();
  var seg = path.replace(/\/+$/, "").split("/").filter(Boolean);
  if (seg.length === 1 && /^@[A-Za-z0-9_.]{3,32}$/.test(seg[0])) return app(); // старый адрес /@ник
  var FILE = /\.(html?|php|aspx?|xml|txt|json|js|mjs|css|map|png|jpe?g|gif|svg|ico|webp|avif|webmanifest|env|zip|gz|pdf|woff2?|ttf)$/i;
  var name = seg.length >= 1 && seg.length <= 2 && /^[A-Za-z0-9_.]{3,32}$/.test(seg[0]) && !FILE.test(seg[0]) ? seg[0].toLowerCase() : null;
  var post = seg.length === 2 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg[1]) ? seg[1].toLowerCase() : null;
  if (!name || (seg.length === 2 && !post)) return notFound();
  // Вошедшему — сразу приложение: оно само найдёт имя (в том числе профиль, закрытый для гостей)
  var signedIn = false;
  try { signedIn = !!localStorage.getItem("svoi-web-auth"); } catch (e) { /* нет доступа к хранилищу */ }
  if (signedIn) return app();
  root.className += " is-app"; // пока ждём ответ, «не найдено» не мигает
  var show404 = function () { root.className = root.className.replace(/\s*is-app/g, ""); notFound(); };
  fetch("https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/resolve_handle", {
    method: "POST",
    headers: { apikey: "sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP", "Content-Type": "application/json" },
    body: JSON.stringify({ p_name: name })
  }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
    if (!d || !d.kind) return show404();
    // Старая ссылка канала — сразу на новую
    if (d.redirect_to && d.redirect_to !== name) return location.replace("/" + d.redirect_to + "/" + (post ? post + "/" : "") + location.search + location.hash);
    app();
  }).catch(show404);
})();
