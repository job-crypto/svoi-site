// Главная: раздел «Сейчас в Своих» и телефоны разделов собираются при сборке сайта (scripts/landing-live.mjs, раз в 30 минут).
// Здесь — только освежить: подгрузить новые вопросы с ответами (список внизу и телефон в разделе «Вопросы»)
// и убрать прошедшие события. Запросы публичные (anon) и только когда раздел почти на экране.
(function () {
  "use strict";
  if (!window.fetch) return;
  var BASE = "https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/";
  var KEY = "sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP"; // публичный ключ сайта
  var MAP = { "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e", "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya", "є": "e", "і": "i", "ї": "yi", "ґ": "g" };
  var TOPIC = { docs: "Документы", housing: "Жильё", health: "Здоровье", kids: "Дети и школа", money: "Деньги и налоги", work: "Работа", first_steps: "Первые шаги" };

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
  function initials(name) {
    var w = String(name || "").split(",")[0].replace(/[«»"'()·—–\-]/g, " ").split(/\s+/).filter(function (x) { return /^[A-Za-zА-Яа-яЁё]/.test(x); });
    return w.slice(0, 2).map(function (x) { return x[0].toUpperCase(); }).join("") || "С";
  }
  function firstPara(body) {
    return String(body || "").replace(/\r/g, "").split(/\n\s*\n/).map(function (p) { return p.replace(/\s+/g, " ").trim(); })
      .filter(function (p) { return p && !/^Источник/i.test(p); })[0] || "";
  }
  function rpc(name, body) {
    return fetch(BASE + name, {
      method: "POST",
      headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.ok ? r.json() : null; });
  }
  function own(list) { return Array.prototype.filter.call(list.children, function (el) { return !el.hasAttribute("data-clone"); }); }

  // Прошедшие события — прочь сразу (страница могла быть собрана полчаса назад): список внизу и телефон «Афиши»
  var now = Date.now();
  Array.prototype.forEach.call(document.querySelectorAll('[data-live="events"] li[data-start], #afisha [data-track] > [data-start]'), function (el) {
    if (Date.parse(el.getAttribute("data-start")) < now - 3600e3 && !el.hasAttribute("data-clone")) el.parentNode.removeChild(el);
  });

  // Свежие вопросы — один запрос на оба места
  var qp = null;
  function questions() {
    if (!qp) {
      qp = rpc("public_questions", { p_limit: 60, p_before: null, p_country: null }).then(function (rows) {
        return Array.isArray(rows) ? rows.filter(function (q) { return Number(q.answers_count) > 0 && q.title && q.id; }) : [];
      }).catch(function () { return []; });
    }
    return qp;
  }

  // Список «Свежие вопросы» внизу
  function refreshList(list) {
    questions().then(function (rows) {
      var items = rows.slice(0, 5);
      if (!items.length) return;
      list.innerHTML = items.map(function (q) {
        var n = Number(q.answers_count), s = slugify(q.title);
        return '<li><a href="/q/' + esc(q.id) + (s ? "-" + s : "") + '"><b>' + esc(short(q.title, 100)) + "</b><span>"
          + esc(q.city || country(q.country)) + " · " + n + " " + plural(n, "ответ", "ответа", "ответов") + "</span></a></li>";
      }).join("");
    });
  }

  // Телефон в разделе «Вопросы»: та же разметка, что в scripts/landing-live.mjs (questionsPhone)
  function card(q, d) {
    var answers = (d && d.answers) || [];
    var a = null;
    answers.forEach(function (x) { if (!a && x.id === d.best_answer_id) a = x; });
    answers.forEach(function (x) { if (!a && x.is_best) a = x; });
    a = a || answers[0] || null;
    var n = Number(q.answers_count) || 0, topic = TOPIC[q.topic] || "Вопрос", place = q.city || country(q.country);
    var who = (a && a.author && a.author.name) || "Свои", text = a ? firstPara(a.body) : "";
    var best = !!(a && (a.id === d.best_answer_id || a.is_best));
    var k = a ? (best ? "Лучший ответ" : "Ответ") + " · " + who : topic;
    return '<div class="it q" data-id="' + esc(q.id) + '" data-k="' + esc(k) + '" data-t="' + esc(short(text || q.title, 96)) + '" data-m="' + esc(place + " · " + topic) + '">'
      + '<div class="q-top"><span class="lbl">' + esc(topic) + "</span><span>" + esc(place) + "</span></div>"
      + '<b class="q-t">' + esc(short(q.title, 96)) + "</b>"
      + (a ? '<div class="ans"><span class="av">' + esc(initials(who)) + '</span><div><span class="who">' + esc(who) + (best ? " <em>Лучший ответ</em>" : "")
        + "</span><p>" + esc(short(text, 170)) + "</p></div></div>" : "")
      + '<div class="q-f"><span>' + n + " " + plural(n, "ответ", "ответа", "ответов") + "</span><span>Ответить</span></div></div>";
  }
  function refreshPhone(sec, track) {
    questions().then(function (rows) {
      var top = rows.slice(0, 6);
      if (top.length < 2) return;
      var have = {};
      own(track).forEach(function (el) { var id = el.getAttribute("data-id"); if (id) have[id] = el.outerHTML; });
      var fresh = top.filter(function (q) { return !have[q.id]; });
      if (!fresh.length) return; // те же вопросы, что при сборке
      return Promise.all(fresh.map(function (q) { return rpc("public_question", { p_id: q.id }).catch(function () { return null; }); })).then(function (full) {
        var byId = {};
        fresh.forEach(function (q, i) { byId[q.id] = card(q, full[i]); });
        track.innerHTML = top.map(function (q) { return byId[q.id] || have[q.id]; }).join("");
        sec.dispatchEvent(new CustomEvent("show:update"));
      });
    }).catch(function () { /* нет сети — остаётся собранное при сборке */ });
  }

  function whenNear(el, fn) {
    if (!el) return;
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (entries) {
        if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); fn(); }
      }, { rootMargin: "600px 0px" });
      io.observe(el);
    } else {
      setTimeout(fn, 2500);
    }
  }

  var live = document.getElementById("live");
  var list = live && live.querySelector('[data-live="questions"]');
  if (list) whenNear(live, function () { refreshList(list); });

  var qs = document.getElementById("voprosy");
  var track = qs && qs.querySelector("[data-track]");
  if (track) whenNear(qs, function () { refreshPhone(qs, track); });
})();
