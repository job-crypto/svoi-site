// Поиск по сайту «Свои»: /poisk/?q=… — ищет по /poisk/index.json (города, вопросы, гайды, справочник, афиша).
// Без библиотек: слова запроса (без окончаний) должны встретиться в заголовке, подписи или адресе.
(function () {
  var input = document.getElementById('poisk-q');
  var out = document.getElementById('poisk-results');
  var status = document.getElementById('poisk-status');
  if (!input || !out) return;
  var data = null;
  var RANK = { 'Город': 0, 'Страна': 1, 'Гайд': 2, 'Вопрос': 3, 'Справочник': 4, 'Специалист': 5, 'Афиша': 6 };
  var norm = function (s) { return String(s || '').toLowerCase().replace(/ё/g, 'е'); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  // Без окончаний: «милане» → «милан», «валенсии» → «валенс»; ищем по началу слова, а не внутри («мила» ≠ «Людмила»)
  var stem = function (w) { return /[а-я]/.test(w) ? (w.length >= 7 ? w.slice(0, -2) : w.length >= 5 ? w.slice(0, -1) : w) : (w.length >= 7 ? w.slice(0, -1) : w); };
  function tokens(q) {
    return norm(q).split(/[^a-zа-я0-9]+/).filter(function (w) { return w.length >= 3 || /^[a-z0-9]{2,}$/.test(w); }).map(stem);
  }
  var words = function (s) { return ' ' + norm(s).replace(/[^a-zа-я0-9]+/g, ' ') + ' '; };
  var has = function (hay, t) { return hay.indexOf(' ' + t) >= 0; };
  function run() {
    var q = input.value.trim();
    var t = tokens(q);
    if (!data) return;
    if (!t.length) { out.innerHTML = ''; status.textContent = 'Города, вопросы, гайды и русскоязычные специалисты.'; return; }
    var full = [], part = [];
    for (var i = 0; i < data.length; i++) {
      var d = data[i];
      if (!d._t) { d._t = words(d[0]); d._h = d._t + words(d[2]) + words(d[1]); }
      var score = 0, hit = 0;
      for (var j = 0; j < t.length; j++) {
        if (has(d._t, t[j])) { score += 3; hit++; } else if (has(d._h, t[j])) { score += 1; hit++; }
      }
      if (!hit) continue;
      var r = [hit * 100 + score * 10 - (RANK[d[3]] || 0), d];
      (hit === t.length ? full : part).push(r);
    }
    // Все слова нашлись — показываем это; иначе — лучшее из частичных (например, город и специальность по отдельности)
    var res = full.length ? full : part;
    res.sort(function (a, b) { return b[0] - a[0]; });
    status.textContent = res.length ? (full.length ? 'Нашлось: ' : 'Точных совпадений нет, похожее: ') + res.length + (res.length > 40 ? ' (показаны первые 40)' : '') : 'Ничего не нашлось. Попробуйте другое слово или откройте город.';
    out.innerHTML = res.slice(0, 40).map(function (r) {
      var d = r[1];
      return '<a class="seo-item" href="' + esc(d[1]) + '"><div class="seo-date">' + esc(d[3]) + '</div><div class="seo-item-t">' + esc(d[0]) + '</div>'
        + (d[2] ? '<div class="seo-item-s">' + esc(d[2]) + '</div>' : '') + '</a>';
    }).join('');
  }
  input.value = new URLSearchParams(location.search).get('q') || '';
  var timer = null;
  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () {
      run();
      var u = new URL(location.href);
      if (input.value.trim()) u.searchParams.set('q', input.value.trim()); else u.searchParams.delete('q');
      history.replaceState(null, '', u.pathname + u.search);
    }, 150);
  });
  status.textContent = 'Загружаем…';
  fetch('/poisk/index.json').then(function (r) { return r.json(); }).then(function (j) { data = j; run(); })
    .catch(function () { status.textContent = 'Поиск сейчас недоступен. Откройте раздел ниже.'; });
})();
