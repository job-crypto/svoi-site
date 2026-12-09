// Просмотр публичной страницы профиля гостем: один браузер — один просмотр в сутки.
// В cookie хранится только случайный id (без личных данных); сервер хранит его хэш.
(function () {
  try {
    var el = document.querySelector('[data-pv]');
    if (!el) return;
    var id = el.getAttribute('data-pv');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    var m = document.cookie.match(/(?:^|; )svoi_v=([A-Za-z0-9_-]{16,64})/);
    var v = m && m[1];
    if (!v) {
      var a = new Uint8Array(16);
      (window.crypto || window.msCrypto).getRandomValues(a);
      v = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2) }).join('');
      document.cookie = 'svoi_v=' + v + '; Max-Age=31536000; Path=/; SameSite=Lax; Secure';
    }
    var day = new Date().toISOString().slice(0, 10);
    var key = 'svoi_pv_' + id;
    try { if (localStorage.getItem(key) === day) return; } catch (e) {}
    var KEY = 'sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP';
    // Вошёл в веб-приложение «Своих» — считаем как его просмотр (свой профиль сервер не считает).
    var bearer = KEY;
    try {
      var s = JSON.parse(localStorage.getItem('svoi-web-auth') || 'null');
      if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) bearer = s.access_token;
    } catch (e) {}
    fetch('https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/public_profile_view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ p_user: id, p_visitor: v }),
      keepalive: true
    }).then(function () { try { localStorage.setItem(key, day) } catch (e) {} }).catch(function () {});
  } catch (e) {}
})();
