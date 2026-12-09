// Главная: разделы с телефоном (Вопросы, Город, Справочник, Афиша, Каналы, Объявления, Истории) и переключатель темы.
// Телефон в каждом разделе сам листает свой экран: лента — вверх по одной карточке, экраны — вбок по одному.
// Листает только пока раздел на экране (IntersectionObserver), на паузе — когда вкладка скрыта, под курсором
// и при «уменьшить движение». Двигается только transform — прокрутке страницы не мешает.
(function () {
  "use strict";
  var root = document.documentElement;

  // ---------- тема: по системе, кнопка в шапке запоминает выбор ----------
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null;
  function current() { return root.getAttribute("data-theme") || (mq && mq.matches ? "light" : "dark"); }
  function label() {
    var b = document.getElementById("themeBtn");
    if (b) b.setAttribute("aria-label", current() === "light" ? "Включить тёмную тему" : "Включить светлую тему");
  }
  var tb = document.getElementById("themeBtn");
  if (tb) {
    tb.addEventListener("click", function () {
      var next = current() === "light" ? "dark" : "light";
      root.setAttribute("data-theme", next);
      try { localStorage.setItem("svoi-theme", next); } catch (e) { /* без хранилища — до перезагрузки */ }
      label();
    });
    if (mq && mq.addEventListener) mq.addEventListener("change", label);
    label();
  }

  // ---------- листающиеся телефоны ----------
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var STEP = 3400, MOVE = 950;

  function Phone(sec) {
    var track = sec.querySelector("[data-track]");
    if (!track) return null;
    var axis = track.getAttribute("data-track") === "x" ? "x" : "y";
    var sync = sec.querySelector("[data-sync]");
    var n = 0, i = 0, timer = null, snap = null, visible = false, hover = false, ready = false;

    function kids() { return Array.prototype.filter.call(track.children, function (el) { return !el.hasAttribute("data-clone"); }); }
    function offset(k) { var el = track.children[k]; return el ? (axis === "x" ? el.offsetLeft : el.offsetTop) : 0; }
    function place(anim) {
      var v = -offset(i);
      if (!anim) track.style.transition = "none";
      track.style.transform = axis === "x" ? "translate3d(" + v + "px,0,0)" : "translate3d(0," + v + "px,0)";
      if (!anim) { void track.offsetWidth; track.style.transition = ""; }
    }
    function fillSync(k, instant) {
      if (!sync) return;
      var it = kids()[k];
      if (!it || !it.hasAttribute("data-t")) return;
      var parts = { k: it.getAttribute("data-k") || "", t: it.getAttribute("data-t") || "", m: it.getAttribute("data-m") || "" };
      function put() {
        ["k", "t", "m"].forEach(function (c) {
          var el = sync.querySelector("." + c);
          if (!el) { el = document.createElement("div"); el.className = c; sync.appendChild(el); }
          el.textContent = parts[c];
        });
      }
      if (reduce || instant) { put(); return; }
      sync.classList.add("swap");
      setTimeout(function () { put(); sync.classList.remove("swap"); }, 320);
    }
    function setup() {
      Array.prototype.slice.call(track.querySelectorAll("[data-clone]")).forEach(function (el) { el.parentNode.removeChild(el); });
      var list = kids();
      n = list.length; i = 0;
      if (n > 1 && !reduce) {
        // копия всех карточек в конце — чтобы круг замыкался без рывка
        list.forEach(function (el) { var c = el.cloneNode(true); c.setAttribute("data-clone", ""); track.appendChild(c); });
      }
      place(false);
      fillSync(0, true);
    }
    function step() {
      if (document.hidden || hover || n < 2) return;
      i += 1;
      place(true);
      fillSync(i % n);
      if (i >= n) {
        clearTimeout(snap);
        snap = setTimeout(function () { i = 0; place(false); }, MOVE + 60);
      }
    }
    function start() { if (!timer && !reduce && n > 1) timer = setInterval(step, STEP); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } }

    var dev = sec.querySelector(".s-device");
    if (dev) {
      // пауза под курсором мыши (на сенсорных экранах — нет: там «наведения» не бывает)
      dev.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") hover = true; });
      dev.addEventListener("pointerleave", function () { hover = false; });
    }
    // готовим телефон (копии карточек, замеры) только когда раздел впервые близко к экрану — не в момент загрузки
    sec.addEventListener("show:update", function () { if (!ready) return; stop(); setup(); if (visible) start(); });

    return {
      show: function (on) {
        if (on && !ready) { ready = true; setup(); }
        visible = on;
        sec.classList.toggle("on", on);
        if (on) start(); else stop();
      },
      relayout: function () { if (ready) place(false); }
    };
  }

  var secs = Array.prototype.slice.call(document.querySelectorAll("[data-show]"));
  var phones = [];
  secs.forEach(function (s) { var p = Phone(s); if (p) { phones.push(p); s._phone = p; } });
  if (!phones.length) return;

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.target._phone) e.target._phone.show(e.isIntersecting); });
    }, { threshold: 0.2 });
    secs.forEach(function (s) { if (s._phone) io.observe(s); });
  } else {
    phones.forEach(function (p) { p.show(true); });
  }

  var rt = null;
  window.addEventListener("resize", function () {
    clearTimeout(rt);
    rt = setTimeout(function () { phones.forEach(function (p) { p.relayout(); }); }, 150);
  }, { passive: true });
})();
