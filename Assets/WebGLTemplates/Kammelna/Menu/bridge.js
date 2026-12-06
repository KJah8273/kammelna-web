(function () {
  "use strict";

  // This bridge calls methods already retained in the supplied Unity player.
  // It never changes the WASM, reads Unity memory, or invents a saved game.
  var SAVE_HINT_KEY = "kammelna.lobby.has-save.v1";
  var GAME_OBJECT = "Kammelna Application";
  var instance = null;
  var lobby = null;
  var mounted = false;
  var ready = false;
  var failed = false;
  var actionPending = false;
  var connection = null;
  var pendingCommand = null;
  var runtimeView = "menu";
  var startedHere = false;
  var pausedByBridge = false;
  var saveWarning = false;
  var homeButton = null;
  var canvasObserver = null;
  var hasSaveHint = false;
  try { hasSaveHint = window.localStorage.getItem(SAVE_HINT_KEY) === "1"; } catch (_) {}

  function callLobby(method, value) {
    if (lobby && typeof lobby[method] === "function") lobby[method](value);
  }

  function rememberSave(value) {
    hasSaveHint = !!value;
    try {
      if (hasSaveHint) window.localStorage.setItem(SAVE_HINT_KEY, "1");
      else window.localStorage.removeItem(SAVE_HINT_KEY);
    } catch (_) { /* Same-session resume still works with storage disabled. */ }
    callLobby("setResumeAvailable", hasSaveHint);
  }

  function showError(message) {
    // The lobby completes its own callback microtask before this status appears.
    window.setTimeout(function () {
      if (!failed) callLobby("showError", message || "تعذر فتح اللعبة. حاول مجدداً.");
    }, 0);
  }

  function nextFrame() {
    return new Promise(function (resolve) { window.requestAnimationFrame(resolve); });
  }

  async function settleFrames() {
    // Unity Destroy() is deferred. Let old UI objects disappear before another
    // named Button.Press call, and let the initial scene finish its first frame.
    await nextFrame();
    await nextFrame();
  }

  function resumeRuntime() {
    if (pausedByBridge && instance && instance.Module &&
        typeof instance.Module.resumeMainLoop === "function") {
      instance.Module.resumeMainLoop();
    }
    pausedByBridge = false;
  }

  function pauseMenu() {
    if (!pausedByBridge && runtimeView === "menu" && instance && instance.Module &&
        typeof instance.Module.pauseMainLoop === "function") {
      instance.Module.pauseMainLoop();
      pausedByBridge = true;
    }
  }

  function observeLog(message) {
    var text = String(message == null ? "" : message);
    if (text.indexOf("Kammelna save failed:") !== -1) {
      saveWarning = true;
      rememberSave(false);
    }
    if (!pendingCommand) return;
    var missing = "SendMessage: object " + pendingCommand.target + " not found!";
    var receiver = "SendMessage: object " + pendingCommand.target +
      " does not have receiver for function " + pendingCommand.method + "!";
    if (text.indexOf(missing) !== -1) pendingCommand.failure = "missing-object";
    else if (text.indexOf(receiver) !== -1 ||
             text.indexOf("Failed to execute SendMessage: Player not loaded yet.") !== -1) {
      pendingCommand.failure = "unavailable-method";
    }
  }

  async function command(target, method) {
    if (failed || !instance) throw new Error("اللعبة غير جاهزة بعد.");
    var request = { target: target, method: method, failure: null };
    pendingCommand = request;
    try {
      instance.SendMessage(target, method);
      await settleFrames();
      if (request.failure) {
        var error = new Error("تعذر فتح هذا الخيار. حاول مجدداً.");
        error.code = request.failure;
        error.target = target;
        throw error;
      }
      if (failed) throw new Error("توقف تشغيل اللعبة.");
    } finally {
      if (pendingCommand === request) pendingCommand = null;
    }
  }

  async function inAction(operation) {
    if (!ready || failed || actionPending) return false;
    actionPending = true;
    if (homeButton) homeButton.disabled = true;
    try {
      resumeRuntime();
      await settleFrames();
      return await operation();
    } finally {
      actionPending = false;
      if (homeButton) homeButton.disabled = false;
    }
  }

  async function ensureNativeMenu() {
    if (runtimeView === "menu") return;
    // ReturnToMenu calls SaveGame before ShowMenu clears the in-memory engine.
    await command(GAME_OBJECT, "ReturnToMenu");
    runtimeView = "menu";
  }

  function positionHome() {
    if (!homeButton) return;
    var canvas = document.getElementById("unity-canvas");
    if (!canvas) return;
    var bounds = canvas.getBoundingClientRect();
    if (!(bounds.width > 0 && bounds.height > 0)) return;
    // The existing CanvasScaler Expand fits a centred 1080 x 1920 stage.
    // Cover its native HUD Menu button, so that return consistently opens this lobby.
    var scale = Math.min(bounds.width / 1080, bounds.height / 1920);
    var left = bounds.left + (bounds.width - 1080 * scale) / 2;
    var top = bounds.top + (bounds.height - 1920 * scale) / 2;
    homeButton.style.left = (left + 20 * scale) + "px";
    homeButton.style.top = (top + 14 * scale) + "px";
    homeButton.style.width = Math.max(164 * scale, 48) + "px";
    homeButton.style.height = Math.max(72 * scale, 44) + "px";
    homeButton.style.fontSize = Math.max(12, 25 * scale) + "px";
  }

  function showHomeButton(value) {
    if (!homeButton) return;
    homeButton.hidden = !value;
    if (value) positionHome();
  }

  function createHomeButton() {
    if (homeButton) return;
    homeButton = document.createElement("button");
    homeButton.id = "lobby-return";
    homeButton.type = "button";
    homeButton.hidden = true;
    homeButton.textContent = "القائمة";
    homeButton.setAttribute("aria-label", "العودة إلى القائمة الرئيسية وحفظ اللعب");
    homeButton.style.cssText = "position:fixed;z-index:12;left:10px;top:10px;min-height:44px;" +
      "min-width:48px;padding:0 6px;border:1px solid #9d7741;border-radius:8px;" +
      "background:#382313;color:#f4e8cb;font-family:KammelnaLobbyText,Tahoma,Arial,sans-serif;" +
      "font-weight:600;cursor:pointer;touch-action:manipulation;";
    homeButton.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      showHome().catch(function () { showError("تعذر العودة إلى القائمة. حاول مجدداً."); });
    });
    document.body.appendChild(homeButton);
    window.addEventListener("resize", positionHome);
    if (window.visualViewport) window.visualViewport.addEventListener("resize", positionHome);
    var canvas = document.getElementById("unity-canvas");
    if (canvas && typeof window.ResizeObserver === "function") {
      canvasObserver = new window.ResizeObserver(positionHome);
      canvasObserver.observe(canvas);
    }
  }

  async function openGame(resume) {
    if (resume && !hasSaveHint) return showNativeMenu();
    return inAction(async function () {
      try {
        await ensureNativeMenu();
        saveWarning = false;
        // Button.Press() already exists in the player and invokes its registered
        // closure, including ResumeGame(saved). No unsupported object argument.
        await command(resume ? "Resume Button" : "Play Button", "Press");
        runtimeView = "game";
        startedHere = true;
        if (!saveWarning) rememberSave(true);
        showHomeButton(true);
        var canvas = document.getElementById("unity-canvas");
        if (canvas) canvas.focus({ preventScroll: true });
        return true;
      } catch (error) {
        if (resume && error.code === "missing-object" && error.target === "Resume Button") {
          rememberSave(false);
          showError("لا توجد لعبة محفوظة متاحة. يمكنك بدء لعبة جديدة من «العب بلوت».");
        } else showError("تعذر فتح الطاولة. حاول مجدداً.");
        pauseMenu();
        return false;
      }
    });
  }

  async function showHome() {
    return inAction(async function () {
      await ensureNativeMenu();
      if (startedHere && !saveWarning) rememberSave(true);
      showHomeButton(false);
      callLobby("setResumeAvailable", hasSaveHint);
      callLobby("show");
      pauseMenu();
      return true;
    });
  }

  async function showNativeMenu() {
    return inAction(async function () {
      await ensureNativeMenu();
      // A previous release can have a valid Unity save without our browser hint.
      // Expose the real menu so its actual Resume button remains available.
      runtimeView = "native";
      callLobby("hide");
      showHomeButton(true);
      var canvas = document.getElementById("unity-canvas");
      if (canvas) canvas.focus({ preventScroll: true });
      return true;
    });
  }

  async function toggleSound() {
    return inAction(async function () {
      await ensureNativeMenu();
      await command("Sound Button", "Press");
      pauseMenu();
      // The compiled player exposes a toggle, not a state getter. The lobby must
      // keep a neutral "toggle sound" label rather than assert a guessed state.
      callLobby("setMuted", null);
      return null;
    });
  }

  function mount(configuration) {
    if (mounted) return api;
    if (!window.KammelnaLobby) throw new Error("Kammelna lobby script is missing.");
    lobby = window.KammelnaLobby;
    lobby.mount({
      assetsBase: configuration && configuration.assetsBase || "Menu/assets/",
      ready: false,
      resumeAvailable: hasSaveHint,
      muted: null,
      onPlay: function () { return openGame(false); },
      onResume: function () { return openGame(true); },
      onNativeMenu: showNativeMenu,
      onHome: function () {
        showHome().catch(function () { showError("تعذر العودة إلى القائمة. حاول مجدداً."); });
      },
      onMute: toggleSound,
      onError: function () { showError("تعذر تنفيذ هذا الخيار. حاول مجدداً."); }
    });
    createHomeButton();
    mounted = true;
    return api;
  }

  function connect(player) {
    if (!mounted) mount();
    if (connection) {
      if (instance !== player) return Promise.reject(new Error("A Unity player is already connected."));
      return connection;
    }
    if (!player || typeof player.SendMessage !== "function") {
      return Promise.reject(new Error("The Unity player does not expose SendMessage."));
    }
    instance = player;
    connection = settleFrames().then(function () {
      if (failed) return;
      ready = true;
      callLobby("setReady", true);
      callLobby("setResumeAvailable", hasSaveHint);
      pauseMenu();
    });
    return connection;
  }

  function fail(message) {
    failed = true;
    ready = false;
    showHomeButton(false);
    callLobby("setUnavailable", message || "تعذر تشغيل اللعبة في هذا المتصفح. أعد التحميل للمحاولة مجدداً.");
    callLobby("hide");
  }

  var api = {
    mount: mount,
    connect: connect,
    showHome: showHome,
    showNativeMenu: showNativeMenu,
    observeLog: observeLog,
    fail: fail
  };
  window.KammelnaBridge = api;
}());
