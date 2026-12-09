// Главная: раздел «Сейчас в Своих» собирается при сборке сайта (scripts/landing-live.mjs, раз в 30 минут).
// Здесь — только освежить: подгрузить новые вопросы с ответами и убрать прошедшие события.
// Запрос один, публичный (anon), и только когда раздел почти на экране.
(function () {
  "use strict";
  var root = document.getElementById("live");
  if (!root || !window.fetch) return;
  var API = "https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/public_questions";
  var KEY = "sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP"; // публичный ключ сайта
  var MAP = { "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya", "є": "e", "і": "i", "ї": "yi", "ґ": "g" };

  function slugify(text) {
    var s = String(text || "").toLowerCase().split("").map(function (c) { return MAP[c] !== undefined ? MAP[c] : c; }).join("")
      .normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (s.length <= 60) return s;
    var cut = s.slice(0, 60);
    return cut.slice(0, cut.lastIndexOf("-") > 20 ? cut.lastIndexOf("-") : 60).replace(/-+$/, "");
  }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function short(t, n) { var s = String(t || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; }
  function plural(n, a, b, c) { var m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; }
  var names = null;
  function country(cc) { try { names = names || new Intl.DisplayNames(["ru"], { type: "region" }); return names.of(cc); } catch (e) { return cc; } }

  // Прошедшие события — прочь сразу (страница могла быть собрана полчаса назад)
  var ev = root.querySelector('[data-live="events"]');
  if (ev) {
    var now = Date.now();
    Array.prototype.forEach.call(ev.querySelectorAll("li[data-start]"), function (li) {
      if (Date.parse(li.getAttribute("data-start")) < now - 3600e3) li.parentNode.removeChild(li);
    });
  }

  var list = root.querySelector('[data-live="questions"]');
  if (!list) return;
  var done = false;
  function refresh() {
    if (done) return;
    done = true;
    fetch(API, {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ p_limit: 60, p_before: null, p_country: null })
    }).then(function (r) { return r.ok ? r.json() : null; }).then(function (rows) {
      if (!Array.isArray(rows)) return;
      var items = rows.filter(function (q) { return Number(q.answers_count) > 0 && q.title && q.id; }).slice(0, 5);
      if (!items.length) return;
      list.innerHTML = items.map(function (q) {
        var n = Number(q.answers_count), s = slugify(q.title);
        return '<li><a href="/q/' + esc(q.id) + (s ? "-" + s : "") + '"><b>' + esc(short(q.title, 100)) + "</b><span>"
          + esc(q.city || country(q.country)) + " · " + n + " " + plural(n, "ответ", "ответа", "ответов") + "</span></a></li>";
      }).join("");
    }).catch(function () { /* нет сети — остаётся собранное при сборке */ });
  }
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); refresh(); }
    }, { rootMargin: "600px 0px" });
    io.observe(root);
  } else {
    setTimeout(refresh, 2500);
  }
})();
