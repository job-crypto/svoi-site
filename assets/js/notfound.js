// 404. Адреса приложения (/chats/…, /u/…, /q/…, /<ник>) открывает веб-приложение — подгружаем его;
// для остальных остаётся статическая страница «не найдено» со ссылками на города и разделы.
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
  var APP = /^\/(admin|b|bots|c|channels|chats|city|communities|dating|directory|discover|events|feed|likes|listings|login|me|numbers|people|promo|q|questions|reels|reminders|rewards|settings|signup|steps|u)(\/|$)/;
  var seg = path.replace(/\/+$/, "").split("/").filter(Boolean);
  var handle = seg.length === 1 && /^@?[A-Za-z0-9_.]{2,40}$/.test(seg[0]) && !/\.(html?|php|aspx?|xml|txt|json|js|css|png|jpe?g|gif|svg|ico|webp|env|zip|gz)$/i.test(seg[0]);
  if (!APP.test(path) && !handle) return;
  document.documentElement.className += " is-app";
  var s = document.createElement("script");
  s.type = "module";
  s.crossOrigin = "anonymous";
  s.src = "/app/assets/app.js";
  document.head.appendChild(s);
})();
