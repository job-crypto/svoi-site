// Страницы вопросов, профилей и каналов для гостя и поисковиков — статические: быстро открываются,
// в них крошки, похожие вопросы и ссылки на города. Тому, кто уже вошёл, подгружаем веб-приложение —
// он сразу может ответить, написать или подписаться.
(function () {
  try {
    var s = JSON.parse(localStorage.getItem("svoi-web-auth") || "null");
    if (!s || !s.refresh_token) return;
  } catch (e) { return; }
  document.documentElement.className += " is-app";
  var el = document.createElement("script");
  el.type = "module";
  el.crossOrigin = "anonymous";
  el.src = "/app/assets/app.js";
  document.head.appendChild(el);
})();
