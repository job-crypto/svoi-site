// Просмотр публичной страницы профиля гостем. Ничего не храним на устройстве (ни cookie, ни localStorage):
// сервер склеивает гостя за день по хэшу (соль дня + IP + браузер + профиль), сырой IP не сохраняется.
// В пределах страницы — один вызов (переменная в памяти).
(function () {
  try {
    // Убираем то, что ставила прошлая версия счётчика
    if (document.cookie.indexOf('svoi_v=') !== -1) document.cookie = 'svoi_v=; Max-Age=0; Path=/; SameSite=Lax; Secure';
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var name = localStorage.key(i);
        if (name && name.indexOf('svoi_pv_') === 0) localStorage.removeItem(name);
      }
    } catch (e) {}

    if (window.__svoiPvSent) return;
    var el = document.querySelector('[data-pv]');
    if (!el) return;
    var id = el.getAttribute('data-pv');
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    window.__svoiPvSent = true;

    var KEY = 'sb_publishable_3pdq-wQ5CTa827BUSuAf1g_Qt1GFiIP';
    // Вошёл в веб-приложение «Своих» — считаем как его просмотр (свой профиль сервер не считает).
    // Только читаем уже существующий вход, ничего не записываем.
    var bearer = KEY;
    try {
      var s = JSON.parse(localStorage.getItem('svoi-web-auth') || 'null');
      if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) bearer = s.access_token;
    } catch (e) {}
    fetch('https://pddxelakwkveimmwieux.supabase.co/rest/v1/rpc/public_profile_view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + bearer },
      body: JSON.stringify({ p_user: id }),
      keepalive: true
    }).catch(function () {});
  } catch (e) {}
})();
