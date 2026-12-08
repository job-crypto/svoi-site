// «Свои» — документы: шапка, полоса прочтения, оглавление, лёгкий параллакс слова-фона.
(function () {
  var nav = document.querySelector(".nav");
  var bar = document.querySelector(".read-bar");
  var scene = document.querySelector(".scene");
  var word = document.querySelector(".scene-word");
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var mobile = window.matchMedia("(max-width: 760px)");
  var ticking = false;

  function update() {
    ticking = false;
    var y = window.scrollY;
    var sceneH = scene ? scene.offsetHeight : 0;
    if (nav) nav.classList.toggle("solid", y > sceneH - (nav.offsetHeight || 68));
    if (bar) {
      var max = document.documentElement.scrollHeight - window.innerHeight;
      bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, y / max) : 0) + ")";
    }
    if (word && !reduce && y < sceneH) {
      var shift = -y * 0.35;
      word.style.transform = mobile.matches ? "translate3d(" + shift + "px,0,0)" : "translate3d(" + shift + "px,-50%,0)";
    }
  }
  window.addEventListener("scroll", function () {
    if (!ticking) { ticking = true; requestAnimationFrame(update); }
  }, { passive: true });
  window.addEventListener("resize", update, { passive: true });
  update();

  // оглавление: подсветка текущего раздела, на телефоне — свёрнуто
  var toc = document.querySelector(".toc");
  if (!toc) return;
  if (window.matchMedia("(max-width: 960px)").matches) toc.removeAttribute("open");
  var links = Array.prototype.slice.call(toc.querySelectorAll("a"));
  var map = {};
  links.forEach(function (a) { map[a.getAttribute("href").slice(1)] = a; });
  if (!("IntersectionObserver" in window)) return;
  var current = null;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) {
      if (e.isIntersecting) {
        if (current) current.classList.remove("on");
        current = map[e.target.id];
        if (current) current.classList.add("on");
      }
    });
  }, { rootMargin: "-20% 0px -70% 0px" });
  Object.keys(map).forEach(function (id) { var el = document.getElementById(id); if (el) io.observe(el); });
  links.forEach(function (a) {
    a.addEventListener("click", function () { if (window.matchMedia("(max-width: 960px)").matches) toc.removeAttribute("open"); });
  });
})();
