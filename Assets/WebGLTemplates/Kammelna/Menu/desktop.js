(function () {
  "use strict";
  var stage, leftBody, leftTabs, chatBody, podium, status, selected = "leaderboard", latest = {}, connection = {}, signature = "", unsubscribe;
  var base = "Menu/assets/";
  function node(tag, cls, value) { var n = document.createElement(tag); n.className = cls || ""; if (value !== undefined) n.textContent = String(value); return n; }
  function image(path, cls) { var n = node("img", cls); n.src = base + path; n.alt = ""; n.draggable = false; return n; }
  function list(value) { return Array.isArray(value) ? value : []; }
  function count(value) { return Math.max(0, Math.floor(Number(value) || 0)); }
  function button(label, action, cls, icon) { var n = node("button", cls, label); n.type = "button"; if (icon) n.prepend(image(icon)); n.addEventListener("click", action); return n; }
  function open(page, payload) { if (window.KammelnaOnline) window.KammelnaOnline.open(page, payload); }
  function blank(text, label, page) { var wrap = node("div", "kd-empty"); wrap.append(image(page === "rooms" ? "room-create.png" : page === "friends" ? "friends.png" : "leaderboard.png"), node("p", "", text), button(label, function () { open(page); }, "kd-white")); return wrap; }
  function renderLeft() {
    leftBody.replaceChildren();
    leftTabs.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.tab === selected)); });
    if (selected === "leaderboard") {
      var ranks = list(latest.leaderboard);
      if (!ranks.length) { leftBody.appendChild(blank("تظهر هنا نتائج المباريات المصنفة المكتملة.", "عرض المتصدرين", "leaderboard")); return; }
      ranks.slice(0, 20).forEach(function (player, index) {
        var row = node("article", "kd-ranking-row"), detail = node("div", "kd-player-copy");
        detail.append(node("strong", "", player.name), node("small", "", count(player.games) + " مباراة · " + count(player.wins) + " انتصار"));
        row.append(node("b", "kd-rank-number", player.rank || index + 1), image("avatar-default.png", "kd-avatar"), detail, image("recovered/ui/" + (index < 3 ? "medal-" + ["first", "second", "third"][index] : "rank1") + ".webp", "kd-medal")); leftBody.appendChild(row);
      });
    } else if (selected === "rooms") {
      var rooms = list(latest.publicRooms).filter(function (room) { return !room.gameType || room.gameType === "baloot"; });
      if (!rooms.length) { leftBody.appendChild(blank(connection.connected ? "لا توجد جلسات عامة الآن. اجمع أصحابك وابدأ جلسة." : "افتح الجلسات للاتصال واللعب مع الآخرين.", "قائمة الجلسات", "rooms")); return; }
      rooms.forEach(function (room) {
        var row = button("", function () { open(latest.room && latest.room.code === room.code ? "room" : "join", { code: room.code, name: room.name, locked: room.locked }); }, "kd-room"), copy = node("div", "kd-player-copy");
        copy.append(node("strong", "", room.name), node("small", "", room.hostName + " · " + list(room.players).length + " / ٤")); row.append(image(room.locked ? "room-lock.png" : "room-unlock.png", "kd-room-lock"), copy);
        var seats = node("div", "kd-seats"); for (var i = 0; i < 4; i++) seats.appendChild(image(i < list(room.players).length ? "avatar-default.png" : "room-seat-plus.png")); row.appendChild(seats); leftBody.appendChild(row);
      });
    } else {
      var friends = list(latest.friends);
      if (!friends.length) { leftBody.appendChild(blank("أضف أصحابك برمز الصداقة وادعهم إلى جلستك.", "الأصدقاء", "friends")); return; }
      friends.forEach(function (friend) { var row = button("", function () { open("friends"); }, "kd-ranking-row"), copy = node("div", "kd-player-copy"); copy.append(node("strong", "", friend.name), node("small", friend.online ? "kd-online" : "", friend.online ? "متصل الآن" : "غير متصل")); row.append(image("avatar-default.png", "kd-avatar"), copy); leftBody.appendChild(row); });
    }
  }
  function renderChat() {
    var p = window.KammelnaPreferences && window.KammelnaPreferences.get(), hidden = p && p.privacy.hideGlobalChat;
    chatBody.replaceChildren();
    if (hidden) { chatBody.appendChild(node("p", "kd-chat-empty", "الدردشة العامة مخفية من إعدادات الخصوصية.")); return; }
    var messages = list(latest.globalChat);
    if (!messages.length) { var prompt = node("div", "kd-chat-empty"); prompt.append(image("chat.png"), node("p", "", connection.connected ? "حياك في الجلسة! لا توجد رسائل بعد." : "أهلاً بك في كملنا"), node("small", "", "افتح الدردشة للحديث مع اللاعبين.")); chatBody.appendChild(prompt); return; }
    messages.slice(-30).forEach(function (message) { var row = node("article", "kd-message"), copy = node("div"); copy.append(node("b", "", message.name), node("p", "", message.text)); row.append(image("avatar-default.png", "kd-avatar"), copy); chatBody.appendChild(row); }); chatBody.scrollTop = chatBody.scrollHeight;
  }
  function renderPodium() {
    podium.replaceChildren(); var ranks = list(latest.leaderboard);
    [1, 0, 2].forEach(function (index) { var entry = ranks[index], place = ["first", "second", "third"][index], item = node("div", "kd-podium-place kd-podium-" + place); item.append(image("recovered/ui/podium-" + place + ".webp", "kd-podium-base"), image("recovered/ui/medal-" + place + ".webp", "kd-podium-medal")); if (entry) { item.append(image("avatar-default.png", "kd-podium-avatar"), node("b", "", entry.name)); } else item.append(node("span", "kd-vacant", "—")); podium.appendChild(item); });
  }
  function refresh(snapshot, state) {
    latest = snapshot || latest; connection = state || connection;
    if (!stage) return;
    var p = window.KammelnaPreferences && window.KammelnaPreferences.get(), key = JSON.stringify([latest.leaderboard, latest.publicRooms, latest.friends, latest.globalChat, connection.connected, p && p.privacy.hideGlobalChat]);
    if (key === signature) return; signature = key;
    status.textContent = connection.connected ? "متصل" : connection.status === "connecting" ? "جارٍ الاتصال…" : "تدريب محلي جاهز";
    renderLeft(); renderChat(); renderPodium();
  }
  function mount() {
    if (stage || window.KammelnaUseBrowserTable === false) return;
    stage = document.querySelector("#kammelna-lobby .kl-stage"); if (!stage) return;
    var left = node("section", "kd-panel kd-left"), leftHead = node("header", "kd-panel-heading", "مجتمع كملنا"); left.setAttribute("aria-label", "اللاعبون والجلسات");
    leftBody = node("div", "kd-left-body"); leftTabs = node("nav", "kd-tabs"); leftTabs.setAttribute("aria-label", "قوائم المجتمع");
    [["leaderboard", "المتصدرون", "leaderboard.png"], ["rooms", "قائمة الجلسات", "room-create.png"], ["friends", "الأصدقاء", "friends.png"]].forEach(function (entry) { var b = button(entry[1], function () { selected = entry[0]; renderLeft(); }, "", entry[2]); b.dataset.tab = entry[0]; leftTabs.appendChild(b); });
    left.append(leftHead, leftBody, leftTabs);
    var right = node("section", "kd-panel kd-right"), rightHead = node("header", "kd-panel-heading", "الدردشة العامة"); right.setAttribute("aria-label", "دردشة اللاعبين");
    podium = node("div", "kd-podium"); podium.setAttribute("aria-label", "أعلى ثلاثة لاعبين في التصنيف"); chatBody = node("div", "kd-chat-body");
    var compose = button("اكتب رسالة…", function () { open("chat", { channel: "global" }); }, "kd-compose", "chat.png"); right.append(rightHead, podium, chatBody, compose);
    var store = button("المتجر · كل شيء مجاني", function () { window.KammelnaInterface.open("store"); }, "kd-store", "store.png");
    status = node("span", "kd-connection", "تدريب محلي جاهز");
    var free = button("∞", function () { window.KammelnaInterface.open("store"); }, "kd-free", "gold-cards.png"); free.setAttribute("aria-label", "كل التصاميم متاحة مجاناً");
    stage.append(left, right, store, status, free);
    if (window.KammelnaServices) unsubscribe = window.KammelnaServices.subscribe(refresh);
    if (window.KammelnaPreferences) window.KammelnaPreferences.subscribe(function () { signature = ""; refresh(); }); refresh();
  }
  window.KammelnaDesktop = { mount: mount, refresh: refresh };
}());
