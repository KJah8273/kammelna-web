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
  var WALLPAPER_KEY = "kammelna.wallpaper.v1";
  var selectedWallpaperId = "classic";
  var previewWallpaperId = "classic";
  var previewOrientation = "portrait";
  var wallpaperQueue = Promise.resolve();
  var wallpaperRevision = 0;
  var wallpaperPending = 0;
  var socialPending = {};
  var connectionStatus = "لعب محلي";
  var profileState = { name: "لاعب ضيف", friendCode: "", wins: 0, games: 0, online: false };
  var wallpapers = [
    { id: "classic", name: "الطاولة الأصلية" },
    { id: "majlis", name: "المجلس" },
    { id: "bait-shaar", name: "بيت الشعر" },
    { id: "garden", name: "الحديقة" },
    { id: "abha", name: "جبال أبها" }
  ];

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

  function assetBase() {
    var base = options.assetsBase || "Menu/assets/";
    return base.slice(-1) === "/" ? base : base + "/";
  }

  function hydrateAssets(parent) {
    parent.querySelectorAll("img[data-asset]").forEach(function (img) {
      img.src = assetBase() + img.getAttribute("data-asset");
    });
  }

  function wallpaperById(id) {
    return wallpapers.filter(function (item) { return item.id === id; })[0] || null;
  }

  function wallpaperSelection(id) {
    var item = wallpaperById(id) || wallpapers[0];
    var base = assetBase() + "wallpapers/" + item.id;
    return {
      id: item.id,
      name: item.name,
      portraitUrl: base + "-phone.png",
      landscapeUrl: base + "-tablet.png",
      previewUrl: base + "-thumb.webp"
    };
  }

  function updateWallpaperShortcut() {
    if (!root) return;
    var selected = wallpaperSelection(selectedWallpaperId);
    root.querySelector(".kl-wallpaper-current").textContent = selected.name;
    var thumbnail = root.querySelector(".kl-wallpaper-thumbnail");
    thumbnail.src = selected.previewUrl;
    thumbnail.alt = selected.name;
  }

  function setProfile(profile) {
    profile = profile || {};
    if (Object.prototype.hasOwnProperty.call(profile, "name")) profileState.name = cleanName(profile.name) || "لاعب ضيف";
    if (Object.prototype.hasOwnProperty.call(profile, "friendCode")) profileState.friendCode = String(profile.friendCode || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").slice(0, 32);
    ["wins", "games"].forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(profile, key)) {
        var count = Number(profile[key]);
        profileState[key] = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
      }
    });
    if (typeof profile.online === "boolean") profileState.online = profile.online;
    if (!root) return;
    root.querySelector(".kl-player-name").textContent = profileState.name;
    var friendCode = root.querySelector(".kl-friend-code");
    friendCode.hidden = !profileState.friendCode || !profileState.online;
    friendCode.querySelector("b").textContent = profileState.friendCode;
    ["wins", "games"].forEach(function (key) {
      var statistic = root.querySelector(".kl-stat-" + key);
      statistic.querySelector("b").textContent = String(profileState[key]);
      statistic.setAttribute("aria-label", (key === "wins" ? "الانتصارات: " : "المباريات: ") + profileState[key]);
    });
    root.querySelector(".kl-rank").textContent = profileState.games > 0 ? "لاعب" : "جديد";
  }

  function setConnectionStatus(message) {
    connectionStatus = String(message || "لعب محلي").slice(0, 160);
    if (root) root.querySelector(".kl-mode-note").textContent = connectionStatus;
  }

  function resize() {
    if (!root || root.hidden) return;
    var viewport = root.querySelector(".kl-viewport");
    var bounds = viewport.getBoundingClientRect();
    var desktop = window.KammelnaUseBrowserTable !== false && bounds.width >= 1000 && bounds.height >= 600;
    var widePhone = window.KammelnaUseBrowserTable !== false && bounds.width > bounds.height && bounds.height < 600;
    root.classList.toggle("kl-desktop", desktop);
    root.classList.toggle("kl-wide-phone", widePhone);
    var scale = desktop ? Math.min(bounds.width / 1100, bounds.height / 820) : widePhone ? Math.min(bounds.width / 864, bounds.height / 460) : Math.min(bounds.width / 709, bounds.height / 1536);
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

  function dialog(title, content, actions, kind) {
    var layer = root.querySelector(".kl-dialog-layer");
    if (layer.hidden) lastFocus = document.activeElement;
    root.querySelector(".kl-viewport").setAttribute("inert", "");
    root.querySelector(".kl-dialog-title").textContent = title;
    root.querySelector(".kl-dialog-body").innerHTML = content;
    root.querySelector(".kl-dialog").classList.toggle("kl-dialog-shop", kind === "shop" || kind === "settings");
    hydrateAssets(root.querySelector(".kl-dialog-body"));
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
    dialog(title, '<p>غير متاح في النسخة الحالية</p><p class="kl-small-note">يمكنك فتح الجلسات أو اختيار التدريب المحلي من زر «العب بلوت».</p>');
  }

  function runtimeUnavailable() {
    dialog("تعذر تشغيل اللعبة", '<p class="kl-runtime-unavailable"></p>', [
      { label: "إعادة المحاولة", primary: true, action: function () { window.location.reload(); } },
      { label: "إغلاق", action: closeDialog }
    ]);
    root.querySelector(".kl-runtime-unavailable").textContent = unavailableReason;
  }

  function profile() {
    var saving = false;
    dialog("اسم اللاعب", '<label class="kl-profile-label" for="kl-player-input">كيف تحب أن يظهر اسمك؟</label><input id="kl-player-input" class="kl-profile-input" maxlength="20" autocomplete="nickname" enterkeyhint="done"><p class="kl-profile-error" role="status"></p><p class="kl-small-note">اسمك في هذه النسخة. لا يرتبط بحساب في تطبيق كملنا الأصلي.</p>', [
      { label: "حفظ", primary: true, action: function () {
        if (saving) return;
        var input = root.querySelector(".kl-profile-input");
        var errorMessage = root.querySelector(".kl-profile-error");
        var saveButton = root.querySelector(".kl-dialog-action-primary");
        var name = cleanName(input.value);
        if (!name) { errorMessage.textContent = "اكتب اسماً أولاً."; return; }
        saving = true;
        input.disabled = true;
        saveButton.disabled = true;
        saveButton.setAttribute("aria-busy", "true");
        errorMessage.textContent = "جارٍ حفظ الاسم…";
        Promise.resolve().then(function () {
          return typeof options.onProfileChange === "function" ? options.onProfileChange({ name: name }) : true;
        }).then(function (result) {
          if (result === false) { errorMessage.textContent = "تعذر حفظ الاسم. حاول مجدداً."; return; }
          setProfile({ name: name });
          var persisted = savePreference(PROFILE_KEY, name);
          if (root.contains(input)) closeDialog();
          if (!persisted) setStatus("تم تغيير الاسم لهذه الجلسة.", true);
        }).catch(function (error) {
          errorMessage.textContent = "تعذر حفظ الاسم. حاول مجدداً.";
          if (typeof options.onError === "function") options.onError(error);
        }).finally(function () {
          saving = false;
          input.disabled = false;
          saveButton.disabled = false;
          saveButton.removeAttribute("aria-busy");
        });
      }},
      { label: "إلغاء", action: closeDialog }
    ]);
    root.querySelector(".kl-profile-input").value = root.querySelector(".kl-player-name").textContent;
    root.querySelector(".kl-profile-input").addEventListener("keydown", function (event) {
      if (event.key === "Enter") root.querySelector(".kl-dialog-action-primary").click();
    });
  }

  function rules() {
    dialog("قواعد اللعب", '<ul class="kl-rules"><li>أربعة لاعبين في فريقين، باستخدام ٣٢ ورقة.</li><li>اختر الصن أو الحكم في المزاد، أو مرّر الدور.</li><li>اتبع لون الورقة الأولى عندما يتوفر لديك.</li><li>تتكون الجولة من ثماني أكلات.</li><li>يفوز بالمباراة أول فريق يصل إلى ١٥٢ نقطة.</li></ul><p class="kl-small-note">اختر جلسة عبر الإنترنت مع أصدقائك أو تدريباً محلياً مع اللاعبين الآليين. المباريات المصنفة تتطلب أربعة لاعبين بشريين.</p>');
  }

  function about() {
    dialog("عن هذه النسخة", '<p>بلوت في متصفحك، باستخدام رسوم وأصوات مستعادة من ملفات اللعبة.</p><p>اختر اللعب عبر الإنترنت لإنشاء جلسة أو الانضمام إلى أصدقائك، أو اختر التدريب المحلي مع اللاعبين الآليين. يمكنك اختيار خلفية الطاولة من المتجر.</p><p class="kl-small-note">الأصدقاء والدردشة والإحصاءات تخص هذه النسخة، ولا ترتبط بحسابك في تطبيق كملنا الأصلي.</p>');
  }

  function socialAction(action, title, button) {
    var callbacks = {
      leaderboard: "onLeaderboard", friends: "onFriends", chat: "onChat",
      create: "onCreateRoom", rooms: "onRooms", clubs: "onRooms"
    };
    var callback = options[callbacks[action]];
    if (typeof callback !== "function") { unavailable(title); return; }
    if (socialPending[action]) return;
    socialPending[action] = true;
    if (button) { button.disabled = true; button.setAttribute("aria-busy", "true"); }
    Promise.resolve().then(function () {
      return callback({ source: action, playerName: api.getPlayerName(), lobby: api });
    }).then(function (result) {
      if (result === false) unavailable(title);
    }).catch(function (error) {
      dialog(title, '<p>تعذر فتح هذا القسم. حاول مجدداً.</p>');
      if (typeof options.onError === "function") options.onError(error);
    }).finally(function () {
      socialPending[action] = false;
      if (button) { button.disabled = false; button.removeAttribute("aria-busy"); }
    });
  }

  function shopMessage(message, isError) {
    if (!root) return;
    var status = root.querySelector(".kl-shop-status");
    if (status) { status.textContent = message || ""; status.classList.toggle("kl-shop-status-error", !!isError); }
  }

  function renderShopPreview() {
    if (!root || !root.querySelector(".kl-shop-preview-image")) return;
    var selected = wallpaperSelection(previewWallpaperId);
    var preview = root.querySelector(".kl-shop-preview-image");
    var frame = root.querySelector(".kl-shop-preview-frame");
    var desiredUrl = previewOrientation === "landscape" ? selected.landscapeUrl : selected.portraitUrl;
    frame.setAttribute("data-orientation", previewOrientation);
    if (preview.getAttribute("src") !== desiredUrl || preview.getAttribute("data-load-failed") === "true") {
      frame.classList.add("kl-shop-preview-loading");
      preview.removeAttribute("data-load-failed");
      preview.onload = function () { frame.classList.remove("kl-shop-preview-loading"); preview.removeAttribute("data-load-failed"); };
      preview.onerror = function () {
        frame.classList.remove("kl-shop-preview-loading");
        preview.setAttribute("data-load-failed", "true");
        shopMessage("تعذر تحميل المعاينة. اختر الخلفية مجدداً للمحاولة.", true);
      };
      preview.src = desiredUrl;
    }
    preview.alt = selected.name;
    root.querySelector(".kl-shop-preview-name").textContent = selected.name;
    root.querySelectorAll(".kl-wallpaper-option").forEach(function (button) {
      var id = button.getAttribute("data-wallpaper");
      button.setAttribute("aria-pressed", String(id === previewWallpaperId));
      button.querySelector(".kl-wallpaper-selected").hidden = id !== selectedWallpaperId;
    });
    root.querySelectorAll(".kl-shop-orientation").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.getAttribute("data-orientation") === previewOrientation));
    });
    var applyButton = root.querySelector(".kl-shop-apply");
    applyButton.disabled = wallpaperPending > 0;
    applyButton.setAttribute("aria-busy", String(wallpaperPending > 0));
  }

  function notifyWallpaper(selection, reason) {
    var callback = options.onWallpaperChange;
    if (typeof callback !== "function") return Promise.resolve(false);
    // Keep restore and later selections in order even when an adapter is async.
    wallpaperQueue = wallpaperQueue.catch(function () {}).then(function () {
      return callback(selection, { reason: reason });
    });
    return wallpaperQueue;
  }

  function selectWallpaper(id, settings) {
    settings = settings || {};
    if (!wallpaperById(id)) return Promise.resolve(false);
    selectedWallpaperId = id;
    previewWallpaperId = id;
    var persisted = settings.persist === false || savePreference(WALLPAPER_KEY, id);
    var revision = ++wallpaperRevision;
    var selection = wallpaperSelection(id);
    updateWallpaperShortcut();
    renderShopPreview();
    if (settings.notify === false) { shopMessage(""); return Promise.resolve(selection); }
    wallpaperPending += 1;
    renderShopPreview();
    if (settings.reason !== "restore") shopMessage("جارٍ حفظ اختيارك…");
    return notifyWallpaper(selection, settings.reason || "selection").then(function (result) {
      if (revision !== wallpaperRevision || settings.reason === "restore") return selection;
      if (result === true || result && result.applied === true) shopMessage(persisted ? "تم تطبيق الخلفية وحفظ اختيارك." : "تم تطبيق الخلفية لهذه الجلسة.");
      else shopMessage(persisted ? "تم حفظ اختيار الخلفية على هذا الجهاز." : "تم اختيار الخلفية لهذه الجلسة.");
      return selection;
    }).catch(function (error) {
      if (revision === wallpaperRevision && settings.reason !== "restore") shopMessage(persisted ? "حُفظ اختيارك، وتعذر تطبيق الخلفية الآن. يمكنك المحاولة مجدداً." : "تعذر تطبيق الخلفية الآن. حاول مجدداً.", true);
      if (typeof options.onError === "function") options.onError(error);
      return selection;
    }).finally(function () {
      wallpaperPending = Math.max(0, wallpaperPending - 1);
      renderShopPreview();
    });
  }

  function shop() {
    previewWallpaperId = selectedWallpaperId;
    previewOrientation = window.innerWidth > window.innerHeight ? "landscape" : "portrait";
    var cards = wallpapers.map(function (item) {
      return '<button type="button" class="kl-wallpaper-option" data-action="wallpaper-preview" data-wallpaper="' + item.id + '" aria-pressed="false">' +
        asset("wallpapers/" + item.id + "-thumb.webp", "kl-wallpaper-swatch", item.name) +
        '<span class="kl-wallpaper-option-name">' + item.name + '</span><span class="kl-wallpaper-selected" hidden>المختارة</span></button>';
    }).join("");
    dialog("المتجر · خلفيات الطاولة", '<p class="kl-shop-intro">جميع الخلفيات المتاحة مجانية وبدون مدة تأجير</p>' +
      '<div class="kl-shop-layout"><section class="kl-shop-preview" aria-label="معاينة الخلفية">' +
      '<div class="kl-shop-preview-frame" data-orientation="portrait"><img class="kl-shop-preview-image" alt="" draggable="false"><span class="kl-shop-preview-label">معاينة</span></div>' +
      '<h3 class="kl-shop-preview-name"></h3><div class="kl-shop-orientations" aria-label="حجم المعاينة">' +
      '<button type="button" class="kl-shop-orientation" data-action="wallpaper-orientation" data-orientation="portrait" aria-pressed="true">هاتف</button>' +
      '<button type="button" class="kl-shop-orientation" data-action="wallpaper-orientation" data-orientation="landscape" aria-pressed="false">لوحي</button></div>' +
      '<button type="button" class="kl-shop-apply" data-action="wallpaper-apply">استخدام هذه الخلفية</button>' +
      '<p class="kl-shop-status" role="status" aria-live="polite"></p></section>' +
      '<div class="kl-wallpaper-grid" aria-label="الخلفيات الأصلية">' + cards + '</div></div>', [{ label: "عودة للرئيسية", action: closeDialog }], "shop");
    renderShopPreview();
  }

  function settings() {
    dialog("الإعدادات", '<div class="kl-dialog-list"><h3>ملف اللاعب</h3><button type="button" data-action="profile">تعديل اسم اللاعب</button><h3>تصميم خلفية الجلسة</h3><button type="button" data-action="store">' + asset("rug.png") + ' اختيار الخلفية مجاناً</button><h3>تحكم الصوت</h3><button type="button" data-action="mute">' + (muted ? "تشغيل كل الأصوات" : "كتم كل الأصوات") + '</button><h3>مساعدة</h3><button type="button" data-action="rules">قواعد اللعب</button></div>', [{ label: "عودة", action: closeDialog }], "settings");
  }

  function more() {
    var soundLabel = muted === null ? "تبديل الصوت" : (muted ? "تشغيل الصوت" : "كتم الصوت");
    var savedGame = typeof options.onNativeMenu === "function" ? '<button type="button" data-action="native-menu">استئناف حفظ سابق</button>' : "";
    dialog("المزيد", '<div class="kl-dialog-list"><button type="button" data-action="rules">مساعدة</button><button type="button" data-action="settings">الإعدادات</button>' + savedGame + '<button type="button" data-action="about">عن هذه النسخة</button></div>', [{ label: "عودة", action: closeDialog }]);
  }

  function toggleMute() {
    if (unavailableReason) { runtimeUnavailable(); return; }
    if (typeof options.onMute !== "function") { setStatus("الصوت غير جاهز بعد.", true); closeDialog(); return; }
    var next = muted === null ? null : !muted;
    Promise.resolve().then(function () { return options.onMute(next); }).then(function (result) {
      if (result === false) { setStatus("الصوت غير جاهز بعد.", true); closeDialog(); return; }
      muted = result === null ? null : next;
      if (muted !== null) savePreference(MUTE_KEY, String(muted));
      settings();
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
    if (window.KammelnaUseBrowserTable !== false && window.KammelnaInterface) {
      var experience = window.KammelnaInterface;
      if (action === "more") { experience.more(); return; }
      if (action === "store" || action === "gold" || action === "reward") { experience.open("store"); return; }
      if (["settings", "profile", "archive"].indexOf(action) !== -1) { experience.open(action); return; }
      if (action === "rules" || action === "help") { experience.open("help"); return; }
      if (action === "local") { experience.startPractice(false); return; }
      if (action === "resume" && window.KammelnaTable && window.KammelnaTable.hasSave()) { experience.startPractice(true); return; }
    }
    var titles = {
      leaderboard: "المتصدرون", friends: "الأصدقاء", reward: "المكافآت", gold: "البطاقات الذهبية",
      create: "إنشاء جلسة", rooms: "قائمة الجلسات", clubs: "الجلسات", chat: "دردشة"
    };
    if (action === "play") play(false);
    else if (action === "resume") play(true);
    else if (action === "profile") profile();
    else if (action === "more") more();
    else if (action === "settings") settings();
    else if (action === "rules") rules();
    else if (action === "about") about();
    else if (action === "mute") toggleMute();
    else if (action === "native-menu") nativeMenu();
    else if (action === "store") shop();
    else if (action === "wallpaper-preview") {
      var id = button.getAttribute("data-wallpaper");
      if (!wallpaperById(id)) return;
      previewWallpaperId = id;
      shopMessage(id === selectedWallpaperId ? "هذه خلفيتك المختارة." : "اضغط «استخدام هذه الخلفية» لحفظ اختيارك.");
      renderShopPreview();
    }
    else if (action === "wallpaper-orientation") {
      previewOrientation = button.getAttribute("data-orientation") === "landscape" ? "landscape" : "portrait";
      renderShopPreview();
    }
    else if (action === "wallpaper-apply") selectWallpaper(previewWallpaperId);
    else if (["leaderboard", "friends", "chat", "create", "rooms", "clubs"].indexOf(action) !== -1) socialAction(action, titles[action], button);
    else if (action === "home") { closeDialog(); if (typeof options.onHome === "function") options.onHome(); }
    else if (action === "games") dialog("الألعاب", '<p>بلوت</p><p class="kl-small-note">اللعبة المتاحة حالياً في هذه النسخة.</p>', [{ label: "العب بلوت", primary: true, action: function () { closeDialog(); play(false); } }, { label: "عودة", action: closeDialog }]);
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
      asset("logo.png", "kl-logo", "كملنا") +
      '<button type="button" class="kl-header-button" data-action="friends">' + asset("friends.png") + '<span>الأصدقاء</span></button></header>' +
      '<button type="button" class="kl-game-selector" data-action="games">الألعاب - بلوت' + asset("arrow-down.png") + '</button>' +
      '<div class="kl-profile-shadow" aria-hidden="true"></div>' + asset("cards-fan.png", "kl-cards-decoration") + asset("rug.png", "kl-rug-decoration") +
      '<section class="kl-profile" aria-label="الملف المحلي للاعب">' +
      '<button type="button" class="kl-player-name" data-action="profile" title="تغيير اسم اللاعب"></button>' +
      '<button type="button" class="kl-avatar" data-action="profile" aria-label="تعديل اسم اللاعب">' + asset("avatar-default.png", "kl-avatar-face") + '</button>' +
      '<div class="kl-avatar-cards" aria-hidden="true">' + asset("card-back.png") + asset("card-back.png") + '</div><div class="kl-rank">جديد</div>' +
      '<button type="button" class="kl-profile-leaderboard" data-action="leaderboard">' + asset("leaderboard.png") + '<span>المتصدرون</span></button>' +
      '<p class="kl-friend-code" hidden><span>رمز الصداقة</span> <b dir="ltr"></b></p>' +
      '<button type="button" class="kl-reward" data-action="reward">مجاني' + asset("chest.png") + '</button>' +
      '<div class="kl-stat kl-stat-games" aria-label="المباريات: صفر">' + asset("card-back.png") + '<b>0</b><span class="kl-stat-label">مباريات</span></div>' +
      '<div class="kl-stat kl-stat-wins" aria-label="الانتصارات: صفر">' + asset("achievement.png") + '<b>0</b><span class="kl-stat-label">انتصارات</span></div>' +
      '<div class="kl-stat kl-stat-gold" aria-label="كل التصاميم مجانية">' + asset("gold-cards.png") + '<b>∞</b></div>' +
      '<button type="button" class="kl-add-gold" data-action="gold" aria-label="فتح التصاميم المجانية">' + asset("plus.png") + '</button>' +
      '<div class="kl-stat kl-stat-points" aria-label="النقاط: صفر">' + asset("points.png") + '<b>0</b></div>' +
      '<div class="kl-stat kl-stat-rank" aria-label="نقاط التصنيف: صفر">' + asset("rank-points.png") + '<b>0</b></div></section>' +
      '<div class="kl-controls-background" aria-hidden="true"></div>' + asset("play-recess.png", "kl-play-recess") +
      '<button type="button" class="kl-play" data-action="play"><span>العب بلوت</span></button>' +
      (window.KammelnaUseBrowserTable !== false ? '<button type="button" class="kl-side-button kl-local" data-action="local"><span>تدريب<br>محلي</span></button><button type="button" class="kl-side-button kl-help" data-action="help"><span>طريقة<br>اللعب</span></button>' : '') +
      '<button type="button" class="kl-side-button kl-create-room" data-action="create"><span>إنشاء<br>جلسة</span></button>' +
      '<button type="button" class="kl-side-button kl-rooms" data-action="rooms"><span>قائمة<br>الجلسات</span></button>' +
      '<p class="kl-play-status" role="status" aria-live="polite"></p><button type="button" class="kl-resume" data-action="resume" hidden>متابعة اللعب</button>' +
      '<button type="button" class="kl-wallpaper-shortcut" data-action="store"><img class="kl-wallpaper-thumbnail" alt="" draggable="false"><span class="kl-wallpaper-shortcut-copy"><strong>خلفيات الطاولة</strong><span class="kl-wallpaper-current"></span><span class="kl-wallpaper-shortcut-link">كل التصاميم مجانية دائماً</span></span>' + asset("arrow-down.png", "kl-wallpaper-shortcut-arrow") + '</button>' +
      '<div class="kl-nav-background" aria-hidden="true"></div><nav class="kl-bottom-nav" aria-label="التنقل الرئيسي">' +
      '<button type="button" class="kl-nav-button" data-action="store">' + asset("store.png") + '<span>المتجر</span></button>' +
      '<button type="button" class="kl-nav-button" data-action="clubs">' + asset("clubs.png") + '<span>الجلسات</span></button>' +
      '<button type="button" class="kl-nav-button kl-nav-home" data-action="home" aria-current="page">' + asset("home.png") + '<span>الرئيسية</span></button>' +
      '<button type="button" class="kl-nav-button" data-action="chat">' + asset("chat.png") + '<span>دردشة</span></button></nav>' +
      '<p class="kl-mode-note" role="status" aria-live="polite">لعب محلي</p></div></div>' +
      '<div class="kl-dialog-layer" hidden><section class="kl-dialog" role="dialog" aria-modal="true" aria-labelledby="kl-dialog-title"><button type="button" class="kl-dialog-close" aria-label="إغلاق">×</button><h2 id="kl-dialog-title" class="kl-dialog-title"></h2><div class="kl-dialog-body"></div><div class="kl-dialog-actions"></div></section></div>';
    root = document.createElement("section");
    root.id = "kammelna-lobby";
    if (window.KammelnaUseBrowserTable !== false) root.classList.add("kl-enhanced");
    root.lang = "ar";
    root.dir = "rtl";
    root.setAttribute("aria-label", "القائمة الرئيسية لكملنا");
    root.innerHTML = html;
    hydrateAssets(root);
    setProfile({ name: cleanName(readPreference(PROFILE_KEY, "لاعب ضيف")) || "لاعب ضيف" });
    setConnectionStatus(connectionStatus);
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
    var savedWallpaper = readPreference(WALLPAPER_KEY, "classic");
    selectWallpaper(wallpaperById(savedWallpaper) ? savedWallpaper : "classic", { persist: false, reason: "restore" });
    resize();
    return api;
  }

  var api = {
    mount: mount,
    setReady: setReady,
    setUnavailable: setUnavailable,
    setResumeAvailable: setResumeAvailable,
    setProfile: setProfile,
    getPlayerName: function () { return profileState.name; },
    setConnectionStatus: setConnectionStatus,
    getWallpaper: function () { return wallpaperSelection(selectedWallpaperId); },
    getWallpapers: function () { return wallpapers.map(function (item) { return wallpaperSelection(item.id); }); },
    setWallpaper: selectWallpaper,
    openShop: function () { if (root) { show(); shop(); } },
    setMuted: function (value) { muted = typeof value === "boolean" ? value : null; },
    show: show,
    hide: hide,
    hasStarted: function () { return started; },
    showError: function (message) { if (root) { show(); setStatus(message || "تعذر تشغيل اللعبة. حاول مجدداً.", false); } }
  };
  window.KammelnaLobby = api;
}());
