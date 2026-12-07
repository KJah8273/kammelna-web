(function () {
  "use strict";
  var root, body, title, footer, notice, screen = "", context = null, lastFocus = null, subscription = null;
  var base = "Menu/assets/", catalogTab = "wallpapers", profileTab = "bio", preview = null, previewFocus = null, previewOrientation = "portrait", voiceSample = null;
  var prefs = window.KammelnaPreferences;
  function catalog() { return window.KammelnaCatalog || { wallpapers: [], cardBacks: [], patterns: [], avatars: [], titles: [], ui: {} }; }
  function lobby() { return window.KammelnaLobby; }
  function table() { return window.KammelnaTable; }
  function online() { return window.KammelnaOnline; }
  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = String(text); return n; }
  function img(path, cls, label) { var n = node("img", cls); n.src = /^(data:|https?:)/.test(path || "") || String(path || "").indexOf(base) === 0 ? path : base + path; n.alt = label || ""; n.draggable = false; return n; }
  function art(key, fallback) { return catalog().ui[key] || fallback; }
  function button(label, action, cls, icon) { var n = node("button", "ki-button " + (cls || "")); n.type = "button"; if (icon) n.appendChild(img(icon, "ki-icon")); n.appendChild(node("span", "", label)); n.addEventListener("click", action); return n; }
  function section(label, extra) { var n = node("section", "ki-panel " + (extra || "")); if (label) n.appendChild(node("h3", "ki-section-title", label)); return n; }
  function note(text) { return node("p", "ki-note", text); }
  function say(text, error) { if (!notice) return; notice.textContent = text || ""; notice.hidden = !text; notice.classList.toggle("ki-error", !!error); }
  function clean(value, max) { return prefs.clean(value, max); }
  function getItem(list, id) { return (list || []).filter(function (item) { return item.id === id; })[0] || (list || [])[0]; }
  function selectedWallpaper() { return getItem(catalog().wallpapers, prefs.get().appearance.wallpaperId); }
  function appearance() {
    var p = prefs.get(), c = catalog(), wall = getItem(c.wallpapers, p.appearance.wallpaperId), back = getItem(c.cardBacks, p.appearance.cardBackId), avatar = getItem(c.avatars, p.appearance.avatarId);
    return { wallpaper: wall ? { id: wall.id, name: wall.name, portraitUrl: base + wall.portrait, landscapeUrl: base + (wall.landscape || wall.portrait) } : null,
      cardBackUrl: base + (back ? back.image : "card-back.png"), avatarUrl: p.appearance.avatarImage || base + (avatar ? avatar.image : "avatar-default.png"),
      playerName: lobby() ? lobby().getPlayerName() : "لاعب ضيف", sound: p.sound, play: p.play, title: p.appearance.title };
  }
  function synchronize() {
    var p = prefs.get(), a = appearance();
    if (voiceSample && (!p.sound.all || !p.sound.voices)) { voiceSample.pause(); voiceSample = null; }
    if (table()) table().setPreferences(a);
    var face = document.querySelector(".kl-avatar-face"); if (face) face.src = a.avatarUrl;
    document.querySelectorAll(".ki-avatar-option").forEach(function (choice) { choice.setAttribute("aria-pressed", String(!p.appearance.avatarImage && choice.dataset.avatarId === p.appearance.avatarId)); });
    document.querySelectorAll(".kl-avatar-cards img").forEach(function (image) { image.src = a.cardBackUrl; });
    var code = document.querySelector(".kl-friend-code"); if (code) { code.style.visibility = p.privacy.showFriendCode ? "" : "hidden"; }
    document.querySelectorAll(".ki-profile-code").forEach(function (n) { n.hidden = !p.privacy.showFriendCode; });
    var banner = document.querySelector(".kl-rank"), user = online() && online().getState ? online().getState().user : null;
    if (banner) banner.textContent = p.appearance.title || (user && user.stats && user.stats.games ? "لاعب" : "جديد");
    var profile = document.querySelector(".kl-profile"); var pattern = getItem(catalog().patterns, p.appearance.patternId);
    var patternUrl = pattern && pattern.image ? new URL(base + pattern.image, document.baseURI).href : "";
    document.querySelectorAll(".kl-profile,.ki-profile-hero").forEach(function (panel) { panel.style.setProperty("--ki-pattern", patternUrl ? 'url("' + patternUrl + '")' : "none"); panel.classList.toggle("ki-pattern-active", !!patternUrl); });
    var thumbnail = document.querySelector(".kl-wallpaper-thumbnail"), label = document.querySelector(".kl-wallpaper-current"), wall = selectedWallpaper();
    if (wall && thumbnail) { thumbnail.src = base + (wall.thumb || wall.portrait); thumbnail.alt = wall.name; if (label) label.textContent = wall.name; }
    if (lobby() && table()) lobby().setResumeAvailable(table().hasSave());
    document.documentElement.classList.toggle("kammelna-reduced-motion", p.play.reducedMotion);
  }
  function save(patch, message) { var result = prefs.update(patch); say(result.persisted ? message || "تم الحفظ." : "تم التطبيق لهذه الجلسة. مساحة الحفظ على الجهاز غير متاحة.", !result.persisted); return result; }
  function create() {
    if (root) return;
    root = node("section", "ki-root"); root.id = "kammelna-interface"; root.hidden = true; root.lang = "ar"; root.dir = "rtl";
    root.setAttribute("role", "dialog"); root.setAttribute("aria-modal", "true"); root.setAttribute("aria-labelledby", "ki-title");
    var shell = node("div", "ki-shell"), head = node("header", "ki-header"), back = button("عودة", close, "ki-back");
    title = node("h2", "ki-title"); title.id = "ki-title"; title.tabIndex = -1;
    var stamp = node("span", "ki-free-stamp", "مجاني دائماً"); head.append(back, title, stamp);
    notice = node("p", "ki-notice"); notice.hidden = true; notice.setAttribute("role", "status"); notice.setAttribute("aria-live", "polite");
    body = node("div", "ki-body"); footer = node("nav", "ki-footer"); footer.setAttribute("aria-label", "التنقل الرئيسي");
    [["store", "المتجر", "store.png"], ["leaderboard", "المتصدرون", "leaderboard.png"], ["home", "الرئيسية", "home.png"], ["friends", "الأصدقاء", "friends.png"], ["chat", "دردشة", "chat.png"]].forEach(function (entry) {
      var b = button(entry[1], function () { navigate(entry[0]); }, "ki-nav", entry[2]); b.dataset.page = entry[0]; footer.appendChild(b);
    });
    shell.append(head, notice, body, footer); root.appendChild(shell); document.body.appendChild(root);
    root.addEventListener("keydown", function (event) {
      if (event.key === "Escape") { event.preventDefault(); if (preview) closePreview(); else close(); return; }
      if (event.key !== "Tab") return;
      var area = preview || root, focusable = Array.from(area.querySelectorAll("button,input,select,textarea,a,[tabindex='0']")).filter(function (n) { return !n.disabled && n.getClientRects().length; });
      if (!focusable.length) return; var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !area.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !area.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
    });
  }
  function backgroundInert(active) {
    ["kammelna-lobby", "kammelna-online", "kammelna-table"].forEach(function (id) { var n = document.getElementById(id); if (n) { if (active) n.setAttribute("inert", ""); else n.removeAttribute("inert"); } });
  }
  function open(page, data) {
    create(); var opener = document.activeElement;
    if (opener && opener.closest && opener.closest("#ki-more-menu")) opener = document.querySelector("[data-action='more']");
    closeMore(); closePreview();
    if (root.hidden) {
      lastFocus = opener; context = data && data.fromTable ? "table" : null;
      if (context && table()) table().hide();
    }
    screen = page || "settings"; root.hidden = false; body.replaceChildren(); say(""); backgroundInert(true);
    root.dataset.page = screen;
    title.textContent = { settings: "الإعدادات", profile: "ملف اللاعب", edit: "تعديل الملف الشخصي", store: "متجر كملنا", help: "طريقة اللعب", archive: "أرشيف كملنا", account: "الحساب والبيانات" }[screen] || "كملنا";
    footer.hidden = !!context || screen === "settings" || screen === "help" || screen === "account";
    footer.querySelectorAll("[data-page]").forEach(function (b) { b.setAttribute("aria-current", b.dataset.page === screen ? "page" : "false"); });
    if (screen === "settings") renderSettings();
    else if (screen === "profile" || screen === "edit") renderProfile(screen === "edit");
    else if (screen === "store") { if (data && data.tab) catalogTab = data.tab; renderStore(); }
    else if (screen === "help") renderHelp();
    else if (screen === "archive") renderArchive();
    else if (screen === "account") renderAccount();
    synchronize(); body.scrollTop = 0; title.focus({ preventScroll: true }); return true;
  }
  function close() {
    if (!root || root.hidden) return;
    if (voiceSample) { voiceSample.pause(); voiceSample = null; }
    closePreview(); root.hidden = true; backgroundInert(false);
    if (context === "table" && table()) table().show();
    else if (lobby()) lobby().show();
    context = null;
    if (lastFocus && document.contains(lastFocus) && lastFocus.getClientRects().length) lastFocus.focus({ preventScroll: true });
    lastFocus = null; synchronize();
  }
  function navigate(page) {
    if (page === "store") return open("store");
    if (page === "home") return close();
    close(); if (online() && online().open) online().open(page);
  }
  function row(label, action, icon, extra) { var b = button(label, action, "ki-setting-row", icon); b.appendChild(node("span", "ki-chevron", "‹")); if (extra) b.appendChild(node("small", "", extra)); return b; }
  function toggle(label, category, key, hint) {
    var line = node("label", "ki-toggle-row"), copy = node("span", "ki-toggle-copy"), control = node("input", "ki-switch");
    control.type = "checkbox"; control.checked = prefs.get()[category][key]; control.setAttribute("aria-label", label);
    copy.appendChild(node("span", "", label)); if (hint) copy.appendChild(node("small", "", hint));
    control.addEventListener("change", function () { var patch = {}; patch[category] = {}; patch[category][key] = control.checked; save(patch); }); line.append(copy, control); return line;
  }
  function profileHero(editable) {
    var panel = section("", "ki-profile-hero"), a = appearance(), user = online() && online().getState ? online().getState().user : null;
    var avatar = button("", function () { open("edit"); }, "ki-profile-avatar"); avatar.setAttribute("aria-label", "تعديل صورة اللاعب"); avatar.appendChild(img(a.avatarUrl, "ki-avatar-face"));
    var status = node("span", "ki-avatar-online"); status.hidden = !(user && user.online); avatar.appendChild(status);
    var name = node("strong", "ki-profile-name", a.playerName), titleText = node("span", "ki-profile-title", a.title || "لاعب بلوت"), code = node("bdi", "ki-profile-code", user ? user.handle : "لاعب محلي");
    code.hidden = !prefs.get().privacy.showFriendCode;
    panel.append(avatar, name, titleText, code);
    var stats = node("div", "ki-profile-stats"), games = user && user.stats ? user.stats.games : 0, wins = user && user.stats ? user.stats.wins : 0;
    [["مباريات مصنفة", games, "card-back.png"], ["انتصارات", wins, "achievement.png"], ["التصاميم", "كلها مفتوحة", "store.png"]].forEach(function (value) {
      var stat = node("div"); stat.append(img(value[2]), node("b", "", value[1]), node("span", "", value[0])); stats.appendChild(stat);
    }); panel.appendChild(stats);
    if (editable) panel.appendChild(button("تعديل", function () { open("edit"); }, "ki-profile-edit"));
    return panel;
  }
  function renderSettings() {
    body.appendChild(profileHero(true));
    var unlocked = section("التصاميم والميزات", "ki-unlocked"); unlocked.append(img("store.png"), node("strong", "", "كل شيء مجاني ومفتوح"), note("الخلفيات، تصميم الورق، تخصيص الملف والجلسات الخاصة متاحة دائماً.")); body.appendChild(unlocked);
    var privacy = section("الخصوصية"); privacy.append(toggle("إظهار رمز الصداقة على شاشتك", "privacy", "showFriendCode"), toggle("إخفاء الدردشة العامة على هذا الجهاز", "privacy", "hideGlobalChat"), note("يمكنك إدارة الحظر وطلبات الصداقة من صفحة الأصدقاء.")); body.appendChild(privacy);
    body.append(row("أرشيف كملنا", function () { open("archive"); }, art("archive", "room-create.png")), row("طريقة اللعب", function () { open("help"); }, art("help", "cards-fan.png")));
    var design = section("تصميم الورق"), back = getItem(catalog().cardBacks, prefs.get().appearance.cardBackId);
    design.appendChild(button("تغيير", function () { open("store", { tab: "cardBacks" }); }, "ki-panel-change"));
    design.append(img(back ? back.image : "card-back.png", "ki-setting-card"), note(back ? back.name : "كملنا")); body.appendChild(design);
    var wallpaper = section("تصميم خلفية الجلسة"), wall = selectedWallpaper();
    wallpaper.appendChild(button("تغيير", function () { open("store", { tab: "wallpapers" }); }, "ki-panel-change"));
    if (wall) wallpaper.append(img(wall.thumb || wall.portrait, "ki-setting-wallpaper", wall.name), note(wall.name)); body.appendChild(wallpaper);
    var play = section("تحكم اللعب"); play.append(toggle("تظليل الأوراق", "play", "highlightLegal", "إضاءة الأوراق المسموحة في دورك."), toggle("تأكيد الورقة قبل لعبها", "play", "confirm", "اختر الورقة ثم اضغط تأكيد اللعب."), toggle("ترتيب الورق تلقائياً", "play", "sort"), toggle("تغيير ارتفاع الكروت", "play", "staggerSuits", "فصل ألوان الورق بدرجات ارتفاع بسيطة."), toggle("خاصية الاهتزاز", "play", "haptics", "تنبيه وصول دورك على الأجهزة الداعمة."), toggle("توضيح وصول دورك للعب", "play", "emphasizeTurn"), toggle("تقليل الحركة", "play", "reducedMotion"));
    var speed = node("select", "ki-input"); speed.setAttribute("aria-label", "سرعة التدريب المحلي"); [["slow", "هادئة"], ["normal", "عادية"], ["fast", "سريعة"]].forEach(function (pair) { var o = node("option", "", pair[1]); o.value = pair[0]; speed.appendChild(o); }); speed.value = prefs.get().play.speed;
    speed.addEventListener("change", function () { save({ play: { speed: speed.value } }); }); var speedLabel = node("label", "ki-toggle-row"); speedLabel.append(node("span", "", "سرعة التدريب المحلي"), speed); play.appendChild(speedLabel); body.appendChild(play);
    var sound = section("تحكم الصوت"); sound.append(toggle("كل الأصوات", "sound", "all"), toggle("أصوات اللعب", "sound", "voices"), toggle("المؤثرات الصوتية", "sound", "effects"), toggle("موسيقى اللعبة", "sound", "music"));
    var actors = catalog().voiceActors || [];
    if (actors.length) {
      sound.appendChild(node("h4", "ki-voice-title", "اختيار الصوت")); var voices = node("div", "ki-voice-grid");
      function updateVoiceSelection() { var selected = prefs.get().sound.voice, exists = actors.some(function (actor) { return actor.id === selected; }); if (!exists) selected = actors[0].id; voices.querySelectorAll("[data-voice]").forEach(function (choice) { choice.setAttribute("aria-pressed", String(choice.dataset.voice === selected)); }); }
      actors.forEach(function (actor) { var choice = button(actor.name, function () {
        save({ sound: { voice: actor.id } }, "تم اختيار صوت " + actor.name + "."); updateVoiceSelection();
        if (voiceSample) voiceSample.pause(); var soundSettings = prefs.get().sound, cue = actor.cues && (actor.cues.sun || actor.cues.hokm || actor.cues.hokom || actor.cues.pass);
        if (soundSettings.all && soundSettings.voices && typeof cue === "string") { voiceSample = new Audio(); var canOgg = typeof voiceSample.canPlayType === "function" && voiceSample.canPlayType('audio/ogg; codecs="vorbis"'); var compatible = !canOgg && catalog().audioFallbacks && catalog().audioFallbacks[cue]; voiceSample.src = base + (compatible || cue); voiceSample.volume = .75; Promise.resolve(voiceSample.play()).catch(function () {}); }
      }, "ki-voice-option", art("sound", "chat.png")); choice.dataset.voice = actor.id; voices.appendChild(choice); }); updateVoiceSelection(); sound.appendChild(voices);
    }
    body.appendChild(sound);
    var account = section("الحسابات"); account.append(row("اسم اللاعب والصورة والنبذة", function () { open("edit"); }, "avatar-default.png"), row("الحساب والبيانات", function () { open("account"); }, "friends.png"), row("مساعدة", function () { open("help"); }, art("help", "cards-fan.png"))); body.appendChild(account);
    var panels = Array.from(body.children), rightColumn = node("div", "ki-settings-column"), leftColumn = node("div", "ki-settings-column");
    panels.forEach(function (panel, index) { panel.style.order = String(index); });
    [0, 5, 7, 8].forEach(function (index) { rightColumn.appendChild(panels[index]); });
    [1, 2, 3, 4, 6, 9].forEach(function (index) { leftColumn.appendChild(panels[index]); }); body.append(rightColumn, leftColumn);
  }
  function tabBar(entries, current, choose) { var tabs = node("nav", "ki-tabs"); entries.forEach(function (entry) { var b = button(entry[1], function () { choose(entry[0]); }, "ki-tab", entry[2]); b.setAttribute("aria-pressed", String(entry[0] === current)); tabs.appendChild(b); }); return tabs; }
  function renderProfile(edit) {
    body.appendChild(profileHero(!edit));
    if (!edit) {
      body.appendChild(tabBar([["bio", "نبذة"], ["stats", "الإحصائيات"], ["design", "التصاميم"]], profileTab, function (tab) { profileTab = tab; open("profile"); }));
      var panel = section(profileTab === "bio" ? "نبذة" : profileTab === "stats" ? "نتائجك" : "تصاميمك");
      if (profileTab === "bio") { panel.append(node("p", "ki-bio", prefs.get().profile.bio || "أضف نبذة عنك ليظهر ملفك بطريقتك."), button("تعديل الملف", function () { open("edit"); })); }
      else if (profileTab === "stats") {
        var history = table() ? table().getArchive() : []; panel.append(note("نتائج التدريب محفوظة على هذا الجهاز. التصنيف العام يحتسب المباريات المتصلة المؤهلة."), button("عرض أرشيف اللعب", function () { open("archive"); }), button("المتصدرون", function () { navigate("leaderboard"); }));
        if (Array.isArray(history)) panel.appendChild(note("مباريات محلية مسجلة: " + history.length));
      } else panel.append(button("الخلفيات", function () { open("store", { tab: "wallpapers" }); }), button("تصميم الورق", function () { open("store", { tab: "cardBacks" }); }), button("الأنماط والألقاب", function () { open("edit"); }));
      body.appendChild(panel); return;
    }
    var form = node("form", "ki-panel ki-profile-form"), name = node("input", "ki-input"), bio = node("textarea", "ki-input");
    name.name = "playerName"; name.maxLength = 20; name.minLength = 2; name.required = true; name.autocomplete = "nickname"; name.value = appearance().playerName;
    bio.name = "bio"; bio.maxLength = 180; bio.rows = 3; bio.value = prefs.get().profile.bio;
    var nameLabel = node("label", "ki-field", "اسم اللاعب"), bioLabel = node("label", "ki-field", "نبذة عنك"); nameLabel.appendChild(name); bioLabel.appendChild(bio);
    var titleInput = node("input", "ki-input"); titleInput.name = "title"; titleInput.maxLength = 24; titleInput.value = prefs.get().appearance.title; titleInput.placeholder = "مثلاً: محب البلوت";
    var titleLabel = node("label", "ki-field", "اللقب"); titleLabel.appendChild(titleInput);
    var submit = button("حفظ", function () {}, "ki-primary"); submit.type = "submit";
    form.append(nameLabel, bioLabel, titleLabel, submit, note("الصورة والنبذة واللقب والتصاميم محفوظة على هذا الجهاز. يتزامن اسمك مع حساب اللعب المتصل."));
    form.addEventListener("submit", async function (event) {
      event.preventDefault(); if (!form.reportValidity() || submit.disabled) return;
      var newName = clean(name.value, 20); if (newName.length < 2) { say("اكتب اسماً من حرفين على الأقل.", true); name.focus(); return; }
      submit.disabled = true; say("جارٍ الحفظ…");
      try {
        if (online() && online().updateName) await online().updateName(newName);
        if (lobby()) lobby().setProfile({ name: newName });
        try { window.localStorage.setItem("kammelna.lobby.name.v1", newName); } catch (_) {}
        save({ profile: { bio: bio.value }, appearance: { title: titleInput.value } }, "تم حفظ ملفك.");
        if (form.isConnected) { var currentName = body.querySelector(".ki-profile-name"), currentTitle = body.querySelector(".ki-profile-title"); if (currentName) currentName.textContent = newName; if (currentTitle) currentTitle.textContent = clean(titleInput.value, 24) || "لاعب بلوت"; }
      } catch (error) { say(error && /[\u0600-\u06ff]/.test(error.message || "") ? error.message : "تعذرت مزامنة الاسم. حاول مجدداً.", true); }
      finally { submit.disabled = false; }
    }); body.appendChild(form);
    var avatar = section("الصورة الشخصية"), picker = node("input", "ki-file-input"); picker.type = "file"; picker.accept = "image/png,image/jpeg,image/webp"; picker.setAttribute("aria-label", "اختر صورة من جهازك");
    picker.addEventListener("change", async function () {
      var file = picker.files[0]; if (!file) return;
      if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024) { say("اختر صورة PNG أو JPG أو WebP بحجم أقل من ٥ ميجابايت.", true); picker.value = ""; return; }
      var url = null;
      try {
        url = URL.createObjectURL(file); var source = new Image(); source.src = url;
        await new Promise(function (resolve, reject) { source.onload = resolve; source.onerror = reject; });
        var canvas = document.createElement("canvas"); canvas.width = 256; canvas.height = 256; var ctx = canvas.getContext("2d"), size = Math.min(source.naturalWidth, source.naturalHeight);
        if (!ctx || !size) throw new Error("Invalid image");
        ctx.drawImage(source, (source.naturalWidth - size) / 2, (source.naturalHeight - size) / 2, size, size, 0, 0, 256, 256);
        save({ appearance: { avatarImage: canvas.toDataURL("image/webp", .88) } }, "تم تطبيق الصورة."); var currentAvatar = body.querySelector(".ki-profile-avatar img"); if (currentAvatar) currentAvatar.src = appearance().avatarUrl;
      } catch (_) { say("تعذرت قراءة الصورة. جرّب صورة أخرى.", true); }
      finally { if (url) URL.revokeObjectURL(url); }
    }); avatar.appendChild(picker);
    var avatarGrid = node("div", "ki-avatar-grid"); (catalog().avatars || []).forEach(function (item) { var choice = button(item.name, function () { save({ appearance: { avatarImage: "", avatarId: item.id } }); open("edit"); }, "ki-avatar-option"); choice.dataset.avatarId = item.id; choice.prepend(img(item.image)); choice.setAttribute("aria-pressed", String(!prefs.get().appearance.avatarImage && prefs.get().appearance.avatarId === item.id)); avatarGrid.appendChild(choice); }); avatar.appendChild(avatarGrid); body.appendChild(avatar);
    var titles = section("الألقاب"), titleGrid = node("div", "ki-title-grid"); (catalog().titles || []).forEach(function (item) { var value = item.id === "none" ? "" : item.name, choice = button(item.name || "بدون لقب", function () { titleInput.value = value; save({ appearance: { title: value } }); var current = body.querySelector(".ki-profile-title"); if (current) current.textContent = value || "لاعب بلوت"; }); titleGrid.appendChild(choice); }); titles.appendChild(titleGrid); body.appendChild(titles);
    var patterns = section("الأنماط"), grid = node("div", "ki-pattern-grid");
    (catalog().patterns || []).forEach(function (pattern) {
      var b = button(pattern.name, function () { save({ appearance: { patternId: pattern.id } }); renderPatternSelection(); }, "ki-pattern-option"); b.dataset.pattern = pattern.id;
      if (pattern.image) b.prepend(img(pattern.image)); else b.prepend(node("span", "ki-plain-swatch")); grid.appendChild(b);
    }); patterns.append(grid, note("كل الأنماط متاحة مجاناً.")); body.appendChild(patterns); renderPatternSelection();
    body.appendChild(button("تخصيص خلفية الجلسة والورق", function () { open("store"); }, "ki-wide"));
  }
  function renderPatternSelection() { body.querySelectorAll("[data-pattern]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.pattern === prefs.get().appearance.patternId)); }); }
  function renderStore() {
    var allowed = ["wallpapers", "cardBacks", "patterns"]; if (allowed.indexOf(catalogTab) === -1) catalogTab = "wallpapers";
    var tabs = tabBar([["wallpapers", "خلفيات الجلسة", "rug.png"], ["cardBacks", "تصاميم الورق", "card-back.png"], ["patterns", "الأنماط", "avatar-default.png"]], catalogTab, function (tab) { catalogTab = tab; open("store"); });
    body.append(tabs, node("p", "ki-catalog-free", "كل التصاميم مجانية · استخدام دائم"));
    var grid = node("div", "ki-catalog-grid ki-catalog-" + catalogTab), items = catalog()[catalogTab] || [];
    var key = catalogTab === "wallpapers" ? "wallpaperId" : catalogTab === "cardBacks" ? "cardBackId" : "patternId";
    items.forEach(function (item) {
      var active = prefs.get().appearance[key] === item.id, card = node("article", "ki-catalog-item"), previewButton = button("", function () { openPreview(item, catalogTab); }, "ki-catalog-preview");
      previewButton.setAttribute("aria-label", "معاينة " + item.name); previewButton.dataset.item = item.id;
      var source = item.thumb || item.image || item.portrait; if (source) previewButton.appendChild(img(source, "", item.name)); else previewButton.appendChild(node("span", "ki-plain-swatch"));
      if (active) previewButton.appendChild(node("span", "ki-selected-check", "✓"));
      var use = button(active ? "مستخدم حالياً" : "استخدام", function () { applyItem(item, catalogTab); }, active ? "ki-equipped" : "ki-primary"); use.dataset.use = item.id; use.disabled = active;
      card.append(node("h3", "ki-item-name", item.name), previewButton, use); grid.appendChild(card);
    }); body.appendChild(grid);
    if (!items.length) body.appendChild(note("جارٍ تجهيز التصاميم."));
    body.appendChild(note("اختر «استخدام» لتطبيق التصميم على طاولتك والورق."));
  }
  function applyItem(item, category) {
    var key = category === "wallpapers" ? "wallpaperId" : category === "cardBacks" ? "cardBackId" : "patternId", value = {}; value[key] = item.id;
    save({ appearance: value }, "تم استخدام «" + item.name + "».");
    if (category === "wallpapers") {
      try { window.localStorage.setItem("kammelna.wallpaper.v1", item.id); } catch (_) {}
      if (lobby() && ["classic", "majlis", "bait-shaar", "garden", "abha"].indexOf(item.id) !== -1) lobby().setWallpaper(item.id, { notify: false });
    }
    closePreview(); body.replaceChildren(); renderStore(); synchronize();
  }
  function closePreview() { if (preview) { preview.remove(); preview = null; if (body) body.removeAttribute("inert"); if (previewFocus && document.contains(previewFocus)) previewFocus.focus({ preventScroll: true }); previewFocus = null; } }
  function openPreview(item, category) {
    closePreview(); previewFocus = document.activeElement; preview = node("div", "ki-preview-layer"); var panel = section(item.name, "ki-preview-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-label", "معاينة " + item.name); body.setAttribute("inert", "");
    var source = item.portrait || item.image || item.thumb, picture = source ? img(source, "ki-preview-image", item.name) : node("span", "ki-preview-image ki-plain-swatch"); picture.dataset.orientation = previewOrientation;
    if (category === "wallpapers") {
      var orientations = tabBar([["portrait", "عمودي"], ["landscape", "أفقي"]], previewOrientation, function (value) { previewOrientation = value; picture.src = base + (value === "landscape" ? item.landscape || item.portrait : item.portrait); picture.dataset.orientation = value; orientations.querySelectorAll("button").forEach(function (b, i) { b.setAttribute("aria-pressed", String((i === 0 ? "portrait" : "landscape") === value)); }); });
      picture.src = base + (previewOrientation === "landscape" ? item.landscape || item.portrait : item.portrait); panel.appendChild(orientations);
    }
    var actions = node("div", "ki-actions"), cancel = button("عودة", closePreview); actions.append(button("استخدام", function () { applyItem(item, category); }, "ki-primary"), cancel);
    panel.append(picture, actions); preview.appendChild(panel); root.appendChild(preview); cancel.focus(); preview.addEventListener("click", function (e) { if (e.target === preview) closePreview(); });
  }
  function renderArchive() {
    body.appendChild(note("سجل مباريات التدريب على هذا الجهاز. نتائج اللعب المتصل تظهر في ملفك والمتصدرين."));
    var archive = table() ? table().getArchive() : [];
    if (!Array.isArray(archive)) archive = archive.matches || archive.history || [];
    if (!archive.length) { var empty = section("أرشيفك جاهز"); empty.append(img(art("archive", "room-create.png"), "ki-empty-art"), note("أكمل مباراة تدريب وستجد نتيجتها وتفاصيلها هنا."), button("ابدأ التدريب", function () { close(); startPractice(false); }, "ki-primary")); body.appendChild(empty); return; }
    archive.slice().forEach(function (match, index) {
      var panel = section("مباراة " + (archive.length - index)), score = match.score || match.finalScore || [0, 0];
      var ourTeam = match.ownTeam === 1 ? 1 : 0;
      panel.append(node("strong", "ki-archive-score", String(score[ourTeam]) + " : " + String(score[1 - ourTeam])), note("لنا : لهم"), note(match.won === true ? "فاز فريقك" : match.won === false ? "فاز الفريق الآخر" : "نتيجة المباراة"));
      var at = match.completedAt || match.at || match.finishedAt || match.date; if (at) { var date = new Date(at); if (Number.isFinite(date.getTime())) panel.appendChild(note(date.toLocaleString("ar-AE", { timeZone: "Asia/Dubai", dateStyle: "medium", timeStyle: "short" }))); }
      var rounds = match.rounds || match.history;
      if (Array.isArray(rounds)) { var details = node("details"), summary = node("summary", "", "تفاصيل التوزيعات · " + rounds.length); details.appendChild(summary); rounds.forEach(function (hand, n) { var points = hand.points || [0, 0]; details.appendChild(note("التوزيعة " + (n + 1) + " · " + (hand.reason || "") + " · " + points[ourTeam] + " : " + points[1 - ourTeam])); }); panel.appendChild(details); }
      body.appendChild(panel);
    });
  }
  function renderAccount() {
    var account = section("حساب اللعب"), state = online() && online().getState ? online().getState() : {}, user = state.user;
    account.append(note(user ? "اسمك: " + user.name : "أنت تلعب محلياً. أنشئ جلسة أو افتح الأصدقاء للحصول على رمز صداقة."));
    if (user) { var code = node("bdi", "ki-account-code", user.handle); account.append(code, button("نسخ رمز الصداقة", async function () { try { await navigator.clipboard.writeText(user.handle); say("تم نسخ الرمز."); } catch (_) { say("حدد الرمز المعروض لنسخه."); } })); }
    account.append(note("هذا حساب خاص بهذه النسخة. بيانات الدخول محفوظة في هذا المتصفح؛ لا تمسح بيانات الموقع إذا أردت الاحتفاظ بحسابك.")); body.appendChild(account);
    var data = section("بياناتك"); data.append(note("يمكنك تنزيل إعداداتك وتصاميمك وسجل التدريب كملف. لا يتضمن الملف مفاتيح الدخول."), button("تنزيل بياناتي", function () {
      var payload = { version: 1, exportedAt: new Date().toISOString(), name: appearance().playerName, preferences: prefs.get(), practice: table() ? table().getArchive() : [] };
      var url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" })), a = node("a"); a.href = url; a.download = "kammelna-my-data.json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); say("تم تجهيز ملف بياناتك.");
    })); body.appendChild(data);
    var nativePanel = section("الطاولة الكلاسيكية"); nativePanel.append(note("يمكنك أيضاً فتح إصدار Unity المحفوظ. التصاميم الإضافية وتحكم اللعب متاحان في الطاولة المطورة."), button("فتح الطاولة الكلاسيكية", function () {
      var url = new URL(window.location.href); url.searchParams.set("table", "native"); window.location.assign(url.href);
    })); body.appendChild(nativePanel);
  }
  function renderHelp() {
    var welcome = section("بلوت · أربعة لاعبين وفريقان"); welcome.append(img("cards-fan.png", "ki-empty-art"), note("أنت وشريكك المقابل فريق واحد. الهدف الوصول إلى ١٥٢ نقطة قبل الفريق الآخر."), button("تدريب مع لاعبين آليين", function () { close(); startPractice(false); }, "ki-primary")); body.appendChild(welcome);
    [
      ["١ · الشراء", "تبدأ بخمس أوراق وورقة مكشوفة. اختر صن أو حكم عند ظهور دورك، أو مرّر بـ«بس». في الدورة الثانية تتغير خيارات الحكم. يظهر خيار أشكل في مواضعه المسموحة."],
      ["٢ · إكمال الورق", "بعد الشراء يكتمل الورق إلى ثماني أوراق لكل لاعب. عند الحكم تتاح المضاعفة والقبول حسب مرحلة اللعب. كل زر يعرض حركة مسموحة في دورك فقط."],
      ["٣ · لعب الورق", "اتبع لون الورقة الأولى متى استطعت. يحدد نوع الشراء وقواعد القطع الورق المسموح. الأوراق المضيئة قابلة للعب، والأوراق المعتمة غير مسموحة الآن."],
      ["٤ · المشاريع", "إذا كان لديك مشروع، يظهر زر الإعلان في أول لفة. قد يظهر خيار إيكة للورقة المؤهلة. يحتسب البلوت عند استيفاء شرطه في الحكم."],
      ["٥ · النتيجة", "بعد ثماني لفات تظهر نقاط التوزيعة وسبب النتيجة. تابع إلى التوزيعة التالية حتى تنتهي المباراة. يمكنك فتح ورقة التسجيل لمراجعة النتائج."],
      ["اللعب مع الأصدقاء", "أنشئ جلسة عامة أو خاصة، وشارك الرمز. الجلسة المقفلة تحتاج كلمة المرور أيضاً. انتظر أربعة لاعبين، أو أكمل المقاعد بلاعبين آليين. التدريب والمباريات بالآليين لا يدخلان التصنيف."],
      ["الحفظ والتحكم", "يُحفظ التدريب بعد كل حركة. ارجع إلى الرئيسية ثم اضغط «متابعة اللعب» للاستكمال. يمكنك تشغيل تأكيد الورقة أو تغيير سرعة الآليين من الإعدادات. لوحة المفاتيح: Tab للتنقل وEnter للتأكيد."]
    ].forEach(function (entry) { var panel = section(entry[0]); panel.appendChild(node("p", "ki-help-text", entry[1])); body.appendChild(panel); });
  }
  function closeMore() { var menu = document.getElementById("ki-more-menu"); if (menu) menu.remove(); var overlay = document.getElementById("ki-more-backdrop"); if (overlay) overlay.remove(); var b = document.querySelector("[data-action='more']"); if (b) b.setAttribute("aria-expanded", "false"); }
  function more() {
    if (document.getElementById("ki-more-menu")) { closeMore(); return true; }
    var anchor = document.querySelector("[data-action='more']"), bounds = anchor && anchor.getBoundingClientRect(), backdrop = node("div", "ki-more-backdrop"), menu = node("nav", "ki-more-menu");
    backdrop.id = "ki-more-backdrop"; backdrop.addEventListener("click", closeMore); menu.id = "ki-more-menu"; menu.lang = "ar"; menu.dir = "rtl"; menu.setAttribute("aria-label", "المزيد");
    [["help", "مساعدة", art("help", "cards-fan.png")], ["settings", "الإعدادات", art("settings", "room-create.png")], ["archive", "أرشيف اللعب", art("archive", "room-create.png")]].forEach(function (entry) { menu.appendChild(button(entry[1], function () { open(entry[0]); }, "", entry[2])); });
    if (bounds) { menu.style.left = Math.max(8, Math.min(innerWidth - 88, bounds.left + (bounds.width - 76) / 2)) + "px"; menu.style.top = Math.max(8, Math.min(innerHeight - 255, bounds.bottom + 5)) + "px"; }
    document.body.append(backdrop, menu); if (anchor) anchor.setAttribute("aria-expanded", "true"); menu.querySelector("button").focus();
    menu.addEventListener("keydown", function (event) { if (event.key === "Escape") { closeMore(); if (anchor) anchor.focus(); } }); return true;
  }
  function startPractice(resume) {
    if (!table()) return false; if (online() && online().prepareLocal) online().prepareLocal(); synchronize();
    var ok = table().startPractice({ resume: !!resume, playerName: appearance().playerName });
    if (ok !== false) { if (lobby()) { lobby().hide(); lobby().setResumeAvailable(true); } return true; } return false;
  }
  function mount() {
    if (subscription) return api;
    if (table()) table().mount({ assetsBase: base, onHome: function () { table().hide(); if (online() && online().onHome) online().onHome(); if (lobby()) { lobby().show(); lobby().setResumeAvailable(table().hasSave()); } },
      onSettings: function () { open("settings", { fromTable: true }); }, onChat: function () { if (online() && table().getMode() === "online") online().onChat(); else open("help", { fromTable: true }); },
      onOnlineAction: function (id) { return online() ? online().onAction(id) : false; },
      onPreferencesChange: function (value) { prefs.update({ sound: value.sound, play: value.play }); },
      onSave: function () { if (lobby()) lobby().setResumeAvailable(table().hasSave()); },
      onComplete: function () { if (lobby()) lobby().setResumeAvailable(table().hasSave()); } });
    subscription = prefs.subscribe(synchronize); synchronize();
    if (lobby() && table()) lobby().setReady(true);
    window.addEventListener("storage", function (event) { if (event.key === "kammelna.lobby.name.v1" && lobby()) lobby().setProfile({ name: event.newValue || "لاعب ضيف" }); });
    return api;
  }
  var api = { mount: mount, open: open, close: close, more: more, startPractice: startPractice, getAppearance: appearance, synchronize: synchronize, isOpen: function () { return !!root && !root.hidden; }, isFromTable: function () { return context === "table"; } };
  window.KammelnaInterface = api;
}());
