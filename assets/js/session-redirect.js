// Главная mysvoi.com: кто уже вошёл — сразу попадает в ленту, как на Facebook.
// Гость видит главную. Посмотреть главную, будучи в аккаунте: mysvoi.com/?home=1
(function () {
  try {
    if (/[?&]home=1/.test(location.search)) return;
    var s = JSON.parse(localStorage.getItem("svoi-web-auth") || "null");
    if (s && s.refresh_token) location.replace("/feed");
  } catch (e) { /* без хранилища — остаёмся на главной */ }
})();
