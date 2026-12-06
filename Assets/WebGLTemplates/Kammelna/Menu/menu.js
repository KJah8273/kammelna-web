(function () {
  "use strict";

  // The lobby owns presentation and local preferences. Unity integration stays
  // in the hosting shell and is supplied through callbacks when mounted.
  var root = null;
  var stage = null;
  var options = {};
  var ready = false;
  var unavailableReason = "";
  var starting = false;
  var started = false;
  var resumeAvailable = false;
  var muted = null;
  var lastFocus = null;
  var statusTimer = null;
  var resizeObserver = null;
  var PROFILE_KEY = "kammelna.lobby.name.v1";
  var MUTE_KEY = "kammelna.lobby.muted.v1";

  function readPreference(key, fallback) {
    try { return window.localStorage.getItem(key) || fallback; } catch (_) { return fallback; }
  }

  function savePreference(key, value) {
    try { window.localStorage.setItem(key, value); return true; } catch (_) { return false; }
  }

  function cleanName(value) {
    return String(value || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/g, "").trim().slice(0, 20);
  }

  function asset(name, className, alt) {
    return '<img data-asset="' + name + '" class="' + (className || "") + '" alt="' + (alt || "") + '" draggable="false">';
  }

  function resize() {
    if (!root || root.hidden) return;
    var viewport = root.querySelector(".kl-viewport");
    var bounds = viewport.getBoundingClientRect();
    var scale = Math.min(bounds.width / 709, bounds.height / 1536);
    stage.style.setProperty("--kl-scale", String(Math.max(.1, scale)));
  }

  function setStatus(message, temporary) {
    if (!root) return;
    clearTimeout(statusTimer);
    var status = root.querySelector(".kl-play-status");
    status.textContent = unavailableReason || message || "";
    root.querySelector(".kl-resume").hidden = !resumeAvailable || !!status.textContent;
    if (temporary && !unavailableReason) statusTimer = setTimeout(function () { setStatus(ready ? "" : "جارٍ تجهيز اللعبة…"); }, 3500);
  }

  function setReady(value) {
    ready = !!value;
    if (ready) unavailableReason = "";
    if (!root) return;
    var play = root.querySelector(".kl-play");
    play.setAttribute("aria-disabled", String(!ready));
    play.setAttribute("aria-busy", String((!ready && !unavailableReason) || starting));
    setStatus(ready ? "" : "جارٍ تجهيز اللعبة…");
  }

  function setUnavailable(message) {
    unavailableReason = String(message || "تعذر تشغيل اللعبة في هذا المتصفح. حاول مجدداً أو استخدم متصفحاً يدعم WebGL 2.");
    starting = false;
    setReady(false);
  }

  function setResumeAvailable(value) {
    resumeAvailable = !!value;
    if (root) root.querySelector(".kl-resume").hidden = !resumeAvailable || !!root.querySelector(".kl-play-status").textContent;
  }

  function closeDialog() {
    if (!root) return;
    var layer = root.querySelector(".kl-dialog-layer");
    if (layer.hidden) return;
    layer.hidden = true;
    root.querySelector(".kl-viewport").removeAttribute("inert");
    if (lastFocus && document.contains(lastFocus) && !root.hidden) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  }

  function dialog(title, content, actions) {
    var layer = root.querySelector(".kl-dialog-layer");
    if (layer.hidden) lastFocus = document.activeElement;
    root.querySelector(".kl-viewport").setAttribute("inert", "");
    root.querySelector(".kl-dialog-title").textContent = title;
    root.querySelector(".kl-dialog-body").innerHTML = content;
    var actionRow = root.querySelector(".kl-dialog-actions");
    actionRow.textContent = "";
    (actions || [{ label: "حسناً", action: closeDialog, primary: true }]).forEach(function (item) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "kl-dialog-action" + (item.primary ? " kl-dialog-action-primary" : "");
      button.textContent = item.label;
      button.addEventListener("click", item.action);
      actionRow.appendChild(button);
    });
    layer.hidden = false;
    var focusTarget = layer.querySelector("input") || layer.querySelector(".kl-dialog-close");
    focusTarget.focus({ preventScroll: true });
  }

  function unavailable(title) {
    dialog(title, '<p>غير متاح في النسخة الحالية</p><p class="kl-small-note">يمكنك الآن لعب بلوت محلياً مع اللاعبين الآليين من زر «العب بلوت».</p>');
  }

  function runtimeUnavailable() {
    dialog("تعذر تشغيل اللعبة", '<p class="kl-runtime-unavailable"></p>', [
      { label: "إعادة المحاولة", primary: true, action: function () { window.location.reload(); } },
      { label: "إغلاق", action: closeDialog }
    ]);
    root.querySelector(".kl-runtime-unavailable").textContent = unavailableReason;
  }

  function profile() {
    dialog("اسم اللاعب", '<label class="kl-profile-label" for="kl-player-input">كيف تحب أن يظهر اسمك؟</label><input id="kl-player-input" class="kl-profile-input" maxlength="20" autocomplete="nickname" enterkeyhint="done"><p class="kl-profile-error" role="status"></p><p class="kl-small-note">اسم محلي لواجهة البداية على هذا الجهاز. لا يرتبط بحساب كملنا.</p>', [
      { label: "حفظ", primary: true, action: function () {
        var name = cleanName(root.querySelector(".kl-profile-input").value);
        if (!name) { root.querySelector(".kl-profile-error").textContent = "اكتب اسماً أولاً."; return; }
        root.querySelector(".kl-player-name").textContent = name;
        var persisted = savePreference(PROFILE_KEY, name);
        closeDialog();
        if (!persisted) setStatus("تم تغيير الاسم لهذه الجلسة.", true);
      }},
      { label: "إلغاء", action: closeDialog }
    ]);
    root.querySelector(".kl-profile-input").value = root.querySelector(".kl-player-name").textContent;
    root.querySelector(".kl-profile-input").addEventListener("keydown", function (event) {
      if (event.key === "Enter") root.querySelector(".kl-dialog-action-primary").click();
    });
  }

  function rules() {
    dialog("قواعد اللعب", '<ul class="kl-rules"><li>أربعة لاعبين في فريقين، باستخدام ٣٢ ورقة.</li><li>اختر الصن أو الحكم في المزاد، أو مرّر الدور.</li><li>اتبع لون الورقة الأولى عندما يتوفر لديك.</li><li>تتكون الجولة من ثماني أكلات.</li><li>يفوز بالمباراة أول فريق يصل إلى ١٥٢ نقطة.</li></ul><p class="kl-small-note">اللاعبون الآخرون في هذه النسخة خصوم آليون محليون.</p>');
  }

  function about() {
    dialog("عن هذه النسخة", '<p>بلوت في متصفحك، باستخدام رسوم وأصوات مستعادة من ملفات اللعبة.</p><p>اللعب الحالي محلي ضد اللاعبين الآليين. الحسابات والجلسات الجماعية والمشتريات غير متاحة.</p>');
  }

  function more() {
    var soundLabel = muted === null ? "تبديل الصوت" : (muted ? "تشغيل الصوت" : "كتم الصوت");
    var savedGame = typeof options.onNativeMenu === "function" ? '<button type="button" data-action="native-menu">استئناف حفظ سابق</button>' : "";
    dialog("المزيد", '<div class="kl-dialog-list"><button type="button" data-action="profile">تغيير اسم اللاعب</button><button type="button" data-action="mute">' + soundLabel + '</button>' + savedGame + '<button type="button" data-action="rules">قواعد اللعب</button><button type="button" data-action="about">عن هذه النسخة</button></div>', [{ label: "عودة", action: closeDialog }]);
  }

  function toggleMute() {
    if (unavailableReason) { runtimeUnavailable(); return; }
    if (typeof options.onMute !== "function") { setStatus("الصوت غير جاهز بعد.", true); closeDialog(); return; }
    var next = muted === null ? null : !muted;
    Promise.resolve().then(function () { return options.onMute(next); }).then(function (result) {
      if (result === false) { setStatus("الصوت غير جاهز بعد.", true); closeDialog(); return; }
      muted = result === null ? null : next;
      if (muted !== null) savePreference(MUTE_KEY, String(muted));
      more();
    }).catch(function () { closeDialog(); setStatus("تعذر تغيير الصوت. حاول مجدداً.", true); });
  }

  function nativeMenu() {
    if (unavailableReason) { runtimeUnavailable(); return; }
    if (!ready) { closeDialog(); setStatus("جارٍ تجهيز اللعبة…"); return; }
    if (starting || typeof options.onNativeMenu !== "function") return;
    starting = true;
    Promise.resolve().then(function () { return options.onNativeMenu(); }).then(function (result) {
      starting = false;
      if (result !== false) hide();
    }).catch(function (error) {
      starting = false;
      closeDialog();
      setStatus("تعذر فتح الحفظ السابق. حاول مجدداً.", true);
      if (typeof options.onError === "function") options.onError(error);
    });
  }

  function play(resume) {
    if (unavailableReason) { runtimeUnavailable(); return; }
    if (!ready) { setStatus("جارٍ تجهيز اللعبة…", false); return; }
    if (starting) return;
    var callback = resume ? options.onResume : options.onPlay;
    if (typeof callback !== "function") { setStatus("تعذر فتح الطاولة. حاول مجدداً.", true); return; }
    starting = true;
    root.querySelector(".kl-play").setAttribute("aria-busy", "true");
    setStatus("جارٍ فتح الطاولة…");
    Promise.resolve().then(function () { return callback(); }).then(function (result) {
      starting = false;
      root.querySelector(".kl-play").setAttribute("aria-busy", "false");
      if (result !== false) { setStatus(""); started = true; hide(); }
      else if (root.querySelector(".kl-play-status").textContent === "جارٍ فتح الطاولة…") setStatus("تعذر فتح الطاولة. حاول مجدداً.", true);
    }).catch(function (error) {
      starting = false;
      root.querySelector(".kl-play").setAttribute("aria-busy", "false");
      setStatus("تعذر فتح الطاولة. حاول مجدداً.", true);
      if (typeof options.onError === "function") options.onError(error);
    });
  }

  function show() {
    if (!root) return;
    root.hidden = false;
    resize();
  }

  function hide() {
    if (!root) return;
    closeDialog();
    root.hidden = true;
  }

  function dispatch(action, button) {
    var titles = {
      leaderboard: "المتصدرون", friends: "الأصدقاء", notifications: "الإشعارات",
      subscribe: "الاشتراك", reward: "المكافآت", gold: "البطاقات الذهبية",
      voice: "جلسة صوتية", create: "إنشاء جلسة", friendly: "لعبة ودية", rooms: "قائمة الجلسات",
      store: "المتجر", clubs: "الديوانيات", leagues: "الدوريات", chat: "دردشة", tournament: "بطولات كملنا"
    };
    if (action === "play") play(false);
    else if (action === "resume") play(true);
    else if (action === "profile") profile();
    else if (action === "more") more();
    else if (action === "rules") rules();
    else if (action === "about") about();
    else if (action === "mute") toggleMute();
    else if (action === "native-menu") nativeMenu();
    else if (action === "home") { closeDialog(); if (typeof options.onHome === "function") options.onHome(); }
    else if (action === "games") dialog("الألعاب", '<p>بلوت</p><p class="kl-small-note">اللعبة المتاحة حالياً في هذه النسخة.</p>', [{ label: "العب بلوت", primary: true, action: function () { closeDialog(); play(false); } }, { label: "عودة", action: closeDialog }]);
    else if (action === "tournament-tab") {
      root.querySelectorAll(".kl-tournament-tab").forEach(function (tab) { tab.setAttribute("aria-selected", String(tab === button)); });
      root.querySelector(".kl-tournament").setAttribute("aria-label", button.textContent.trim() + " — غير متاح في النسخة الحالية");
    }
    else if (titles[action]) unavailable(titles[action]);
  }

  function mount(configuration) {
    options = configuration || {};
    if (root) { setReady(options.ready === true); show(); return api; }
    ready = options.ready === true;
    muted = typeof options.muted === "boolean" ? options.muted : null;
    var html = '<div class="kl-viewport"><div class="kl-stage">' +
      '<header class="kl-header" aria-label="القائمة العلوية">' +
      '<button type="button" class="kl-header-button" data-action="more">' + asset("more.png") + '<span>المزيد</span></button>' +
      '<button type="button" class="kl-header-button" data-action="leaderboard">' + asset("leaderboard.png") + '<span>المتصدرون</span></button>' +
      asset("logo.png", "kl-logo", "كملنا") +
      '<button type="button" class="kl-header-button" data-action="friends">' + asset("friends.png") + '<span>الأصدقاء</span></button>' +
      '<button type="button" class="kl-header-button" data-action="notifications">' + asset("notifications.png") + '<span>الإشعارات</span></button></header>' +
      '<button type="button" class="kl-game-selector" data-action="games">الألعاب - بلوت' + asset("arrow-down.png") + '</button>' +
      '<div class="kl-profile-shadow" aria-hidden="true"></div>' + asset("cards-fan.png", "kl-cards-decoration") + asset("rug.png", "kl-rug-decoration") +
      '<section class="kl-profile" aria-label="الملف المحلي للاعب">' +
      '<button type="button" class="kl-player-name" data-action="profile" title="تغيير اسم اللاعب"></button>' +
      '<button type="button" class="kl-avatar" data-action="profile" aria-label="تعديل اسم اللاعب">' + asset("avatar-default.png", "kl-avatar-face") + '</button>' +
      '<div class="kl-avatar-cards" aria-hidden="true">' + asset("card-back.png") + asset("card-back.png") + '</div><div class="kl-rank">جديد</div>' +
      '<button type="button" class="kl-subscribe" data-action="subscribe">اشترك الآن!</button>' +
      '<button type="button" class="kl-subscribe-status" data-action="subscribe">' + asset("subscribe-crown.png") + 'غير مشترك</button>' +
      '<button type="button" class="kl-reward" data-action="reward">اربح' + asset("chest.png") + '</button>' +
      '<div class="kl-stat kl-stat-heart" aria-label="الإعجابات: صفر">' + asset("heart.png") + '<b>0</b></div>' +
      '<div class="kl-stat kl-stat-achievement" aria-label="الإنجازات: صفر">' + asset("achievement.png") + '<b>0</b></div>' +
      '<div class="kl-stat kl-stat-gold" aria-label="البطاقات الذهبية: صفر">' + asset("gold-cards.png") + '<b>0</b></div>' +
      '<button type="button" class="kl-add-gold" data-action="gold" aria-label="البطاقات الذهبية">' + asset("plus.png") + '</button>' +
      '<div class="kl-stat kl-stat-points" aria-label="النقاط: صفر">' + asset("points.png") + '<b>0</b></div>' +
      '<div class="kl-stat kl-stat-rank" aria-label="نقاط التصنيف: صفر">' + asset("rank-points.png") + '<b>0</b></div></section>' +
      '<div class="kl-controls-background" aria-hidden="true"></div>' + asset("play-recess.png", "kl-play-recess") +
      '<button type="button" class="kl-play" data-action="play"><span>العب بلوت</span></button>' +
      '<button type="button" class="kl-side-button kl-voice" data-action="voice">' + asset("voice-room.png") + '<span>جلسة صوتية</span></button>' +
      '<button type="button" class="kl-side-button kl-create-room" data-action="create"><span>إنشاء<br>جلسة</span></button>' +
      '<button type="button" class="kl-side-button kl-friendly" data-action="friendly"><span>لعبة<br>ودية</span></button>' +
      '<button type="button" class="kl-side-button kl-rooms" data-action="rooms"><span>قائمة<br>الجلسات</span></button>' +
      '<p class="kl-play-status" role="status" aria-live="polite"></p><button type="button" class="kl-resume" data-action="resume" hidden>متابعة اللعب</button>' +
      '<div class="kl-tournament-tabs" role="tablist" aria-label="البطولات"><button type="button" class="kl-tournament-tab" data-action="tournament-tab" role="tab" aria-selected="true">بطولة كملنا</button><button type="button" class="kl-tournament-tab" data-action="tournament-tab" role="tab" aria-selected="false">كأس كملنا</button></div>' +
      '<button type="button" class="kl-tournament" data-action="tournament" aria-label="بطولة كملنا — غير متاح في النسخة الحالية"><span class="kl-tournament-title-fallback">بطولات كملنا</span><span class="kl-tournament-note">غير متاح في النسخة الحالية</span></button>' +
      '<div class="kl-nav-background" aria-hidden="true"></div><nav class="kl-bottom-nav" aria-label="التنقل الرئيسي">' +
      '<button type="button" class="kl-nav-button" data-action="store">' + asset("store.png") + '<span>المتجر</span></button>' +
      '<button type="button" class="kl-nav-button" data-action="clubs">' + asset("clubs.png") + '<span>الديوانيات</span></button>' +
      '<button type="button" class="kl-nav-button kl-nav-home" data-action="home" aria-current="page">' + asset("home.png") + '<span>الرئيسية</span></button>' +
      '<button type="button" class="kl-nav-button" data-action="leagues">' + asset("leagues.png") + '<span>الدوريات</span></button>' +
      '<button type="button" class="kl-nav-button" data-action="chat">' + asset("chat.png") + '<span>دردشة</span></button></nav>' +
      '<p class="kl-mode-note">لعب محلي • بدون تسجيل دخول</p></div></div>' +
      '<div class="kl-dialog-layer" hidden><section class="kl-dialog" role="dialog" aria-modal="true" aria-labelledby="kl-dialog-title"><button type="button" class="kl-dialog-close" aria-label="إغلاق">×</button><h2 id="kl-dialog-title" class="kl-dialog-title"></h2><div class="kl-dialog-body"></div><div class="kl-dialog-actions"></div></section></div>';
    root = document.createElement("section");
    root.id = "kammelna-lobby";
    root.lang = "ar";
    root.dir = "rtl";
    root.setAttribute("aria-label", "القائمة الرئيسية لكملنا");
    root.innerHTML = html;
    var base = options.assetsBase || "Menu/assets/";
    if (base.slice(-1) !== "/") base += "/";
    root.querySelectorAll("img[data-asset]").forEach(function (img) { img.src = base + img.getAttribute("data-asset"); });
    root.querySelector(".kl-player-name").textContent = cleanName(readPreference(PROFILE_KEY, "لاعب ضيف")) || "لاعب ضيف";
    document.body.appendChild(root);
    stage = root.querySelector(".kl-stage");
    root.addEventListener("click", function (event) {
      var button = event.target.closest("button[data-action]");
      if (button && root.contains(button)) dispatch(button.getAttribute("data-action"), button);
    });
    root.querySelector(".kl-dialog-close").addEventListener("click", closeDialog);
    root.querySelector(".kl-dialog-layer").addEventListener("click", function (event) { if (event.target === event.currentTarget) closeDialog(); });
    root.addEventListener("keydown", function (event) {
      var layer = root.querySelector(".kl-dialog-layer");
      if (layer.hidden) return;
      if (event.key === "Escape") { event.preventDefault(); closeDialog(); return; }
      if (event.key !== "Tab") return;
      var focusable = Array.prototype.slice.call(layer.querySelectorAll('button, input, [tabindex="0"]')).filter(function (element) { return !element.disabled && !element.hidden; });
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    window.addEventListener("resize", resize);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", resize);
    if (typeof ResizeObserver === "function") { resizeObserver = new ResizeObserver(resize); resizeObserver.observe(root.querySelector(".kl-viewport")); }
    setReady(ready);
    setResumeAvailable(options.resumeAvailable === true);
    resize();
    return api;
  }

  var api = {
    mount: mount,
    setReady: setReady,
    setUnavailable: setUnavailable,
    setResumeAvailable: setResumeAvailable,
    setMuted: function (value) { muted = typeof value === "boolean" ? value : null; },
    show: show,
    hide: hide,
    hasStarted: function () { return started; },
    showError: function (message) { if (root) { show(); setStatus(message || "تعذر تشغيل اللعبة. حاول مجدداً.", false); } }
  };
  window.KammelnaLobby = api;
}());
