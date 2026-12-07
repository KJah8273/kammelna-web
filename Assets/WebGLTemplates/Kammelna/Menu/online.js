(function () {
  "use strict";

  var bridge = null, services = null, unsubscribe = null, restoreStarted = false;
  var state = { user: null, room: null, publicRooms: [], friends: [], requests: [], sentRequests: [], invitations: [], blocked: [], leaderboard: [], globalChat: [] };
  var connection = { status: "idle", connected: false };
  var capabilities = { online: false, wallpaper: false, stateAck: false };
  var root = null, content = null, title = null, notice = null, connectionLabel = null, reconnectButton = null, nav = null;
  var view = "mode", refs = {}, dataKey = "", lastFocus = null, returnToTable = false;
  var nativeMode = false, followRoom = false, viewEpoch = 0, presentation = null, presentationExplicit = false, lastPresentation = "";
  var serverTimeSample = 0, serverTimeObservedAt = 0;
  var nativeActionPending = false, lastServerWallpaper = "", desiredWallpaper = "", appliedWallpaper = "", wallpaperWork = null;
  var pending = Object.create(null), chatDrafts = Object.create(null), chatChannel = "global";
  var confirmation = null, confirmationFocus = null, sessionWork = null;
  var assetRoot = "Menu/assets/", leaderboardScope = "all";
  try { if (document.currentScript && document.currentScript.src) assetRoot = new URL("assets/", document.currentScript.src).href; } catch (_) {}

  function lobby() { return window.KammelnaLobby; }
  function browserTable() { return window.KammelnaUseBrowserTable !== false && !!window.KammelnaTable; }
  function list(value) { return Array.isArray(value) ? value : []; }
  function text(value) { return value == null ? "" : String(value); }
  function number(value) { return Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0; }
  function monotonicNow() { return window.performance && typeof window.performance.now === "function" ? window.performance.now() : Date.now(); }
  function serverNow() { return serverTimeSample > 0 ? Math.floor(serverTimeSample + Math.max(0, monotonicNow() - serverTimeObservedAt)) : 0; }
  function el(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = text(value);
    return node;
  }
  function image(name, className) {
    var img = el("img", className || "ko-icon"); img.src = assetRoot + name; img.alt = ""; img.draggable = false; return img;
  }
  function button(label, action, className, icon) {
    var node = el("button", "ko-button " + (className || "")); node.type = "button";
    if (icon) node.appendChild(image(icon)); node.appendChild(el("span", "", label));
    node.addEventListener("click", action); return node;
  }
  function heading(value) { return el("h3", "ko-section-title", value); }
  function empty(value) { return el("p", "ko-empty", value); }
  function safeError(error) {
    var message = error && error.message;
    return typeof message === "string" && /[\u0600-\u06ff]/.test(message) ? message.slice(0, 240) : "تعذر تنفيذ الطلب. حاول مجدداً.";
  }
  function tell(message, error) {
    if (!notice) return; notice.textContent = message || ""; notice.hidden = !message;
    notice.classList.toggle("ko-notice-error", !!error);
  }
  function isReady() { return browserTable() || !!(bridge && typeof bridge.isReady === "function" && bridge.isReady()); }
  function supportsOnline() { return browserTable() || capabilities.online === true && capabilities.stateAck === true && isReady(); }
  function roomHost() { return !!(state.room && state.user && state.room.hostId === state.user.id); }
  function roomOpen() { return !!(state.room && !state.room.game && list(state.room.players).length < 4); }
  function disabled(node, value, why) { node.disabled = !!value; if (why) node.title = why; return node; }
  function group() { return el("div", "ko-actions"); }
  function input(type, name, maxLength) {
    var node = el("input", "ko-input"); node.type = type; node.name = name;
    if (maxLength) node.maxLength = maxLength; return node;
  }
  function field(label, node, hint) {
    var wrap = el("label", "ko-field"); wrap.appendChild(el("span", "ko-field-label", label)); wrap.appendChild(node);
    if (hint) wrap.appendChild(el("small", "ko-hint", hint)); return wrap;
  }
  function checked(label, value) {
    var node = input("checkbox", "locked"); node.checked = !!value;
    var wrap = el("label", "ko-check"); wrap.append(node, image("room-lock.png"), el("span", "", label));
    return { node: node, wrap: wrap };
  }
  function formButton(label, className) {
    var node = button(label, function () {}, className || "ko-primary"); node.type = "submit"; return node;
  }
  function service() {
    if (!services) services = window.KammelnaServices;
    if (!services) throw new Error("خدمة الاتصال غير متاحة في هذه النسخة."); return services;
  }
  async function ensureSession() {
    if (sessionWork) return sessionWork;
    sessionWork = (async function () {
      var client = service();
      if (!state.user || !connection.connected) await client.ensureSession(lobby() ? lobby().getPlayerName() : "لاعب ضيف");
      client.startPolling(); return client.getState();
    }());
    try { return await sessionWork; } finally { sessionWork = null; }
  }
  async function request(route, body) { await ensureSession(); return service().request(route, body || {}); }
  async function busy(key, node, operation) {
    if (pending[key]) return false;
    pending[key] = true;
    if (node) { node.disabled = true; node.setAttribute("aria-busy", "true"); }
    try { return await operation(); }
    catch (error) { tell(safeError(error), true); return false; }
    finally {
      delete pending[key];
      if (node) { node.disabled = false; node.removeAttribute("aria-busy"); }
      render(true);
    }
  }
  function createRoot() {
    if (root) return;
    root = el("section", "ko-root"); root.id = "kammelna-online"; root.lang = "ar"; root.dir = "rtl"; root.hidden = true;
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-labelledby", "ko-title");
    var shell = el("div", "ko-shell"), header = el("header", "ko-header");
    var back = button("الرئيسية", close, "ko-back", "home.png"); back.setAttribute("aria-label", "إغلاق والعودة");
    title = el("h2", "ko-title", "اللعب"); title.id = "ko-title"; title.tabIndex = -1;
    header.append(back, title, image("logo.png", "ko-logo"));
    connectionLabel = el("p", "ko-connection"); connectionLabel.setAttribute("role", "status");
    reconnectButton = button("إعادة الاتصال", function () { busy("reconnect", reconnectButton, async function () { await ensureSession(); tell("تم الاتصال."); }); }, "ko-small ko-reconnect"); reconnectButton.hidden = true;
    nav = el("nav", "ko-tabs"); nav.setAttribute("aria-label", "أقسام اللعب المتصل");
    [["rooms", "الجلسات", "room-create.png"], ["friends", "الأصدقاء", "friends.png"], ["leaderboard", "المتصدرون", "leaderboard.png"], ["chat", "الدردشة", "chat.png"]].forEach(function (item) {
      var tab = button(item[1], function () { open(item[0]); }, "ko-tab", item[2]); tab.dataset.view = item[0]; nav.appendChild(tab);
    });
    notice = el("p", "ko-notice"); notice.setAttribute("role", "status"); notice.setAttribute("aria-live", "polite"); notice.hidden = true;
    content = el("div", "ko-content"); shell.append(header, connectionLabel, reconnectButton, nav, notice, content); root.appendChild(shell); document.body.appendChild(root);
    root.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { event.preventDefault(); if (confirmation) dismissConfirmation(); else close(); return; }
      if (event.key !== "Tab") return;
      var area = confirmation || root;
      var nodes = Array.prototype.filter.call(area.querySelectorAll("button,input,select,textarea,[tabindex='0']"), function (node) {
        return !node.disabled && !node.hidden && node.getClientRects().length > 0;
      });
      if (!nodes.length) return;
      var first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && (document.activeElement === first || !area.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !area.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    });
  }
  function dismissConfirmation() {
    if (!confirmation) return; confirmation.remove(); confirmation = null;
    if (confirmationFocus && document.contains(confirmationFocus)) confirmationFocus.focus({ preventScroll: true }); confirmationFocus = null;
  }
  function confirmAction(message, label, operation) {
    dismissConfirmation(); confirmationFocus = document.activeElement;
    confirmation = el("div", "ko-confirm-layer");
    var panel = el("section", "ko-confirm"); panel.setAttribute("role", "alertdialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "ko-confirm-message");
    var paragraph = el("p", "", message); paragraph.id = "ko-confirm-message";
    var actions = group(), cancel = button("إلغاء", dismissConfirmation), accept = button(label, function () { dismissConfirmation(); operation(); }, "ko-primary");
    actions.append(cancel, accept); panel.append(paragraph, actions); confirmation.appendChild(panel); root.appendChild(confirmation); cancel.focus();
  }
  function saveChatDraft() { if (view === "chat" && refs.message) chatDrafts[refs.chatKey] = refs.message.value; }
  function hideOverlay() {
    saveChatDraft(); dismissConfirmation(); if (root) root.hidden = true;
    var menu = document.getElementById("kammelna-lobby"); if (menu) menu.removeAttribute("inert");
    var tableRoot = document.getElementById("kammelna-table"); if (tableRoot) tableRoot.removeAttribute("inert");
  }
  function close() {
    viewEpoch++; followRoom = false; hideOverlay();
    if (returnToTable && nativeMode) {
      if (browserTable()) window.KammelnaTable.show();
      else { var canvas = document.getElementById("unity-canvas"); if (canvas) canvas.focus({ preventScroll: true }); }
    } else {
      nativeMode = false;
      if (browserTable()) window.KammelnaTable.hide();
      else Promise.resolve(bridge && bridge.showOnlineHome ? bridge.showOnlineHome() : null).catch(function () { if (lobby()) lobby().show(); });
      if (lobby()) lobby().show();
      if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    }
    returnToTable = false;
  }
  function open(page, payload, settings) {
    createRoot(); saveChatDraft(); dismissConfirmation(); settings = settings || {};
    if (root.hidden) { lastFocus = document.activeElement; returnToTable = !!settings.fromTable; }
    if (returnToTable && browserTable()) window.KammelnaTable.hide();
    viewEpoch++; view = page; refs = {}; dataKey = ""; content.replaceChildren(); root.hidden = false; tell("");
    var menu = document.getElementById("kammelna-lobby"); if (menu) menu.setAttribute("inert", "");
    var tableRoot = document.getElementById("kammelna-table"); if (tableRoot) tableRoot.setAttribute("inert", "");
    var titles = { mode: "العب بلوت", rooms: "قائمة الجلسات", create: "إنشاء جلسة", join: "دخول جلسة", room: "غرفتك", settings: "إعدادات الجلسة", friends: "الأصدقاء", leaderboard: "المتصدرون", chat: "الدردشة" };
    title.textContent = titles[page] || "بلوت"; nav.hidden = page === "mode";
    nav.querySelectorAll("[data-view]").forEach(function (tab) { tab.setAttribute("aria-current", tab.dataset.view === page ? "page" : "false"); });
    if (page === "mode") buildMode();
    else if (page === "rooms") buildRooms();
    else if (page === "create") buildCreate();
    else if (page === "join") buildJoin(payload || {});
    else if (page === "room") { followRoom = true; buildRoom(); }
    else if (page === "settings") buildSettings();
    else if (page === "friends") buildFriends();
    else if (page === "leaderboard") buildLeaderboard();
    else if (page === "chat") buildChat(payload && payload.channel);
    render(true); title.focus({ preventScroll: true });
    if (page !== "mode") ensureSession().then(function () { render(true); maybePresent(); }).catch(function (error) { tell(safeError(error), true); });
    return true;
  }
  function buildMode() {
    var intro = el("p", "ko-intro", "اختر كيف تريد اللعب"), choices = el("div", "ko-mode-choices ko-mode");
    var online = button("اللعب عبر الإنترنت", function () { open(state.room ? "room" : "rooms"); }, "ko-mode-choice", "friends.png");
    online.appendChild(el("small", "", "أنشئ جلسة أو انضم إلى أصدقائك"));
    var offline = button("تدريب محلي", function () {
      busy("offline", offline, async function () {
        if (!isReady()) { tell("جارٍ تجهيز اللعبة. يمكنك فتح الجلسات والأصدقاء الآن.", true); return false; }
        var ok = browserTable() && window.KammelnaInterface ? window.KammelnaInterface.startPractice(false) : await bridge.startOfflineGame(false);
        if (ok !== false) { followRoom = false; nativeMode = false; hideOverlay(); return true; }
        tell("تعذر فتح التدريب المحلي. حاول مجدداً.", true); return false;
      });
    }, "ko-mode-choice", "card-back.png");
    offline.appendChild(el("small", "", "بلوت مع لاعبين آليين على هذا الجهاز"));
    online.setAttribute("aria-label", "اللعب عبر الإنترنت"); offline.setAttribute("aria-label", "تدريب محلي");
    refs.localButton = offline; choices.append(online, offline); content.append(intro, choices);
    refs.modeRoom = el("div"); content.appendChild(refs.modeRoom);
  }
  function buildRooms() {
    var actions = group();
    actions.append(button("إنشاء جلسة", function () { open("create"); }, "ko-primary", "room-create.png"), button("الدخول برمز", function () { open("join"); }, "", "room-lock.png"));
    var refresh = button("تحديث", function () { busy("refresh", refresh, async function () { await ensureSession(); await service().request("/rooms", {}); tell("تم تحديث الجلسات."); }); }); actions.appendChild(refresh);
    refs.activeRoom = el("div"); refs.invitations = el("div", "ko-invitations"); refs.rooms = el("div", "ko-room-list");
    var filters = el("div", "ko-room-filters"), search = input("search", "roomSearch", 60), availability = el("select", "ko-input"), lockFilter = el("select", "ko-input");
    search.placeholder = "ابحث باسم الجلسة أو المضيف"; search.setAttribute("aria-label", "البحث عن جلسة");
    [["all", "كل الجلسات"], ["open", "مقاعد متاحة"], ["playing", "مباريات جارية"]].forEach(function (pair) { var o = el("option", "", pair[1]); o.value = pair[0]; availability.appendChild(o); }); availability.setAttribute("aria-label", "حالة الجلسة");
    [["all", "كل الأقفال"], ["unlocked", "بدون كلمة مرور"], ["locked", "بكلمة مرور"]].forEach(function (pair) { var o = el("option", "", pair[1]); o.value = pair[0]; lockFilter.appendChild(o); }); lockFilter.setAttribute("aria-label", "قفل الجلسة");
    refs.roomSearch = search; refs.roomAvailability = availability; refs.roomLock = lockFilter;
    [search, availability, lockFilter].forEach(function (n) { n.addEventListener(n === search ? "input" : "change", renderRooms); });
    filters.append(search, availability, lockFilter);
    content.append(actions, refs.activeRoom, refs.invitations, filters, heading("الجلسات العامة"), refs.rooms);
  }
  function privacyFields(form, room) {
    var visibility = el("select", "ko-input"); visibility.name = "visibility";
    [["public", "عامة · تظهر في قائمة الجلسات"], ["private", "خاصة · دخول بالرمز وكلمة المرور"]].forEach(function (pair) { var option = el("option", "", pair[1]); option.value = pair[0]; visibility.appendChild(option); });
    visibility.value = room ? room.visibility : "public";
    var lock = checked("قفل الجلسة بكلمة مرور", !!(room && room.locked));
    var password = input("password", "password", 64); password.minLength = 4; password.autocomplete = "new-password";
    var passwordField = field(room && room.locked ? "كلمة مرور جديدة" : "كلمة المرور", password, room && room.locked ? "اتركها فارغة للاحتفاظ بكلمة المرور الحالية." : "من ٤ إلى ٦٤ حرفاً. شاركها مع من تريد دعوتهم.");
    function update() {
      var privateRoom = visibility.value === "private"; if (privateRoom) lock.node.checked = true;
      lock.node.disabled = privateRoom; passwordField.hidden = !lock.node.checked;
      password.required = lock.node.checked && !(room && room.locked); password.disabled = !lock.node.checked;
    }
    visibility.addEventListener("change", update); lock.node.addEventListener("change", update);
    form.append(field("ظهور الجلسة", visibility), lock.wrap, passwordField); update();
    return { visibility: visibility, locked: lock.node, password: password };
  }
  function buildCreate() {
    var form = el("form", "ko-form ko-create-form"); form.autocomplete = "off";
    var name = input("text", "roomName", 40); name.required = true; name.value = lobby() ? "جلسة " + lobby().getPlayerName() : "جلسة بلوت";
    form.appendChild(field("اسم الجلسة", name)); var privacy = privacyFields(form, null);
    form.appendChild(el("p", "ko-hint", "يلعب أربعة أشخاص في فريقين. يمكنك دعوة أصدقائك بعد إنشاء الجلسة."));
    var submit = formButton("إنشاء جلسة بلوت"); form.appendChild(submit); content.appendChild(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault(); if (!form.reportValidity()) return;
      var body = { name: name.value.trim(), gameType: "baloot", visibility: privacy.visibility.value };
      if (!body.name) { name.focus(); tell("اكتب اسم الجلسة.", true); return; }
      if (privacy.locked.checked) body.password = privacy.password.value;
      busy("create", submit, async function () { await request("/rooms/create", body); privacy.password.value = ""; open("room"); });
    });
  }
  function buildJoin(payload) {
    var form = el("form", "ko-form"); form.autocomplete = "off";
    if (payload.name) form.appendChild(el("p", "ko-intro", payload.name));
    var code = input("text", "roomCode", 50); code.required = true; code.autocapitalize = "characters"; code.spellcheck = false; code.dir = "ltr"; code.value = text(payload.code);
    var password = input("password", "roomPassword", 64); password.minLength = 4; password.required = payload.locked === true; password.autocomplete = "off";
    form.append(field("رمز الجلسة", code), field("كلمة المرور", password, "أدخلها إذا كانت الجلسة مقفلة، حتى عند الدخول من دعوة."));
    var submit = formButton("الانضمام إلى الجلسة"); form.appendChild(submit); content.appendChild(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault(); if (!form.reportValidity()) return;
      var body = { code: code.value.trim().toUpperCase() }; if (password.value) body.password = password.value;
      busy("join", submit, async function () {
        try { await request("/rooms/join", body); password.value = ""; open("room"); }
        catch (error) {
          if (error.code === "ROOM_PASSWORD_REQUIRED" || error.code === "ROOM_PASSWORD_INCORRECT") { password.required = true; password.focus(); }
          throw error;
        }
      });
    });
  }
  function buildRoom() { refs.room = el("div", "ko-waiting"); content.appendChild(refs.room); }
  function buildSettings() {
    var room = state.room;
    if (!room || !roomHost() || room.game) { content.appendChild(empty("إعدادات الجلسة متاحة لمنشئها قبل بدء المباراة.")); return; }
    var form = el("form", "ko-form"), privacy = privacyFields(form, room), submit = formButton("حفظ إعدادات الجلسة");
    form.appendChild(submit); content.appendChild(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault(); if (!form.reportValidity()) return;
      var body = { visibility: privacy.visibility.value, locked: privacy.locked.checked };
      if (privacy.locked.checked && privacy.password.value) body.password = privacy.password.value;
      busy("settings", submit, async function () { await request("/rooms/settings", body); privacy.password.value = ""; open("room"); tell("تم حفظ إعدادات الجلسة."); });
    });
  }
  function buildFriends() {
    refs.friendCode = el("div", "ko-own-code"); content.appendChild(refs.friendCode);
    var form = el("form", "ko-inline-form"), handle = input("text", "friendCode", 50); handle.required = true; handle.dir = "ltr"; handle.autocapitalize = "characters"; handle.spellcheck = false; handle.autocomplete = "off";
    var submit = formButton("إرسال طلب"); form.append(field("أضف صديقاً برمزه", handle), submit); content.appendChild(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault(); if (!form.reportValidity()) return;
      var sent = handle.value;
      busy("friend-request", submit, async function () { await request("/friends/request", { handle: sent.trim().toUpperCase() }); if (handle.value === sent) handle.value = ""; tell("أُرسل طلب الصداقة."); });
    });
    refs.friendLists = el("div", "ko-friend-lists"); content.appendChild(refs.friendLists);
  }
  function buildLeaderboard() {
    var tabs = group();
    [["all", "الترتيب العام"], ["friends", "الأصدقاء"]].forEach(function (pair) { var tab = button(pair[1], function () { leaderboardScope = pair[0]; open("leaderboard"); }, leaderboardScope === pair[0] ? "ko-primary" : ""); tab.setAttribute("aria-pressed", String(leaderboardScope === pair[0])); tabs.appendChild(tab); }); content.appendChild(tabs);
    content.appendChild(el("p", "ko-hint", "تُحسب نتائج المباريات المكتملة بين أربعة لاعبين بشريين. المباريات باللاعبين الآليين أو البدائل التلقائية لا تدخل التصنيف."));
    refs.rankings = el("div", "ko-rankings"); content.appendChild(refs.rankings);
  }
  function chatKey(channel) { return channel === "room" ? "room:" + (state.room ? state.room.code : "none") : "global"; }
  function buildChat(channel) {
    if (channel) chatChannel = channel; if (chatChannel === "room" && !state.room) chatChannel = "global";
    if (chatChannel === "global" && window.KammelnaPreferences && window.KammelnaPreferences.get().privacy.hideGlobalChat) {
      refs.chatHidden = true; content.append(empty("الدردشة العامة مخفية على هذا الجهاز."), button("إظهار الدردشة", function () { window.KammelnaPreferences.update({ privacy: { hideGlobalChat: false } }); open("chat", { channel: "global" }); }, "ko-primary"));
      if (state.room) content.appendChild(button("دردشة الجلسة", function () { open("chat", { channel: "room" }, { fromTable: returnToTable }); })); return;
    }
    refs.chatTabs = group();
    ["global", "room"].forEach(function (value) {
      var tab = button(value === "global" ? "الدردشة العامة" : "دردشة الجلسة", function () { open("chat", { channel: value }, { fromTable: returnToTable }); }, "ko-chat-tab");
      tab.dataset.channel = value; tab.setAttribute("aria-pressed", String(value === chatChannel)); refs.chatTabs.appendChild(tab);
    });
    refs.messages = el("div", "ko-messages"); refs.messages.setAttribute("role", "log"); refs.messages.setAttribute("aria-live", "polite"); refs.messages.setAttribute("aria-relevant", "additions"); refs.messages.tabIndex = 0;
    refs.chatKey = chatKey(chatChannel);
    var form = el("form", "ko-chat-form"), message = el("textarea", "ko-input ko-chat-input"); message.name = "message"; message.rows = 2; message.maxLength = 200; message.required = true; message.setAttribute("aria-label", "رسالتك"); message.placeholder = "اكتب رسالة…"; message.value = chatDrafts[refs.chatKey] || "";
    refs.message = message; refs.send = formButton("إرسال"); form.append(message, refs.send); content.append(refs.chatTabs, refs.messages, form);
    form.addEventListener("submit", function (event) {
      event.preventDefault(); if (!form.reportValidity() || !message.value.trim()) return;
      var original = message.value, key = refs.chatKey, channelAtSend = chatChannel, roomCode = state.room && state.room.code;
      chatDrafts[key] = original;
      busy("send:" + key, refs.send, async function () {
        await ensureSession();
        if (channelAtSend === "room" && (!state.room || state.room.code !== roomCode)) throw new Error("تغيّرت الجلسة. افتح دردشتها مجدداً.");
        var body = { text: original.trim() }; if (channelAtSend === "room") body.code = roomCode;
        await service().request(channelAtSend === "room" ? "/rooms/chat" : "/chat/send", body);
        if (chatDrafts[key] === original) delete chatDrafts[key];
        if (view === "chat" && refs.chatKey === key && refs.message.value === original) refs.message.value = "";
        tell("");
      });
    });
  }
  function statusLabel(room) { return room.status === "playing" ? "مباراة جارية" : room.status === "finished" ? "مباراة منتهية" : "بانتظار اللاعبين"; }
  function activeRoomCard(room) {
    var row = el("section", "ko-active-room"); row.append(el("div", "", "جلستك الحالية: " + room.name), button("العودة إلى الجلسة", function () { open("room"); }, "ko-primary")); return row;
  }
  function renderRooms() {
    refs.activeRoom.replaceChildren(); if (state.room) refs.activeRoom.appendChild(activeRoomCard(state.room));
    refs.invitations.replaceChildren();
    if (list(state.invitations).length) {
      refs.invitations.appendChild(heading("دعوات الجلسات"));
      state.invitations.forEach(function (invite) {
        var row = el("div", "ko-person-row"), label = el("div", "ko-person-copy");
        label.append(el("strong", "", invite.roomName), el("small", "", "دعوة من " + invite.from));
        row.append(label, button("عرض الدعوة", function () { open("join", { code: invite.code, name: invite.roomName }); })); refs.invitations.appendChild(row);
      });
    }
    refs.rooms.replaceChildren(); var query = refs.roomSearch ? refs.roomSearch.value.trim().toLocaleLowerCase() : "", availability = refs.roomAvailability ? refs.roomAvailability.value : "all", lock = refs.roomLock ? refs.roomLock.value : "all";
    var rooms = list(state.publicRooms).filter(function (room) { return (!room.gameType || room.gameType === "baloot") && (!query || (room.name + " " + room.hostName).toLocaleLowerCase().indexOf(query) !== -1) && (availability === "all" || availability === "open" && room.canJoin || availability === "playing" && room.status === "playing") && (lock === "all" || lock === "locked" && room.locked || lock === "unlocked" && !room.locked); });
    if (!rooms.length) { refs.rooms.appendChild(empty(connection.connected ? query || availability !== "all" || lock !== "all" ? "لا توجد جلسات تطابق بحثك." : "لا توجد جلسات عامة الآن. أنشئ جلسة وادعُ أصدقاءك." : "اتصل لعرض الجلسات المتاحة.")); return; }
    rooms.forEach(function (room) {
      var card = el("article", "ko-room-card"), header = el("div", "ko-room-card-header");
      var info = el("div"); info.append(el("h3", "", room.name), el("small", "", "المضيف: " + room.hostName));
      header.append(info, image(room.locked ? "room-lock.png" : "room-unlock.png", "ko-room-lock"));
      var occupants = el("div", "ko-room-occupants");
      for (var seatIndex = 0; seatIndex < 4; seatIndex++) { var player = list(room.players)[seatIndex], seatItem = el("div", "ko-mini-seat"); seatItem.append(image(player ? "avatar-default.png" : "room-seat-plus.png"), el("span", "", player ? text(player.name) + (player.bot ? " · آلي" : "") : "مقعد متاح")); occupants.appendChild(seatItem); }
      var meta = el("div", "ko-room-meta"); meta.append(el("span", "", statusLabel(room)), el("span", "", list(room.players).length + " / ٤ لاعبين"));
      var join = button(state.room && state.room.code === room.code ? "جلستك الحالية" : room.locked ? "دخول بكلمة مرور" : "انضمام", function () {
        if (state.room && state.room.code === room.code) open("room"); else open("join", { code: room.code, name: room.name, locked: room.locked });
      }, "ko-primary");
      disabled(join, !(state.room && state.room.code === room.code) && (!room.canJoin || !!state.room), state.room ? "غادر جلستك الحالية قبل الانضمام إلى أخرى." : "الجلسة غير مفتوحة الآن.");
      card.append(header, occupants, meta, join); refs.rooms.appendChild(card);
    });
  }
  function copyCode(value, node) {
    busy("copy", node, async function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { tell("يمكنك تحديد الرمز المعروض ونسخه."); return; }
      await navigator.clipboard.writeText(value); tell("تم نسخ الرمز.");
    });
  }
  function renderRoom() {
    refs.room.replaceChildren(); var room = state.room;
    if (!room) { refs.room.append(empty("أنت لست في جلسة الآن."), button("عرض الجلسات", function () { open("rooms"); }, "ko-primary")); return; }
    var details = el("section", "ko-room-details"), label = el("div");
    label.append(el("h3", "", room.name), el("p", "ko-hint", (room.visibility === "private" ? "جلسة خاصة" : "جلسة عامة") + " · " + (room.locked ? "مقفلة بكلمة مرور" : "غير مقفلة")));
    var code = el("bdi", "ko-code", room.code), copy = button("نسخ الرمز", function () { copyCode(room.code, copy); });
    details.append(label, code, copy); refs.room.appendChild(details);
    if (room.locked) refs.room.appendChild(el("p", "ko-hint", "من ينضم يحتاج إلى كلمة المرور التي اختارها منشئ الجلسة. الدعوة لا تتجاوز القفل."));
    var teams = el("div", "ko-teams");
    [[0, 2], [1, 3]].forEach(function (seats, index) {
      var team = el("section", "ko-team"); team.appendChild(heading("الفريق " + (index === 0 ? "الأول" : "الثاني")));
      seats.forEach(function (seat) {
        var player = list(room.players).filter(function (p) { return p.seat === seat; })[0];
        var item = el("div", "ko-seat");
        if (player) {
          item.append(image("avatar-default.png", "ko-avatar"), el("strong", "ko-seat-name", player.name));
          var badges = [player.bot ? "لاعب آلي" : player.online ? "متصل" : "بعيد"];
          if (state.user && player.id === state.user.id) badges.push("أنت"); if (player.id === room.hostId) badges.push("المضيف");
          item.appendChild(el("small", "ko-seat-status" + (player.online && !player.bot ? " ko-online" : ""), badges.join(" · ")));
        } else {
          var seatArt = el("div", "ko-empty-seat"); seatArt.appendChild(image("room-seat-plus.png", "ko-seat-plus"));
          item.append(seatArt, el("strong", "", "مقعد متاح"), button("دعوة صديق", function () { open("friends"); }, "ko-small"));
        }
        team.appendChild(item);
      }); teams.appendChild(team);
    }); refs.room.appendChild(teams);
    var actions = group(), humans = list(room.players).filter(function (p) { return !p.bot; }).length;
    if (room.game) {
      var play = button("العودة إلى الطاولة", function () { followRoom = true; maybePresent(true); }, "ko-primary");
      disabled(play, !supportsOnline(), "تحتاج هذه الطاولة إلى إصدار اللعبة الذي يدعم الاتصال."); actions.appendChild(play);
      var ranked = room.rankingEligible ? "مباراة مصنفة" : "مباراة دون تصنيف";
      if (room.unrankedReason === "bots") ranked += " · تحتوي على لاعبين آليين";
      else if (room.unrankedReason === "timeout") ranked += " · نُفّذت حركة بعد انتهاء المهلة";
      else if (room.unrankedReason === "player-left") ranked += " · غادر أحد اللاعبين";
      refs.room.appendChild(el("p", "ko-ranking-note", ranked));
    }
    if (roomHost() && (!room.game || room.status === "finished")) {
      var start = button(room.status === "finished" ? "مباراة جديدة بأربعة لاعبين" : "ابدأ بأربعة لاعبين", function () { startRoom(false, start); }, "ko-primary");
      disabled(start, humans < 4 || !supportsOnline() || !!pending.start, humans < 4 ? "انتظر اكتمال أربعة لاعبين." : "اللعبة المتصلة غير جاهزة بعد."); actions.appendChild(start);
      if (humans < 4) {
        var bots = button("إكمال المقاعد بلاعبين آليين", function () {
          confirmAction("ستُملأ المقاعد المتبقية بلاعبين آليين. هذه المباراة لا تدخل التصنيف.", "ابدأ دون تصنيف", function () { startRoom(true, bots); });
        }); disabled(bots, !supportsOnline() || !!pending.start); actions.appendChild(bots);
      }
    } else if (!room.game) refs.room.appendChild(el("p", "ko-hint", "يبدأ المضيف المباراة عند اكتمال أربعة لاعبين، أو يختار الإكمال بلاعبين آليين دون تصنيف."));
    if (!supportsOnline()) refs.room.appendChild(el("p", "ko-capability-note", isReady() ? "هذا الإصدار لا يدعم الطاولات المتصلة بعد. يمكنك استخدام الجلسات والأصدقاء والدردشة." : "جارٍ تجهيز اللعبة. تبقى الجلسة والدردشة متاحتين أثناء التحميل."));
    actions.append(button("دردشة الجلسة", function () { open("chat", { channel: "room" }); }, "", "chat.png"));
    if (roomOpen()) actions.append(button("دعوة الأصدقاء", function () { open("friends"); }, "", "friends.png"));
    if (roomHost() && !room.game) actions.append(button("إعدادات الجلسة", function () { open("settings"); }, "", "room-lock.png"));
    var leave = button("مغادرة الجلسة", function () {
      confirmAction(room.status === "playing" ? "ستغادر المباراة ويحل لاعب آلي محلك، ولن تدخل نتيجتها التصنيف. هل تريد المغادرة؟" : "هل تريد مغادرة هذه الجلسة؟", "مغادرة", function () {
        busy("leave", leave, async function () { await request("/rooms/leave", {}); followRoom = false; nativeMode = false; lastPresentation = ""; await bridge.showOnlineHome(); returnToTable = false; open("rooms"); });
      });
    }, "ko-danger"); actions.appendChild(leave); refs.room.appendChild(actions);
  }
  async function startRoom(bots, node) {
    return busy("start", node, async function () {
      if (!supportsOnline()) throw new Error("الطاولة المتصلة غير جاهزة في هذا الإصدار.");
      await request("/rooms/start", { bots: bots === true }); followRoom = true; await maybePresent(true);
    });
  }
  function personRow(person, subtitle) {
    var row = el("div", "ko-person-row"), copy = el("div", "ko-person-copy");
    copy.append(el("strong", "", person.name), el("small", "", subtitle || "")); row.append(image("avatar-default.png", "ko-avatar"), copy); return row;
  }
  function socialButton(label, route, body, success, className) {
    var node = button(label, function () { busy(route + ":" + (body.id || ""), node, async function () { await request(route, body); tell(success || "تم."); }); }, className || "ko-small");
    return node;
  }
  function renderFriends() {
    refs.friendCode.replaceChildren();
    if (state.user) {
      var copy = button("نسخ رمزك", function () { copyCode(state.user.handle, copy); }, "ko-small");
      refs.friendCode.append(el("span", "", "رمز صداقتك"), el("bdi", "ko-code", state.user.handle), copy);
    }
    var container = refs.friendLists; container.replaceChildren();
    if (list(state.requests).length) {
      container.appendChild(heading("طلبات الصداقة"));
      state.requests.forEach(function (request) {
        var row = personRow(request.user, request.user.handle), actions = group();
        actions.append(socialButton("قبول", "/friends/respond", { id: request.from, accept: true }, "تم قبول الصداقة.", "ko-small ko-primary"), socialButton("رفض", "/friends/respond", { id: request.from, accept: false }, "تم رفض الطلب.")); row.appendChild(actions); container.appendChild(row);
      });
    }
    container.appendChild(heading("أصدقاؤك"));
    if (!list(state.friends).length) container.appendChild(empty("أضف صديقاً باستخدام رمزه لتدعوه إلى جلستك."));
    list(state.friends).forEach(function (friend) {
      var row = personRow(friend, (friend.online ? "متصل" : "غير متصل") + " · " + friend.handle), actions = group();
      var invite = socialButton("دعوة", "/rooms/invite", { id: friend.id, code: state.room ? state.room.code : "" }, "أُرسلت دعوة الجلسة."); disabled(invite, !roomOpen(), "تحتاج إلى جلسة مفتوحة لدعوة صديق.");
      actions.append(invite, button("إزالة", function () {
        confirmAction("إزالة " + friend.name + " من أصدقائك؟", "إزالة", function () { busy("remove:" + friend.id, null, async function () { await request("/friends/remove", { id: friend.id }); tell("تمت إزالة الصديق."); }); });
      }, "ko-small"), blockButton(friend)); row.appendChild(actions); container.appendChild(row);
    });
    if (list(state.sentRequests).length) {
      container.appendChild(heading("طلبات أرسلتها")); state.sentRequests.forEach(function (request) { container.appendChild(personRow(request.user, "بانتظار الموافقة")); });
    }
    if (list(state.blocked).length) {
      container.appendChild(heading("المحظورون")); state.blocked.forEach(function (person) { var row = personRow(person, "محظور"); row.appendChild(socialButton("إلغاء الحظر", "/friends/unblock", { id: person.id }, "تم إلغاء الحظر.")); container.appendChild(row); });
    }
  }
  function blockButton(person) {
    return button("حظر", function () {
      confirmAction("حظر " + person.name + " وإخفاء رسائله وطلبات صداقته؟", "حظر", function () {
        busy("block:" + person.id, null, async function () { await request("/friends/block", { id: person.id }); tell("تم حظر اللاعب."); });
      });
    }, "ko-small ko-danger");
  }
  function renderLeaderboard() {
    refs.rankings.replaceChildren(); var rows = list(state.leaderboard);
    if (leaderboardScope === "friends") { var friendIds = new Set(list(state.friends).map(function (f) { return f.id; })); if (state.user) friendIds.add(state.user.id); rows = rows.filter(function (r) { return friendIds.has(r.id); }); }
    if (!rows.length) { refs.rankings.appendChild(empty(connection.connected ? "لا توجد نتائج مصنفة بعد. ستظهر هنا نتائج المباريات المؤهلة بعد اكتمالها." : "لم تُحمّل النتائج بعد. اتصل لعرض التصنيف.")); return; }
    var podium = el("section", "ko-podium"); podium.setAttribute("aria-label", "متصدرو الترتيب");
    [1, 0, 2].forEach(function (index) {
      var player = rows[index]; if (!player) return; var medal = ["first", "second", "third"][index], item = el("article", "ko-podium-player ko-podium-" + medal);
      item.append(image("recovered/ui/medal-" + medal + ".webp", "ko-podium-medal"), image("avatar-default.png", "ko-podium-avatar"), el("strong", "", player.name), el("span", "", number(player.wins) + " انتصار")); podium.appendChild(item);
    }); refs.rankings.appendChild(podium);
    var table = el("table", "ko-ranking-table"), head = el("thead"), tr = el("tr");
    ["المركز", "اللاعب", "فوز", "خسارة", "مباريات"].forEach(function (label) { var th = el("th", "", label); th.scope = "col"; tr.appendChild(th); }); head.appendChild(tr);
    var body = el("tbody"); rows.forEach(function (player) {
      var row = el("tr", state.user && player.id === state.user.id ? "ko-you" : "");
      [number(player.rank), player.name, number(player.wins), number(player.losses), number(player.games)].forEach(function (value) { row.appendChild(el("td", "", value)); }); body.appendChild(row);
    }); table.append(head, body); refs.rankings.appendChild(table);
  }
  function renderChat() {
    if (refs.chatHidden) return;
    refs.chatTabs.querySelectorAll("[data-channel]").forEach(function (node) { node.disabled = node.dataset.channel === "room" && !state.room; });
    var valid = chatChannel !== "room" || !!state.room && refs.chatKey === chatKey("room");
    refs.send.disabled = !valid || !!pending["send:" + refs.chatKey];
    if (!valid) { tell("لم تعد في هذه الجلسة. يمكنك فتح الدردشة العامة.", true); return; }
    var messages = chatChannel === "room" ? list(state.room.chat) : list(state.globalChat), log = refs.messages;
    var nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 65, scrollTop = log.scrollTop;
    var existing = new Map(); Array.prototype.forEach.call(log.children, function (node) { if (node.dataset.key) existing.set(node.dataset.key, node); });
    var keep = new Set();
    if (!messages.length) { log.replaceChildren(empty(connection.connected ? "لا توجد رسائل بعد. ابدأ الحديث." : "لم تُحمّل الرسائل بعد.")); return; }
    var oldEmpty = log.querySelector(".ko-empty"); if (oldEmpty) oldEmpty.remove();
    messages.forEach(function (message) {
      var key = text(message.messageId || message.id + ":" + message.at + ":" + message.text); keep.add(key);
      var row = existing.get(key);
      if (!row) {
        row = el("article", "ko-message" + (state.user && message.id === state.user.id ? " ko-message-own" : "")); row.dataset.key = key;
        var meta = el("div", "ko-message-meta"), when = "";
        try { if (Number.isFinite(Number(message.at))) when = new Date(Number(message.at)).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" }); } catch (_) {}
        meta.append(el("strong", "", message.name), el("time", "", when));
        if (state.user && message.id !== state.user.id) meta.appendChild(blockButton({ id: message.id, name: message.name }));
        row.append(meta, el("p", "ko-message-text", message.text)); log.appendChild(row);
      }
    });
    Array.prototype.slice.call(log.children).forEach(function (node) { if (node.dataset.key && !keep.has(node.dataset.key)) node.remove(); });
    log.scrollTop = nearBottom ? log.scrollHeight : scrollTop;
  }
  function render(force) {
    if (!root) return;
    var connected = connection.status === "online", status = connected ? "متصل" : connection.status === "connecting" ? "جارٍ الاتصال…" : connection.status === "offline" ? "الاتصال متوقف · يمكنك إعادة المحاولة" : "اتصل عند فتح قسم من أقسام اللعب المتصل";
    connectionLabel.textContent = status; connectionLabel.classList.toggle("ko-online", connected);
    reconnectButton.hidden = connection.status !== "offline";
    if (root.hidden) return;
    var relevant = view === "rooms" ? [state.publicRooms, state.room && [state.room.code, state.room.name], state.invitations, connected] : view === "room" ? [state.room, state.user && state.user.id, supportsOnline(), pending.start] : view === "friends" ? [state.user && state.user.handle, state.friends, state.requests, state.sentRequests, state.blocked, roomOpen(), state.room && state.room.code] : view === "leaderboard" ? [state.leaderboard, connected] : view === "chat" ? [chatChannel, state.room && state.room.code, chatChannel === "room" && state.room ? state.room.chat : state.globalChat, pending["send:" + refs.chatKey], connected] : view === "mode" ? [state.room && [state.room.code, state.room.name], isReady()] : null;
    var key = JSON.stringify(relevant);
    if (!force && key === dataKey) return; dataKey = key;
    if (view === "rooms") renderRooms();
    else if (view === "room") renderRoom();
    else if (view === "friends") renderFriends();
    else if (view === "leaderboard") renderLeaderboard();
    else if (view === "chat") renderChat();
    else if (view === "mode") { refs.modeRoom.replaceChildren(); if (state.room) refs.modeRoom.appendChild(activeRoomCard(state.room)); }
  }
  function synchronizeProfile() {
    if (!lobby()) return;
    if (state.user) {
      var stats = state.user.stats || {};
      lobby().setProfile({ name: state.user.name, friendCode: state.user.handle, wins: number(stats.wins), games: number(stats.games), online: connection.connected });
      lobby().setConnectionStatus(connection.connected ? "متصل · اللعب المحلي والمتصل متاحان" : "الاتصال متوقف · اللعب المحلي متاح");
      if (state.user.wallpaper && state.user.wallpaper !== lastServerWallpaper) {
        lastServerWallpaper = state.user.wallpaper;
        lobby().setWallpaper(state.user.wallpaper, { notify: false }); desiredWallpaper = state.user.wallpaper; flushWallpaper();
      }
      if (window.KammelnaUseBrowserTable !== false && window.KammelnaInterface) window.KammelnaInterface.synchronize();
    } else lobby().setConnectionStatus(connection.status === "connecting" ? "جارٍ الاتصال…" : "لعب محلي");
  }
  async function flushWallpaper() {
    if (wallpaperWork) return wallpaperWork.catch(function () { return false; });
    if (!capabilities.wallpaper || !isReady() || !desiredWallpaper) return false;
    wallpaperWork = (async function () {
      var applied = false;
      while (desiredWallpaper && desiredWallpaper !== appliedWallpaper && capabilities.wallpaper && isReady()) {
        var id = desiredWallpaper, ok = await bridge.sendNative("SetWallpaper", id);
        if (ok === false) return false; appliedWallpaper = id; applied = true;
      }
      return applied || appliedWallpaper === desiredWallpaper;
    }());
    try { return await wallpaperWork; } catch (_) { return false; } finally { wallpaperWork = null; }
  }
  async function changeWallpaper(selection) {
    desiredWallpaper = selection.id;
    var applied = await flushWallpaper();
    if (state.user && connection.connected) {
      try { await service().request("/profile", { wallpaper: selection.id }); }
      catch (error) { tell("حُفظت الخلفية على جهازك، وتعذرت مزامنتها الآن.", true); }
    }
    return { applied: applied === true && appliedWallpaper === selection.id };
  }
  async function maybePresent(explicit) {
    var room = state.room;
    if (!room || !room.game || room.gameType !== "baloot" || !supportsOnline()) return false;
    if (!nativeMode && !(followRoom && view === "room" && root && !root.hidden) && !explicit) return false;
    presentationExplicit = presentationExplicit || explicit === true;
    if (presentation) return presentation.catch(function () { return false; });
    function signatureOf(value) { return JSON.stringify([value.code, value.matchId, value.game.version, value.turnDeadline, value.players]); }
    presentation = (async function () {
      // A poll or action response may arrive while Unity is applying its previous
      // view. Drain the latest snapshot before acknowledging completion instead
      // of waiting for another poll to repair a dropped update.
      for (;;) {
        room = state.room;
        var showTable = presentationExplicit; presentationExplicit = false;
        if (!room || !room.game || room.gameType !== "baloot" || !supportsOnline()) return false;
        if (!nativeMode && !(followRoom && view === "room" && root && !root.hidden) && !showTable) return false;
        var epoch = viewEpoch, entering = !nativeMode, signature = signatureOf(room);
        if (signature !== lastPresentation || entering || showTable) {
          var nativeRoom = Object.assign({}, room, { serverTime: serverNow() });
          var ok;
          if (browserTable()) {
            if (window.KammelnaInterface) window.KammelnaInterface.synchronize();
            var hiddenForSettings = window.KammelnaInterface && window.KammelnaInterface.isFromTable() && window.KammelnaInterface.isOpen();
            var keepHidden = hiddenForSettings || returnToTable && root && !root.hidden;
            ok = window.KammelnaTable.showOnline(nativeRoom, state.user && state.user.id, { show: !keepHidden });
            if (ok !== false && lobby()) lobby().hide();
          } else ok = await bridge.presentOnlineRoom(nativeRoom);
          if (ok === false) { if (entering || showTable) tell("تعذر فتح الطاولة الآن. حاول مجدداً.", true); return false; }
          if (epoch !== viewEpoch && (entering || !nativeMode)) { if (browserTable()) window.KammelnaTable.hide(); else await bridge.showOnlineHome(); return false; }
          nativeMode = true; lastPresentation = signature;
          if (entering || showTable) { hideOverlay(); returnToTable = false; }
        }
        if (!state.room || !state.room.game) return false;
        if (!presentationExplicit && signatureOf(state.room) === lastPresentation) return true;
      }
    }());
    try { return await presentation; }
    catch (error) { tell(safeError(error), true); return false; }
    finally { presentation = null; presentationExplicit = false; }
  }
  function onAction(actionId) {
    var room = state.room;
    if (!nativeMode || nativeActionPending || !supportsOnline() || !room || !room.game || !room.matchId || !list(room.game.actions).some(function (action) { return action.id === actionId; })) return false;
    nativeActionPending = true; var matchId = room.matchId;
    (async function () {
      var error = "";
      try { await service().request("/rooms/play", { actionId: actionId, matchId: matchId }); await maybePresent(); }
      catch (failure) { error = safeError(failure); }
      finally {
        nativeActionPending = false;
        try { if (browserTable()) window.KammelnaTable.actionFinished(error); else await bridge.sendNative("OnlineActionFinished", error); } catch (_) {}
      }
    }());
    return true;
  }
  function onHome() {
    if (browserTable()) window.KammelnaTable.hide();
    viewEpoch++; followRoom = false; nativeMode = false; returnToTable = false; hideOverlay();
    if (browserTable()) { if (lobby()) lobby().show(); }
    else Promise.resolve(bridge && bridge.showOnlineHome ? bridge.showOnlineHome() : null).catch(function () {}).finally(function () { if (lobby()) lobby().show(); });
    return true;
  }
  function onChat() { return open("chat", { channel: state.room ? "room" : "global" }, { fromTable: nativeMode }); }
  function onNativeReady(value) {
    value = value || {}; capabilities.online = value.online === true; capabilities.wallpaper = value.wallpaper === true; capabilities.stateAck = value.stateAck === true;
    if (!capabilities.online && !browserTable()) nativeMode = false;
    flushWallpaper(); render(true); maybePresent();
  }
  function onStateApplied(value) {
    if (bridge && typeof bridge.onStateApplied === "function") bridge.onStateApplied(value);
  }
  function onViewRejected(message) {
    if (bridge && typeof bridge.onViewRejected === "function") bridge.onViewRejected(message);
  }
  function connect(value) {
    if (value) bridge = value; createRoot();
    if (window.KammelnaNativeCapabilities) onNativeReady(window.KammelnaNativeCapabilities);
    if (!desiredWallpaper && lobby()) desiredWallpaper = lobby().getWallpaper().id;
    if (!unsubscribe) {
      try {
        services = service();
        unsubscribe = services.subscribe(function (snapshot, status) {
          var previousRoom = state.room; state = snapshot; connection = status;
          var sample = Number(snapshot.serverTime);
          if (Number.isFinite(sample) && sample > 0 && sample !== serverTimeSample) { serverTimeSample = sample; serverTimeObservedAt = monotonicNow(); }
          else if (!(Number.isFinite(sample) && sample > 0)) { serverTimeSample = 0; serverTimeObservedAt = 0; }
          synchronizeProfile(); render(false);
          if (nativeMode && previousRoom && (!state.room || previousRoom.code !== state.room.code)) onHome();
          else maybePresent();
        });
      } catch (error) { tell(safeError(error), true); }
    }
    if (!restoreStarted && services && services.hasSavedSession()) {
      restoreStarted = true; ensureSession().catch(function () { /* Connection status gives a retry path on deliberate interaction. */ });
    }
    flushWallpaper(); render(true); maybePresent(); return api;
  }
  function getLobbyCallbacks() {
    return {
      onPlay: function () { nativeMode = false; followRoom = false; return open("mode"); },
      onResume: async function () { if (!isReady()) return false; var ok = browserTable() && window.KammelnaInterface ? window.KammelnaInterface.startPractice(true) : await bridge.startOfflineGame(true); if (ok !== false) { nativeMode = false; followRoom = false; hideOverlay(); } return ok; },
      onLeaderboard: function () { return open("leaderboard"); },
      onFriends: function () { return open("friends"); },
      onChat: function () { return open("chat", { channel: "global" }); },
      onCreateRoom: function () { return open(state.room ? "room" : "create"); },
      onRooms: function () { return open("rooms"); },
      onProfileChange: async function (profile) {
        if (!state.user) return true;
        await service().request("/profile", { name: profile.name }); return true;
      },
      onWallpaperChange: changeWallpaper
    };
  }
  var api = { connect: connect, getLobbyCallbacks: getLobbyCallbacks, onNativeReady: onNativeReady, onStateApplied: onStateApplied, onViewRejected: onViewRejected, onAction: onAction, onHome: onHome, onChat: onChat, open: open,
    getState: function () { return JSON.parse(JSON.stringify(state)); },
    prepareLocal: function () { viewEpoch++; followRoom = false; nativeMode = false; returnToTable = false; hideOverlay(); },
    updateName: async function (name) { if (state.user) await service().request("/profile", { name: name }); return true; }
  };
  window.KammelnaOnline = api;
}());
