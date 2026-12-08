// Главная: пункты меню и «Скачать» прокручивают страницу плавно, без «#» в адресе.
// «Скачать» на телефоне сразу открывает нужный магазин: iPhone — App Store, Android — Google Play.
(function () {
  var APP_STORE = "https://apps.apple.com/app/id6835577482";
  var PLAY = "https://play.google.com/store/apps/details?id=org.makalov.svoi";
  var ua = navigator.userAgent || "";
  var ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  var android = /Android/i.test(ua);
  var smooth = !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);

  if (location.hash) history.replaceState(null, "", location.pathname + location.search);

  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var id = a.getAttribute("href").slice(1);
    e.preventDefault();
    if (id === "download" && a.closest("header, nav, .nav, .topbar")) {
      if (ios) { location.href = APP_STORE; return; }
      if (android) { location.href = PLAY; return; }
    }
    var el = id && document.getElementById(id);
    if (!el || id === "top") { window.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" }); return; }
    el.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }, true);
})();
