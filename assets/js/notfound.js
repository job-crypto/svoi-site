// Страница 404 = оболочка веб-приложения: любые адреса (/chats/…, /communities/…, новые вопросы)
// открываются приложением. Ссылки продвижения /go/<имя> ведём на /go/?l=<имя> с меткой и источником.
(function () {
  var m = location.pathname.match(/^\/go\/([A-Za-z0-9_-]{2,32})\/?$/);
  if (m) {
    var q = new URLSearchParams(location.search);
    q.set("l", m[1].toLowerCase());
    if (document.referrer && !q.get("r")) q.set("r", document.referrer);
    location.replace("/go/?" + q.toString());
  }
})();
