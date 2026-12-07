(function () {
  "use strict";

  // Presentation consumes only the same private view that the multiplayer
  // service sends to one seat. Practice uses the audited engine locally.
  var SAVE_KEY = "kammelna.practice.table.v1";
  var ARCHIVE_KEY = "kammelna.matches.archive.v1";
  var CARD_PATTERN = /^[cdhs](?:7|8|9|10|j|q|k|a)$/;
  var PHASES = ["bidding", "challenge", "playing", "roundEnd"];
  var SUITS = { c: "♣", d: "♦", h: "♥", s: "♠" };
  var SUIT_NAMES = { c: "شيريا", d: "ديمن", h: "هاص", s: "سبيت" };
  var RANK_NAMES = { j: "ولد", q: "بنت", k: "شايب", a: "آس" };
  var RANK_ORDER = ["7", "8", "9", "j", "q", "k", "10", "a"];

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function integer(value, min, max) { return Number.isInteger(value) && value >= min && value <= max; }
  function seat(value) { return integer(value, 0, 3); }
  function list(value) { return Array.isArray(value) ? value : []; }
  function cards(value, limit) { return Array.isArray(value) && value.length <= limit && value.every(function (card) { return typeof card === "string" && CARD_PATTERN.test(card); }); }
  function unique(values) { return new Set(values).size === values.length; }
  function boundedName(value, fallback) { return String(value || fallback || "لاعب").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/g, "").trim().slice(0, 40); }
  function cardName(card) { return (RANK_NAMES[String(card).slice(1)] || String(card).slice(1)) + " " + (SUIT_NAMES[String(card)[0]] || ""); }
  function scorePair(value) { return Array.isArray(value) && value.length === 2 && value.every(function (v) { return Number.isFinite(v) && v >= 0 && v <= 10000; }); }

  function validPracticeGame(game) {
    if (!game || typeof game !== "object" || !integer(game.version, 1, 1000000) || PHASES.indexOf(game.phase) < 0 ||
        !seat(game.turn) || !seat(game.dealer) || !integer(game.winner, -1, 1) || !scorePair(game.score) ||
        game.target !== 152 || !integer(game.handNumber, 1, 10000)) return false;
    if (!Array.isArray(game.hands) || game.hands.length !== 4 || !game.hands.every(function (hand) { return cards(hand, 8); }) ||
        !cards(game.stock, 32) || !cards(game.played, 32) || !CARD_PATTERN.test(game.upcard || "")) return false;
    var available = game.hands.reduce(function (all, hand) { return all.concat(hand); }, []);
    if (game.phase === "bidding" || game.phase === "challenge") {
      if (available.length !== 20 || game.stock.length !== 11 || game.played.length !== 0) return false;
      available = available.concat(game.stock, [game.upcard]);
    } else {
      if (game.stock.length || available.length + game.played.length !== 32) return false;
      available = available.concat(game.played);
    }
    if (available.length !== 32 || !unique(available)) return false;
    if (!Array.isArray(game.trick) || game.trick.length > 3 || !game.trick.every(function (entry) {
      return entry && seat(entry.seat) && CARD_PATTERN.test(entry.card || "") && game.played.indexOf(entry.card) >= 0;
    }) || !unique(game.trick.map(function (entry) { return entry.seat; }))) return false;
    if (!integer(game.tricksDone, 0, 8) || !Array.isArray(game.melds) || game.melds.length !== 4 || !game.melds.every(function (melds) {
      return Array.isArray(melds) && melds.length <= 2 && melds.every(function (meld) {
        return meld && typeof meld.name === "string" && meld.name.length <= 80 && cards(meld.cards, 5) &&
          integer(meld.raw, 20, 200) && integer(meld.priority, 0, 1000) && integer(meld.high, 0, 7);
      });
    }) ||
        !Array.isArray(game.declared) || game.declared.length !== 4 || !game.declared.every(function (value) { return typeof value === "boolean"; }) ||
        !Array.isArray(game.history) || game.history.length > 10000 || !Array.isArray(game.log) || game.log.length > 40 ||
        !Array.isArray(game.bids) || !Array.isArray(game.overcall)) return false;
    if (!scorePair(game.raw) || !scorePair(game.trickCounts) || !integer(game.balootSeat, -1, 3) || !integer(game.meldWinner, -1, 1) ||
        typeof game.balootAnnounced !== "boolean" || game.played.length !== game.tricksDone * 4 + game.trick.length ||
        !game.overcall.every(seat) || (game.phase === "challenge" && (!Array.isArray(game.challengeQueue) || !game.challengeQueue.every(seat)))) return false;
    if (game.phase !== "bidding" && (!game.contract || ["sun", "hokm"].indexOf(game.contract.mode) < 0 || !seat(game.contract.buyer) ||
        !seat(game.contract.receiver) || !integer(game.contract.multiplier, 1, 5) ||
        (game.contract.mode === "hokm" && !Object.prototype.hasOwnProperty.call(SUITS, game.contract.suit)))) return false;
    return true;
  }

  function readPractice(raw, fingerprint) {
    if (typeof raw !== "string" || raw.length > 1200000) return null;
    try {
      var value = JSON.parse(raw);
      if (!value || value.schema !== 1 || value.kind !== "practice" || value.engine !== fingerprint ||
          typeof value.id !== "string" || value.id.length > 100 || !Number.isFinite(value.savedAt) ||
          !validPracticeGame(value.game)) return null;
      return value;
    } catch (_) { return null; }
  }

  function validRoom(room, playerId) {
    if (!room || room.gameType !== "baloot" || !seat(room.seat) || typeof room.code !== "string" ||
        typeof room.matchId !== "string" || !Array.isArray(room.players) || room.players.length !== 4) return false;
    var owner = room.players[room.seat], game = room.game;
    if (!owner || !playerId || owner.id !== playerId || owner.bot || !game || !integer(game.version, 1, 1000000) ||
        PHASES.indexOf(game.phase) < 0 || !seat(game.turn) || !seat(game.dealer) || !integer(game.winner, -1, 1) || !scorePair(game.score)) return false;
    // A view containing another player's private hand is never presented.
    if (Object.prototype.hasOwnProperty.call(game, "hands") || Object.prototype.hasOwnProperty.call(game, "stock") ||
        !cards(game.hand, 8) || !unique(game.hand) || !Array.isArray(game.counts) || game.counts.length !== 4 ||
        !game.counts.every(function (n) { return integer(n, 0, 8); }) || game.hand.length !== game.counts[room.seat] ||
        !Array.isArray(game.actions) || game.actions.length > 40 || !game.actions.every(function (action) {
          return action && typeof action.id === "string" && action.id.indexOf(game.version + ":") === 0 && typeof action.kind === "string" &&
            (!action.card || (CARD_PATTERN.test(action.card) && game.hand.indexOf(action.card) >= 0));
        }) || (game.turn !== room.seat && game.actions.length)) return false;
    if (!Array.isArray(game.trick) || game.trick.length > 3 || !game.trick.every(function (entry) { return entry && seat(entry.seat) && CARD_PATTERN.test(entry.card || ""); }) ||
        !Array.isArray(game.history) || !Array.isArray(game.log) || !integer(game.handNumber, 1, 10000)) return false;
    return true;
  }

  function sortedHand(hand, enabled) {
    var result = list(hand).slice();
    if (enabled !== false) result.sort(function (a, b) {
      return "cdhs".indexOf(a[0]) - "cdhs".indexOf(b[0]) || RANK_ORDER.indexOf(b.slice(1)) - RANK_ORDER.indexOf(a.slice(1));
    });
    return result;
  }

  function orderedHand(hand, preferred) {
    var current = list(hand), order = list(preferred).filter(function (card, index, all) {
      return current.indexOf(card) >= 0 && all.indexOf(card) === index;
    });
    current.forEach(function (card) { if (order.indexOf(card) < 0) order.push(card); });
    return order;
  }

  function legalCardAction(game, card, eika) {
    return list(game && game.actions).find(function (action) {
      return action.card === card && action.kind === (eika ? "eika" : "card");
    }) || null;
  }

  function voiceCueNames(event) {
    if (!event || typeof event.text !== "string") return [];
    // The public log contains both the original bid and a contract event. Only
    // the original bid is voiced, so a Sun purchase is not announced twice.
    if (["bid", "challenge", "meld", "baloot", "eika", "score"].indexOf(event.type) < 0) return [];
    var text = event.text.trim();
    if (event.type === "score") return /كبوت/.test(text) ? ["kaboot"] : [];
    if (/^حكم(?:\s|$)/.test(text)) {
      var suitCue = { "♣": "clubs", "♦": "diamonds", "♥": "hearts", "♠": "spades" }[text.slice(-1)];
      return suitCue ? ["hokm", suitCue] : ["hokm"];
    }
    if (text === "دبل مفتوح") return ["double", "hokmOpen"];
    if (text === "دبل مقفل") return ["double", "hokmClosed"];
    if (text === "فور مفتوح") return ["four", "hokmOpen"];
    if (text === "فور مقفل") return ["four", "hokmClosed"];
    var mapping = { "صن": "sun", "أشكل": "ashkal", "بس": "pass", "ولا": "wala", "تكويش": "redeal", "نلعب": "accept",
      "دبل مقفل": "double", "دبل مفتوح": "doubleOpen", "ثري": "triple", "فور مقفل": "four", "فور مفتوح": "fourOpen", "قهوة": "coffee",
      "سرا": "sira", "خمسين": "fifty", "مية": "hundred", "أربعمية": "fourHundred", "بلوت": "baloot", "إيكة": "eika" };
    return text.split(/\s*\+\s*/).map(function (part) { return mapping[part.trim()]; }).filter(Boolean);
  }

  function resolveVoiceCue(actors, voiceId, cue, eventId) {
    actors = list(actors);
    var actor = actors.find(function (item) { return item && item.id === voiceId; }) || actors[0];
    if (!actor || !actor.cues) return "";
    var paths = actor.cues[cue];
    if (Array.isArray(paths)) paths = paths.length ? paths[Math.abs(Number(eventId) || 0) % paths.length] : "";
    return typeof paths === "string" && /\.(?:wav|ogg|mp3)$/i.test(paths) && !/^(?:[a-z]+:|\/\/)/i.test(paths) ? paths : "";
  }

  var pure = { validPracticeGame: validPracticeGame, readPractice: readPractice, validRoom: validRoom,
    sortedHand: sortedHand, orderedHand: orderedHand, cardName: cardName, legalCardAction: legalCardAction,
    voiceCueNames: voiceCueNames, resolveVoiceCue: resolveVoiceCue };
  if (typeof module !== "undefined" && module.exports) { module.exports = pure; return; }

  var root = null, stage = null, board = null, modal = null, announcer = null, options = {};
  var engine = null, mode = "", game = null, localGame = null, room = null, localSeat = 0;
  var players = [], practiceId = "", practiceStartedAt = 0, lastArchivedMatch = "";
  var botTimer = null, trickTimer = null, clockTimer = null, toastTimer = null;
  var pending = false, dialogOpen = false, visible = false, suspended = false, selectedCard = "", chosenEika = false;
  var manualOrder = [], manualHandKey = "";
  var lastVersion = -1, lastPhase = "", lastTurn = -1, lastTrickKey = "", displayedTrick = null;
  var lastVoiceVersion = -1, voiceQueue = [], activeVoice = null, voiceTimer = null;
  var serverAt = 0, serverObservedAt = 0, saveFailed = false, focusBeforeModal = null;
  var audioPool = {}, music = null, audioUnlocked = false, finishedShown = "";
  var oggSupported = null;
  var prefs = { playerName: "لاعب ضيف", wallpaper: null, cardBackUrl: "", avatarUrl: "",
    sound: { all: true, effects: true, voices: true, music: false, voice: "default" },
    play: { confirm: false, sort: true, speed: "normal", reducedMotion: false, hints: true,
      highlightLegal: true, haptics: false, staggerSuits: false, emphasizeTurn: true } };
  var refs = {};

  function el(tag, className, value) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (value !== undefined) node.textContent = String(value);
    return node;
  }
  function img(url, className, alt) {
    var node = el("img", className); node.src = url; node.alt = alt || ""; node.draggable = false; return node;
  }
  function asset(path) { return (options.assetsBase || "Menu/assets/").replace(/\/?$/, "/") + path; }
  function safeImage(value, fallback) {
    if (typeof value !== "string" || value.length > 1000000) return fallback;
    if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value)) return value;
    try { var parsed = new URL(value, window.location.href); if (/^https?:$/.test(parsed.protocol) && parsed.origin === window.location.origin) return parsed.href; } catch (_) {}
    return fallback;
  }
  function button(label, action, className, icon) {
    var node = el("button", "kt-button " + (className || "")); node.type = "button";
    if (icon) node.appendChild(img(asset("table/ui/" + icon), "kt-icon"));
    node.appendChild(el("span", "", label)); node.dataset.ktAction = action; return node;
  }
  function load(key) { try { return window.localStorage.getItem(key); } catch (_) { return null; } }
  function store(key, value) { try { window.localStorage.setItem(key, value); return true; } catch (_) { return false; } }
  function view() { return game; }
  function ownTeam() { return localSeat % 2; }
  function relativeSeat(value) { return (value - localSeat + 4) % 4; }
  function person(value) { return players[value] || { name: "لاعب", bot: false }; }
  function speedMs() { return prefs.play.speed === "fast" ? 380 : prefs.play.speed === "slow" ? 1350 : 800; }
  function motionAllowed() { return !prefs.play.reducedMotion && !(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }

  function say(message) {
    if (announcer && announcer.textContent !== message) announcer.textContent = message;
  }
  function toast(message) {
    if (!refs.toast) return;
    refs.toast.textContent = message; refs.toast.hidden = !message;
    window.clearTimeout(toastTimer);
    if (message) toastTimer = window.setTimeout(function () { refs.toast.hidden = true; }, 5500);
  }
  function sound(name, category) {
    if (!audioUnlocked || !visible || !prefs.sound.all || !prefs.sound[category || "effects"] || typeof window.Audio !== "function") return;
    try {
      var audio = audioPool[name];
      if (!audio) audio = audioPool[name] = new window.Audio(asset(audioPath("table/audio/" + name)));
      audio.volume = category === "voices" ? .55 : .35; audio.currentTime = 0;
      var result = audio.play(); if (result && result.catch) result.catch(function () {});
    } catch (_) {}
  }
  function audioPath(path) {
    var fallbacks = window.KammelnaCatalog && window.KammelnaCatalog.audioFallbacks;
    var fallback = fallbacks && fallbacks[path];
    if (typeof fallback !== "string") return path;
    if (oggSupported === null) {
      try { var probe = new window.Audio(); oggSupported = typeof probe.canPlayType === "function" && !!probe.canPlayType('audio/ogg; codecs="vorbis"'); }
      catch (_) { oggSupported = false; }
    }
    return oggSupported ? path : fallback;
  }
  function cancelVoice() {
    voiceQueue = []; window.clearTimeout(voiceTimer); voiceTimer = null;
    if (activeVoice) { activeVoice.onended = null; activeVoice.onerror = null; try { activeVoice.pause(); } catch (_) {} }
    activeVoice = null;
  }
  function playNextVoice() {
    if (activeVoice || !voiceQueue.length) return;
    if (!audioUnlocked || !visible || suspended || !prefs.sound.all || !prefs.sound.voices || typeof window.Audio !== "function") { voiceQueue = []; return; }
    var path = voiceQueue.shift(), audio;
    try {
      audio = audioPool["voice:" + path];
      if (!audio) audio = audioPool["voice:" + path] = new window.Audio(asset(audioPath(path)));
      activeVoice = audio; audio.volume = .65; audio.currentTime = 0;
      var finish = function () {
        if (activeVoice !== audio) return;
        audio.onended = null; audio.onerror = null; window.clearTimeout(voiceTimer); voiceTimer = null;
        activeVoice = null; playNextVoice();
      };
      audio.onended = finish; audio.onerror = finish;
      // A failed/stalled media request must not block subsequent announcements.
      voiceTimer = window.setTimeout(function () { try { audio.pause(); } catch (_) {} finish(); }, 12000);
      var result = audio.play(); if (result && result.catch) result.catch(finish);
    } catch (_) { activeVoice = null; playNextVoice(); }
  }
  function voicePublicEvents() {
    var actors = window.KammelnaCatalog && window.KammelnaCatalog.voiceActors;
    var paths = [], seen = new Set();
    list(game.log).filter(function (event) { return event && event.id > lastVoiceVersion && event.id <= game.version; }).forEach(function (event) {
      voiceCueNames(event).forEach(function (cue, index) {
        var key = event.id + ":" + event.seat + ":" + cue + ":" + index;
        if (seen.has(key)) return; seen.add(key);
        var path = resolveVoiceCue(actors, prefs.sound.voice, cue, event.id);
        if (path) paths.push(path);
      });
    });
    if (!audioUnlocked || !visible || suspended || !prefs.sound.all || !prefs.sound.voices) return;
    voiceQueue = voiceQueue.concat(paths).slice(-4); playNextVoice();
  }
  function syncMusic() {
    if (!audioUnlocked || typeof window.Audio !== "function") return;
    if (!music && prefs.sound.all && prefs.sound.music && visible) {
      try { music = new window.Audio(asset("table/audio/main-theme.wav")); music.loop = true; music.volume = .1; } catch (_) {}
    }
    if (!music) return;
    if (prefs.sound.all && prefs.sound.music && visible && !suspended) {
      var result = music.play(); if (result && result.catch) result.catch(function () {});
    } else music.pause();
  }
  function stopAudio() { cancelVoice(); Object.keys(audioPool).forEach(function (key) { try { audioPool[key].pause(); } catch (_) {} }); if (music) music.pause(); }

  function hasSave() {
    var currentEngine = engine || window.KammelnaBaloot;
    var saved = currentEngine && readPractice(load(SAVE_KEY), currentEngine.fingerprint);
    return !!(saved && saved.game.winner === -1);
  }
  function savePractice() {
    if (mode !== "practice" || !localGame) return false;
    var saved = store(SAVE_KEY, JSON.stringify({ schema: 1, kind: "practice", engine: engine.fingerprint,
      id: practiceId, savedAt: Date.now(), startedAt: practiceStartedAt, playerName: prefs.playerName,
      handOrder: manualHandKey === "practice:" + practiceId + ":" + localGame.handNumber ? orderedHand(localGame.hands[0], manualOrder) : [], game: localGame }));
    if (!saved && !saveFailed) toast("حفظ المتصفح متوقف. تبقى الجلسة متاحة حتى إغلاق الصفحة.");
    saveFailed = !saved;
    if (typeof options.onSave === "function") options.onSave(saved && localGame.winner === -1);
    return saved;
  }
  function getArchive() {
    try {
      var entries = JSON.parse(load(ARCHIVE_KEY) || "[]");
      return Array.isArray(entries) ? entries.filter(function (entry) { return entry && typeof entry.id === "string" && scorePair(entry.score) && Array.isArray(entry.rounds); }).slice(0, 40) : [];
    } catch (_) { return []; }
  }
  function archiveCompleted() {
    if (!game || game.winner < 0) return;
    var id = mode === "practice" ? practiceId : room && room.matchId;
    if (!id || lastArchivedMatch === id) return;
    lastArchivedMatch = id;
    var entries = getArchive();
    var entry = { id: id, kind: mode, name: mode === "practice" ? "تدريب بلوت" : boundedName(room.name, "جلسة بلوت"),
      completedAt: Date.now(), startedAt: mode === "practice" ? practiceStartedAt : null,
      score: game.score.slice(), ownTeam: ownTeam(), won: game.winner === ownTeam(), rounds: clone(list(game.history)),
      players: players.map(function (player) { return { name: boundedName(player.name), bot: player.bot === true }; }),
      ranked: mode === "online" && room.rankingEligible === true };
    if (!entries.some(function (item) { return item.id === id; })) {
      store(ARCHIVE_KEY, JSON.stringify([entry].concat(entries).slice(0, 40)));
      if (typeof options.onComplete === "function") options.onComplete(clone(entry));
    }
  }

  function mount(configuration) {
    options = Object.assign({}, options, configuration || {}); engine = window.KammelnaBaloot;
    if (root) return api;
    root = el("section", "kt-root"); root.id = "kammelna-table"; root.lang = "ar"; root.dir = "rtl"; root.hidden = true; root.tabIndex = -1;
    root.setAttribute("aria-label", "طاولة بلوت");
    stage = el("div", "kt-stage"); board = el("div", "kt-board");
    refs.background = el("picture", "kt-background"); refs.landscape = el("source"); refs.landscape.media = "(min-aspect-ratio: 1/1)";
    refs.wallpaper = img(asset("wallpapers/classic-phone.png"), "", ""); refs.background.append(refs.landscape, refs.wallpaper);
    refs.veil = el("div", "kt-table-veil");
    var header = el("header", "kt-header");
    var home = button("الرئيسية", "home", "kt-home", "icon-home.png");
    refs.mode = el("span", "kt-mode", "تدريب بلوت");
    var controls = el("div", "kt-header-controls");
    controls.append(button("النتيجة", "scores", "kt-icon-button"), button("مساعدة", "help", "kt-icon-button"), button("إعدادات", "settings", "kt-icon-button", "icon-settings.png"));
    header.append(home, refs.mode, controls);
    refs.score = button("", "scores", "kt-score"); refs.score.replaceChildren();
    refs.ours = el("strong", "kt-score-value", "0"); refs.theirs = el("strong", "kt-score-value", "0");
    var us = el("span", "kt-score-side"), them = el("span", "kt-score-side");
    us.append(el("small", "", "لنا"), refs.ours); them.append(el("small", "", "لهم"), refs.theirs);
    refs.handNumber = el("span", "kt-hand-number"); refs.score.append(us, refs.handNumber, them);
    refs.contract = el("div", "kt-contract");
    refs.seats = [];
    for (var i = 0; i < 4; i++) {
      var place = el("section", "kt-seat kt-seat-" + i); place.dataset.position = String(i);
      var portrait = el("div", "kt-portrait"); portrait.append(img(asset("avatar-default.png"), "kt-avatar"), img(asset("table/ui/avatar-frame.png"), "kt-avatar-frame"));
      var dealer = img(asset("table/ui/dealer.png"), "kt-dealer", "الموزّع"); dealer.hidden = true;
      var name = el("div", "kt-player-name"), count = el("span", "kt-card-count"), state = el("small", "kt-player-state"), bubble = el("div", "kt-bubble"); bubble.hidden = true;
      var backs = el("div", "kt-seat-cards");
      portrait.appendChild(dealer); place.append(portrait, name, state, count, backs, bubble); refs.seats.push({ root: place, avatar: portrait.querySelector(".kt-avatar"), dealer: dealer, name: name, count: count, state: state, backs: backs, bubble: bubble }); board.appendChild(place);
    }
    refs.center = el("div", "kt-center"); refs.trick = el("div", "kt-trick"); refs.upcard = el("div", "kt-upcard");
    refs.center.append(refs.upcard, refs.trick); board.appendChild(refs.center);
    refs.turn = el("p", "kt-turn-message"); refs.turn.setAttribute("role", "status");
    refs.clock = el("span", "kt-clock"); refs.clock.setAttribute("aria-label", "الوقت المتبقي للدور");
    refs.turn.appendChild(refs.clock);
    refs.actions = el("div", "kt-actions"); refs.actions.setAttribute("aria-label", "خيارات الدور");
    refs.hand = el("div", "kt-hand"); refs.hand.setAttribute("aria-label", "أوراقك");
    refs.handHint = el("p", "kt-hand-hint");
    refs.confirm = el("div", "kt-confirm-card"); refs.confirm.hidden = true;
    refs.confirmLabel = el("span", ""); refs.confirm.append(refs.confirmLabel, button("العب الورقة", "confirm-card", "kt-primary"), button("إلغاء", "cancel-card", "kt-small"));
    refs.chat = button("دردشة", "chat", "kt-chat", "icon-chat.png");
    refs.sound = button("الصوت", "mute", "kt-sound", "icon-sound.png");
    refs.tableControls = el("nav", "kt-table-controls"); refs.tableControls.setAttribute("aria-label", "أدوات الطاولة");
    refs.tableControls.append(refs.chat, refs.sound, button("النتيجة", "scores", "kt-small"), button("إعدادات", "settings", "kt-small", "icon-settings.png"));
    refs.toast = el("p", "kt-toast"); refs.toast.hidden = true; refs.toast.setAttribute("role", "status");
    refs.round = el("section", "kt-round-result"); refs.round.hidden = true; refs.round.setAttribute("aria-label", "نتيجة التوزيعة");
    refs.resultLayer = el("div", "kt-result-layer"); refs.resultLayer.hidden = true; refs.resultLayer.appendChild(refs.round);
    board.append(refs.score, refs.contract, refs.turn, refs.actions, refs.hand, refs.handHint, refs.confirm, refs.tableControls);
    var sidebar = el("aside", "kt-sidebar"); sidebar.setAttribute("aria-label", "لوحة الجلسة");
    var sideControls = el("div", "kt-side-controls");
    sideControls.append(button("الرئيسية", "home", "kt-small kt-home", "icon-home.png"), button("مساعدة", "help", "kt-small"), button("الصوت", "mute", "kt-small", "icon-sound.png"), button("إعدادات", "settings", "kt-small", "icon-settings.png"));
    refs.sideMode = el("div", "kt-side-mode"); refs.sideRound = el("span", "kt-side-round");
    var sideScore = button("", "scores", "kt-side-score"); sideScore.replaceChildren();
    refs.sideOurs = el("strong", "", "0"); refs.sideTheirs = el("strong", "", "0");
    var sideUs = el("span"), sideThem = el("span"); sideUs.append(el("small", "", "لنا"), refs.sideOurs); sideThem.append(el("small", "", "لهم"), refs.sideTheirs);
    sideScore.append(sideUs, sideThem);
    refs.sideContract = el("p", "kt-side-contract"); refs.sideStatus = el("p", "kt-side-status");
    refs.sideStatusText = el("span"); refs.sideClock = el("span", "kt-clock kt-side-clock");
    refs.sideClock.setAttribute("aria-label", "الوقت المتبقي للدور"); refs.sideClock.hidden = true;
    refs.sideStatus.append(refs.sideStatusText, refs.sideClock);
    refs.sideLog = el("div", "kt-side-log"); refs.sideLog.setAttribute("aria-label", "أحداث الجلسة");
    refs.sideChat = button("مساعدة اللعب", "chat", "kt-side-chat", "icon-chat.png");
    sidebar.append(sideControls, refs.sideMode, refs.sideRound, sideScore, refs.sideContract, refs.sideStatus, refs.sideLog, refs.sideChat);
    announcer = el("div", "kt-sr-only"); announcer.setAttribute("role", "status"); announcer.setAttribute("aria-live", "polite");
    modal = el("div", "kt-modal-layer"); modal.hidden = true;
    stage.append(refs.background, refs.veil, header, sidebar, board, refs.resultLayer, refs.toast, announcer, modal); root.appendChild(stage); document.body.appendChild(root);
    root.addEventListener("pointerdown", function () { audioUnlocked = true; syncMusic(); }, { passive: true });
    window.addEventListener("pointerdown", function () { audioUnlocked = true; syncMusic(); }, { once: true, passive: true });
    root.addEventListener("click", function (event) {
      var node = event.target.closest("[data-kt-action]");
      if (node && root.contains(node) && !node.disabled) dispatch(node.dataset.ktAction, node);
    });
    root.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", function () {
      suspended = document.hidden;
      if (suspended) { clearBot(); savePractice(); stopAudio(); }
      else { scheduleBot(); syncMusic(); }
    });
    window.addEventListener("pagehide", savePractice);
    clockTimer = window.setInterval(updateClock, 500);
    applyPreferences(); return api;
  }

  function applyPreferences() {
    if (!root) return;
    var wall = prefs.wallpaper || {};
    refs.wallpaper.src = safeImage(wall.portraitUrl, asset("wallpapers/classic-phone.png"));
    refs.landscape.srcset = safeImage(wall.landscapeUrl, asset("wallpapers/classic-tablet.png"));
    root.classList.toggle("kt-reduced-motion", !motionAllowed());
    root.classList.toggle("kt-muted", !prefs.sound.all);
    root.classList.toggle("kt-highlight-legal", prefs.play.highlightLegal);
    root.classList.toggle("kt-stagger-suits", prefs.play.staggerSuits);
    root.classList.toggle("kt-emphasize-turn", prefs.play.emphasizeTurn);
    refs.sound.setAttribute("aria-pressed", String(prefs.sound.all)); refs.sound.title = prefs.sound.all ? "كتم الصوت" : "تشغيل الصوت";
    syncMusic();
    if (visible && game) render(false);
  }
  function setPreferences(value) {
    value = value || {};
    var oldVoice = prefs.sound.voice;
    ["wallpaper", "cardBackUrl", "avatarUrl"].forEach(function (key) { if (Object.prototype.hasOwnProperty.call(value, key)) prefs[key] = value[key]; });
    if (value.playerName) prefs.playerName = boundedName(value.playerName, "لاعب ضيف");
    if (value.sound) ["all", "effects", "voices", "music"].forEach(function (key) { if (typeof value.sound[key] === "boolean") prefs.sound[key] = value.sound[key]; });
    if (value.sound && typeof value.sound.voice === "string") prefs.sound.voice = value.sound.voice.slice(0, 64);
    if (value.play) {
      ["confirm", "sort", "reducedMotion", "hints", "highlightLegal", "haptics", "staggerSuits", "emphasizeTurn"].forEach(function (key) { if (typeof value.play[key] === "boolean") prefs.play[key] = value.play[key]; });
      if (["slow", "normal", "fast"].indexOf(value.play.speed) >= 0) prefs.play.speed = value.play.speed;
    }
    if (mode === "practice" && players[0]) players[0].name = prefs.playerName;
    if (!prefs.sound.all) stopAudio();
    else if (!prefs.sound.voices || oldVoice !== prefs.sound.voice) cancelVoice();
    applyPreferences(); return clone(prefs);
  }

  function startPractice(configuration) {
    configuration = configuration || {}; if (!root) mount(options); if (!engine) return false;
    var saved = configuration.resume ? readPractice(load(SAVE_KEY), engine.fingerprint) : null;
    if (configuration.resume && (!saved || saved.game.winner !== -1)) return false;
    closeModal(); clearBot(); pending = false; mode = "practice"; room = null; localSeat = 0;
    prefs.playerName = boundedName(configuration.playerName || prefs.playerName, "لاعب ضيف");
    players = [{ id: "local", name: prefs.playerName, bot: false }, { id: "bot-1", name: "فيصل", bot: true }, { id: "bot-2", name: "أحمد", bot: true }, { id: "bot-3", name: "ماجد", bot: true }];
    localGame = saved ? saved.game : engine.newGame();
    practiceId = saved ? saved.id : "practice-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
    practiceStartedAt = saved ? saved.startedAt || saved.savedAt : Date.now();
    selectedCard = ""; finishedShown = ""; lastVersion = -1; lastVoiceVersion = -1; cancelVoice(); lastPhase = ""; lastTurn = -1; lastTrickKey = ""; displayedTrick = null;
    game = engine.publicGame(localGame, localSeat);
    manualOrder = saved && cards(saved.handOrder, 8) ? orderedHand(game.hand, saved.handOrder) : [];
    manualHandKey = "practice:" + practiceId + ":" + game.handNumber;
    show(); refreshPractice(); savePractice();
    if (!saved && load("kammelna.table.help-seen.v1") !== "1") toast("اختر الشراء أو «بس». الأوراق المضيئة هي المتاحة للعب. المساعدة أعلى الطاولة.");
    return true;
  }

  function refreshPractice() {
    if (!localGame || mode !== "practice") return;
    game = engine.publicGame(localGame, localSeat); render(true); archiveCompleted(); scheduleBot();
  }
  function showOnline(value, playerId, configuration) {
    if (!validRoom(value, playerId)) return false;
    if (!root) mount(options);
    var same = mode === "online" && room && room.code === value.code && room.matchId === value.matchId;
    if (same && game && value.game.version < game.version) return false;
    if (mode === "practice") savePractice();
    clearBot();
    if (!same) { lastVersion = -1; lastVoiceVersion = -1; cancelVoice(); lastPhase = ""; lastTurn = -1; lastTrickKey = ""; finishedShown = ""; selectedCard = ""; displayedTrick = null; manualOrder = []; manualHandKey = ""; pending = false; closeModal(); }
    mode = "online"; room = clone(value); localSeat = room.seat; players = room.players.map(function (player) { return Object.assign({}, player, { name: boundedName(player.name) }); });
    game = room.game;
    if (Number.isFinite(value.serverTime) && value.serverTime > 0) { serverAt = value.serverTime; serverObservedAt = performance.now(); }
    // Background polls may refresh a table hidden underneath settings/chat.
    // show:false never activates it, and also leaves an already visible table
    // visible. Omitting the option preserves the original entry behavior.
    if (!visible && (!configuration || configuration.show !== false)) show();
    render(true); archiveCompleted(); return true;
  }
  function show() {
    if (!root) mount(options); visible = true; root.hidden = false; suspended = document.hidden;
    applyPreferences(); if (game) render(false); scheduleBot(); syncMusic(); return true;
  }
  function hide() {
    visible = false; clearBot(); window.clearTimeout(trickTimer); displayedTrick = null; savePractice(); stopAudio();
    if (root) root.hidden = true; return true;
  }
  function clearBot() { window.clearTimeout(botTimer); botTimer = null; }
  function scheduleBot() {
    clearBot();
    if (!visible || suspended || dialogOpen || mode !== "practice" || !localGame || localGame.winner >= 0 || localGame.phase === "roundEnd" || localGame.turn === localSeat) return;
    var version = localGame.version;
    botTimer = window.setTimeout(function () {
      botTimer = null;
      if (!visible || suspended || dialogOpen || mode !== "practice" || !localGame || localGame.version !== version || localGame.turn === localSeat) return;
      var action = engine.chooseBotAction(localGame, localGame.turn);
      if (!action) { toast("تعذر اختيار الحركة. يمكنك العودة للرئيسية ثم المتابعة."); return; }
      try { engine.play(localGame, localGame.turn, action.id); savePractice(); refreshPractice(); }
      catch (_) { toast("تعذر تنفيذ الحركة. أعد فتح الجلسة المحفوظة."); }
    }, displayedTrick ? Math.max(1100, speedMs()) : speedMs());
  }

  function backUrl() { return safeImage(prefs.cardBackUrl, asset("table/cards/back.png")); }
  function frontUrl(card) { return asset("table/cards/" + (CARD_PATTERN.test(card) ? card : "back") + ".png"); }
  function contractLabel(value) {
    if (!value) return "الشراء";
    var label = value.mode === "sun" ? value.ashkal ? "أشكل · صن" : "صن" : "حكم " + (SUITS[value.suit] || "");
    if (value.multiplier > 1) label += " · " + ({ 2: "دبل", 3: "ثري", 4: "فور", 5: "قهوة" }[value.multiplier] || "");
    if (value.closed) label += " مقفل";
    return label;
  }
  function renderSeats() {
    var active = game.winner < 0 && game.phase !== "roundEnd";
    for (var i = 0; i < 4; i++) {
      var index = (i + localSeat) % 4, data = refs.seats[i], player = person(index), own = index === localSeat;
      data.root.classList.toggle("kt-seat-active", active && game.turn === index);
      data.root.classList.toggle("kt-seat-partner", index % 2 === ownTeam());
      data.avatar.src = own ? safeImage(prefs.avatarUrl, asset("avatar-default.png")) : asset("avatar-default.png");
      data.name.textContent = player.name;
      data.state.textContent = own ? "أنت" : player.bot ? (i === 2 ? "شريكك · آلي" : "لاعب آلي") : i === 2 ? "شريكك" : "منافس";
      data.dealer.hidden = game.dealer !== index;
      data.count.textContent = (list(game.counts)[index] || 0) + " أوراق"; data.count.hidden = own;
      data.root.setAttribute("aria-label", player.name + (game.turn === index ? "، دوره الآن" : "") + (game.dealer === index ? "، الموزّع" : ""));
      var count = Math.min(8, list(game.counts)[index] || 0), key = own ? "" : count + ":" + backUrl();
      if (data.backs.dataset.key !== key) {
        data.backs.dataset.key = key; data.backs.replaceChildren();
        if (!own) for (var n = 0; n < count; n++) {
          var back = img(backUrl(), "kt-opponent-card"); back.style.setProperty("--i", n); back.style.setProperty("--n", count); data.backs.appendChild(back);
        }
      }
      var recent = list(game.log).slice().reverse().find(function (event) { return event.seat === index && ["bid", "challenge", "meld", "baloot", "eika"].indexOf(event.type) >= 0 && event.text; });
      var recentEnough = recent && game.version - recent.id < 8;
      data.bubble.hidden = !recentEnough; data.bubble.textContent = recentEnough ? recent.text : "";
    }
  }
  function renderCenter(changed) {
    refs.upcard.hidden = !(game.phase === "bidding" || game.phase === "challenge");
    if (!refs.upcard.hidden) {
      var upKey = game.upcard + ":" + backUrl();
      if (refs.upcard.dataset.key !== upKey) {
        refs.upcard.dataset.key = upKey; refs.upcard.replaceChildren();
        refs.upcard.append(img(backUrl(), "kt-deck-back kt-deck-back-2"), img(backUrl(), "kt-deck-back"), img(frontUrl(game.upcard), "kt-upcard-face", cardName(game.upcard)), el("span", "kt-upcard-label", "ورقة الشراء"));
      }
    }
    var trickKey = game.handNumber + ":" + (game.lastTrick ? game.lastTrick.number : "");
    if (changed && game.lastTrick && trickKey !== lastTrickKey && !game.trick.length && game.phase === "playing") {
      displayedTrick = game.lastTrick; lastTrickKey = trickKey;
      window.clearTimeout(trickTimer);
      trickTimer = window.setTimeout(function () { displayedTrick = null; if (visible && game) renderCenter(false); }, 950);
    }
    if (game.trick.length || game.phase !== "playing") displayedTrick = null;
    var trick = displayedTrick ? displayedTrick.cards : game.trick;
    refs.trick.classList.toggle("kt-trick-collected", !!displayedTrick);
    var key = JSON.stringify([trick, displayedTrick && displayedTrick.winner]);
    if (refs.trick.dataset.key !== key) {
      refs.trick.dataset.key = key; refs.trick.replaceChildren();
      list(trick).forEach(function (entry) {
        var card = img(frontUrl(entry.card), "kt-played-card kt-played-" + relativeSeat(entry.seat), cardName(entry.card) + " · " + person(entry.seat).name);
        refs.trick.appendChild(card);
      });
      if (displayedTrick) refs.trick.appendChild(el("span", "kt-trick-winner", "الأكلة لـ " + person(displayedTrick.winner).name));
    }
  }
  function handForDisplay() {
    if (!game) return [];
    if (prefs.play.sort !== false) return sortedHand(game.hand, true);
    var key = mode + ":" + (mode === "practice" ? practiceId : room && room.matchId) + ":" + game.handNumber;
    if (key !== manualHandKey) { manualOrder = []; manualHandKey = key; }
    manualOrder = orderedHand(game.hand, manualOrder);
    return manualOrder.slice();
  }
  function renderHand() {
    var hand = handForDisplay(), actions = list(game.actions);
    var key = JSON.stringify([hand, actions.map(function (action) { return action.id; }), selectedCard, pending, prefs.play.confirm]);
    if (refs.hand.dataset.key !== key) {
      refs.hand.dataset.key = key;
      var focused = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.card;
      refs.hand.replaceChildren(); refs.hand.style.setProperty("--count", hand.length || 1);
      hand.forEach(function (card, index) {
        var action = legalCardAction(game, card, false), node = el("button", "kt-hand-card");
        node.type = "button"; node.dataset.ktAction = "card"; node.dataset.card = card;
        node.classList.toggle("kt-card-legal", !!action && !pending); node.classList.toggle("kt-card-selected", card === selectedCard);
        node.disabled = !action || pending; node.setAttribute("aria-label", cardName(card) + (action ? "، متاح للعب" : ""));
        node.setAttribute("aria-pressed", String(card === selectedCard)); node.style.setProperty("--i", index);
        node.style.setProperty("--suit-offset", "cdhs".indexOf(card[0]) * -5 + "px");
        node.appendChild(img(frontUrl(card), "", cardName(card)));
        var shortcut = el("span", "kt-card-shortcut", index + 1); shortcut.setAttribute("aria-hidden", "true"); node.appendChild(shortcut);
        refs.hand.appendChild(node);
      });
      if (focused) {
        var restored = Array.prototype.find.call(refs.hand.children, function (node) { return node.dataset.card === focused && !node.disabled; });
        if (restored) restored.focus({ preventScroll: true });
      }
    }
    refs.handHint.textContent = game.phase === "playing" && game.turn === localSeat ? (prefs.play.confirm ? "اختر ورقة ثم أكّد اللعب" : "اضغط على ورقة مضيئة للعبها") : "شريكك يجلس أمامك";
    refs.handHint.hidden = !prefs.play.hints || game.phase === "roundEnd";
    refs.confirm.hidden = !selectedCard || !legalCardAction(game, selectedCard, chosenEika) || pending;
    if (!refs.confirm.hidden) refs.confirmLabel.textContent = cardName(selectedCard) + (chosenEika ? " · إيكة" : "");
  }
  function renderActions() {
    refs.actions.replaceChildren();
    refs.tableControls.hidden = game.phase === "roundEnd" || game.winner >= 0 || !refs.confirm.hidden;
    if (refs.tableControls.hidden) return;
    list(game.actions).filter(function (action) { return action.kind !== "card" && action.kind !== "eika"; }).forEach(function (action) {
      var node = button(action.label, "move", (action.kind === "pass" || action.kind === "accept" ? "" : "kt-primary") + " kt-bid-action");
      node.dataset.actionId = action.id; node.disabled = pending; refs.actions.appendChild(node);
    });
    list(game.actions).filter(function (action) { return action.kind === "eika"; }).forEach(function (action) {
      var node = button("إيكة · " + cardName(action.card), "eika", "kt-small"); node.dataset.card = action.card; node.disabled = pending; refs.actions.appendChild(node);
    });
    if (pending) refs.actions.appendChild(el("span", "kt-pending", "جارٍ تنفيذ الحركة…"));
    if (prefs.play.sort === false && list(game.hand).length > 1) refs.actions.appendChild(button("ترتيب الورق", "order-hand", "kt-small kt-order-button"));
    refs.tableControls.hidden = refs.actions.childElementCount > 0;
  }
  function phaseText() {
    if (game.winner >= 0) return game.winner === ownTeam() ? "فاز فريقك بالمباراة!" : "انتهت المباراة · حظاً أوفر";
    if (game.phase === "roundEnd") return "انتهت التوزيعة";
    if (pending) return "جارٍ تنفيذ الحركة…";
    var yours = game.turn === localSeat;
    if (game.phase === "bidding") return yours ? (game.bidRound === 2 ? "دورك في الشراء الثاني" : "دورك في الشراء") : "الشراء عند " + person(game.turn).name;
    if (game.phase === "challenge") return yours ? "اختر التدبيل أو نلعب" : "القرار عند " + person(game.turn).name;
    return yours ? "دورك · اختر ورقة مضيئة" : "دور " + person(game.turn).name;
  }
  function renderRound() {
    var showResult = game.phase === "roundEnd";
    refs.round.hidden = !showResult;
    refs.resultLayer.hidden = !showResult;
    if (!showResult) return;
    var result = game.result || {}, key = JSON.stringify([mode, mode === "practice" ? practiceId : room && room.matchId,
      game.version, pending, localSeat, prefs.avatarUrl, players.map(function (player) { return player.name; })]);
    if (refs.round.dataset.key === key) return; refs.round.dataset.key = key; refs.round.replaceChildren();
    var won = game.winner >= 0, title = won ? game.winner === ownTeam() ? "مبروك الفوز!" : "خسرت القهوة" : "نتيجة التوزيعة " + game.handNumber;
    var winningTeam = won ? game.winner : result.wins;
    refs.round.dataset.outcome = winningTeam === ownTeam() ? "win" : winningTeam === 1 - ownTeam() ? "loss" : "draw";
    refs.round.dataset.finished = String(won);
    refs.resultLayer.dataset.finished = String(won);
    refs.round.setAttribute("aria-label", won ? "نتيجة المباراة" : "نتيجة التوزيعة");
    var banner = el("header", "kt-result-banner"); banner.appendChild(el("h2", "kt-result-heading", title));
    if (won) {
      var bannerScores = el("div", "kt-result-banner-scores");
      bannerScores.append(el("strong", "", game.score[ownTeam()]), el("small", "", "النتيجة"), el("strong", "", game.score[1 - ownTeam()]));
      banner.appendChild(bannerScores);
    }
    refs.round.append(banner, el("p", "kt-result-reason", result.reason || "انتهت التوزيعة"));
    if (won) {
      var teams = el("div", "kt-result-teams");
      [ownTeam(), 1 - ownTeam()].forEach(function (team) {
        var panel = el("section", "kt-result-team" + (team === game.winner ? " kt-result-team-winner" : ""));
        panel.dataset.team = team === ownTeam() ? "us" : "them";
        panel.setAttribute("aria-label", (team === ownTeam() ? "فريقك" : "الفريق الآخر") + (team === game.winner ? "، الفائز" : ""));
        panel.appendChild(el("h3", "kt-result-team-title", team === ownTeam() ? "فريقك" : "الفريق الآخر"));
        var members = el("div", "kt-result-team-players");
        for (var seat = team; seat < 4; seat += 2) {
          var member = el("div", "kt-result-player");
          member.append(img(seat === localSeat ? safeImage(prefs.avatarUrl, asset("avatar-default.png")) : asset("avatar-default.png"), "kt-result-avatar"), el("span", "", person(seat).name));
          members.appendChild(member);
        }
        panel.append(members, el("strong", "kt-result-team-score", game.score[team]));
        teams.appendChild(panel);
      });
      refs.round.appendChild(teams);
    }
    var rows = el("div", "kt-result-scores");
    rows.append(el("div", "", "لنا  " + (list(result.points)[ownTeam()] || 0)), el("div", "", "لهم  " + (list(result.points)[1 - ownTeam()] || 0)));
    refs.round.append(rows, el("p", "kt-result-total", "المجموع  " + game.score[ownTeam()] + " — " + game.score[1 - ownTeam()]));
    var actions = el("div", "kt-result-actions");
    if (won) { if (mode === "practice") actions.appendChild(button("العب من جديد", "new-practice", "kt-primary")); actions.appendChild(button("الرئيسية", "home")); }
    else if (mode === "practice") actions.appendChild(button("التوزيعة التالية", "next-practice", "kt-primary"));
    else {
      var next = list(game.actions).find(function (action) { return action.kind === "next"; });
      if (next) { var node = button("التوزيعة التالية", "move", "kt-primary"); node.dataset.actionId = next.id; node.disabled = pending; actions.appendChild(node); }
      else actions.appendChild(el("p", "", "بانتظار " + person(game.turn).name + " للتوزيعة التالية"));
    }
    actions.appendChild(button("التفاصيل", "scores", "kt-small")); refs.round.appendChild(actions);
    if (won && finishedShown !== (mode === "practice" ? practiceId : room.matchId)) {
      finishedShown = mode === "practice" ? practiceId : room.matchId;
      sound(game.winner === ownTeam() ? "win-game.wav" : "lose-game.wav", "effects");
    }
  }
  function render(allowEffects) {
    if (!root || !game || !visible) return;
    var changed = lastVersion !== game.version;
    root.dataset.mode = mode; root.dataset.phase = game.phase; root.dataset.version = String(game.version); root.dataset.turn = String(game.turn);
    root.classList.toggle("kt-my-turn", game.turn === localSeat && game.winner < 0 && game.phase !== "roundEnd");
    refs.mode.textContent = mode === "practice" ? "تدريب بلوت · بلا إنترنت" : (room.name || "جلسة بلوت");
    refs.ours.textContent = String(game.score[ownTeam()]); refs.theirs.textContent = String(game.score[1 - ownTeam()]);
    refs.handNumber.textContent = "توزيعة " + game.handNumber + "\n" + (game.target || 152);
    refs.score.setAttribute("aria-label", "النتيجة لنا " + game.score[ownTeam()] + " لهم " + game.score[1 - ownTeam()] + "، عرض التفاصيل");
    refs.contract.textContent = contractLabel(game.contract) + (game.contract ? " · " + person(game.contract.buyer).name : " · " + (game.bidRound === 2 ? "الثاني" : "الأول"));
    refs.sideMode.textContent = mode === "practice" ? "تدريب محلي · ثلاثة لاعبين آليين" : "جلسة " + room.code + " · " + (room.rankingEligible ? "مصنفة" : "ودية");
    refs.sideRound.textContent = "التوزيعة " + game.handNumber + " · الهدف " + (game.target || 152);
    refs.sideOurs.textContent = String(game.score[ownTeam()]); refs.sideTheirs.textContent = String(game.score[1 - ownTeam()]);
    refs.sideContract.textContent = refs.contract.textContent;
    refs.chat.querySelector("span").textContent = mode === "online" ? "دردشة" : "مساعدة";
    refs.sideChat.querySelector("span").textContent = mode === "online" ? "اكتب رسالة للجلسة…" : "كيف ألعب؟";
    var log = mode === "online" && list(room.chat).length ? room.chat.slice(-16).map(function (message) { return { name: boundedName(message.name), text: String(message.text || "").slice(0, 200) }; }) : list(game.log).filter(function (event) { return event.text; }).slice(-14).map(function (event) { return { name: event.seat >= 0 ? person(event.seat).name : "", text: event.text }; });
    var logKey = JSON.stringify(log);
    if (refs.sideLog.dataset.key !== logKey) {
      refs.sideLog.dataset.key = logKey; refs.sideLog.replaceChildren();
      log.forEach(function (entry) { var row = el("p", "kt-side-event"); if (entry.name) row.appendChild(el("strong", "", entry.name + " · ")); row.appendChild(el("span", "", entry.text)); refs.sideLog.appendChild(row); });
      refs.sideLog.scrollTop = refs.sideLog.scrollHeight;
    }
    if (selectedCard && !legalCardAction(game, selectedCard, chosenEika)) selectedCard = "";
    renderSeats(); renderCenter(changed); renderHand(); renderActions(); renderRound();
    var message = phaseText();
    refs.sideStatusText.textContent = message;
    if (!refs.turn.firstChild || refs.turn.firstChild.nodeType !== 3) refs.turn.insertBefore(document.createTextNode(""), refs.turn.firstChild);
    refs.turn.firstChild.nodeValue = message + " "; updateClock(); say(message);
    if (changed && allowEffects && lastVersion >= 0) {
      voicePublicEvents();
      if (game.event && ["card", "eika", "baloot"].indexOf(game.event.type) >= 0) sound("card" + (game.version % 6 + 1) + ".ogg", "effects");
      if (game.turn === localSeat && game.turn !== lastTurn && game.phase !== "roundEnd") sound("your-turn.ogg", "voices");
      if (game.turn === localSeat && game.turn !== lastTurn && game.phase !== "roundEnd" && prefs.play.haptics && window.navigator && typeof window.navigator.vibrate === "function") {
        try { window.navigator.vibrate(25); } catch (_) {}
      }
      if (game.phase === "roundEnd" && lastPhase !== "roundEnd" && game.winner < 0) sound(game.result && game.result.wins === ownTeam() ? "win-round.wav" : "lose-round.wav", "effects");
    }
    lastVersion = game.version; lastVoiceVersion = game.version; lastPhase = game.phase; lastTurn = game.turn;
  }
  function updateClock() {
    if (!refs.clock) return;
    refs.clock.hidden = refs.sideClock.hidden = mode !== "online" || !room || !room.turnDeadline || !serverAt || !game || game.winner >= 0;
    var remaining = refs.clock.hidden ? 0 : Math.max(0, room.turnDeadline - (serverAt + performance.now() - serverObservedAt));
    refs.seats.forEach(function (seat, position) {
      var timed = !refs.clock.hidden && game.phase !== "roundEnd" && relativeSeat(game.turn) === position;
      seat.root.classList.toggle("kt-timed-turn", timed);
      // Match the service's actual 60-second turn; practice has no deadline.
      seat.root.style.setProperty("--kt-turn-progress", timed ? String(Math.min(1, remaining / 60000)) : "1");
      seat.root.classList.toggle("kt-turn-urgent", timed && remaining <= 10000);
    });
    if (refs.clock.hidden) return;
    var left = Math.ceil(remaining / 1000);
    [refs.clock, refs.sideClock].forEach(function (clock) { clock.textContent = left + " ث"; clock.classList.toggle("kt-clock-urgent", left <= 10); });
  }

  function execute(actionId) {
    if (pending || !game || !visible || dialogOpen) return false;
    var action = list(game.actions).find(function (item) { return item.id === actionId; });
    if (!action) { toast("تغيّر الدور. اختر من الخيارات المتاحة الآن."); return false; }
    selectedCard = ""; audioUnlocked = true;
    if (mode === "practice") {
      try { engine.play(localGame, localSeat, action.id); savePractice(); refreshPractice(); return true; }
      catch (_) { toast("هذه الحركة غير متاحة. اختر حركة أخرى."); return false; }
    }
    if (mode !== "online" || typeof options.onOnlineAction !== "function") return false;
    pending = true; render(false);
    try {
      var sent = options.onOnlineAction(action.id, room.matchId);
      if (sent === false) { actionFinished("تعذر إرسال الحركة. حاول مجدداً."); return false; }
      if (sent && typeof sent.then === "function") sent.then(function (result) { actionFinished(result === false ? "تعذر تنفيذ الحركة." : ""); }).catch(function (error) { actionFinished(error && error.message || "تعذر الاتصال. حاول مجدداً."); });
      return true;
    } catch (error) { actionFinished(error && error.message || "تعذر إرسال الحركة."); return false; }
  }
  function actionFinished(error) {
    pending = false; if (error) toast(/[\u0600-\u06ff]/.test(String(error)) ? String(error).slice(0, 220) : "تعذر تنفيذ الحركة. تحقق من الاتصال وحاول مجدداً.");
    if (visible && game) render(false); return true;
  }
  function chooseCard(card, eika) {
    var action = legalCardAction(game, card, eika);
    if (!action || pending) return false;
    if (prefs.play.confirm || eika) { selectedCard = card; chosenEika = eika; renderHand(); renderActions(); return true; }
    return execute(action.id);
  }

  function closeModal() {
    if (!modal || !dialogOpen) return;
    modal.hidden = true; modal.replaceChildren(); refs.orderList = null; dialogOpen = false; board.removeAttribute("inert");
    if (focusBeforeModal && document.contains(focusBeforeModal) && !root.hidden) focusBeforeModal.focus({ preventScroll: true });
    focusBeforeModal = null; scheduleBot();
  }
  function openModal(title, body) {
    clearBot(); closeModal(); clearBot(); dialogOpen = true; focusBeforeModal = document.activeElement; board.setAttribute("inert", "");
    var panel = el("section", "kt-modal"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "kt-modal-title");
    var heading = el("h2", "", title); heading.id = "kt-modal-title";
    var close = button("عودة إلى الطاولة", "close-modal", "kt-primary"); panel.append(heading, body, close); modal.appendChild(panel); modal.hidden = false; close.focus({ preventScroll: true });
  }
  function openScores() {
    if (!game) return;
    var body = el("div", "kt-score-details"), table = el("table", "kt-score-table");
    var head = el("thead"), header = el("tr"); ["التوزيعة", "الشراء", "لنا", "لهم"].forEach(function (text) { header.appendChild(el("th", "", text)); }); head.appendChild(header); table.appendChild(head);
    var tbody = el("tbody"); list(game.history).forEach(function (round) {
      var row = el("tr"); row.append(el("td", "", round.number), el("td", "", contractLabel(round.contract)), el("td", "", list(round.points)[ownTeam()] || 0), el("td", "", list(round.points)[1 - ownTeam()] || 0)); tbody.appendChild(row);
    });
    if (!game.history || !game.history.length) { var row = el("tr"), cell = el("td", "", "تظهر النتائج بعد انتهاء التوزيعة الأولى"); cell.colSpan = 4; row.appendChild(cell); tbody.appendChild(row); }
    var total = el("tr", "kt-total"); total.append(el("th", "", "المجموع"), el("td", "", ""), el("th", "", game.score[ownTeam()]), el("th", "", game.score[1 - ownTeam()])); tbody.appendChild(total); table.appendChild(tbody); body.appendChild(table);
    if (mode === "online") body.appendChild(el("p", "kt-hint", room.rankingEligible ? "هذه المباراة مؤهلة للتصنيف عند اكتمالها." : "جلسة ودية · لا تدخل نتائجها في التصنيف."));
    else body.appendChild(el("p", "kt-hint", "تدريب مع ثلاثة لاعبين آليين. تحفظ المتابعة تلقائياً على هذا الجهاز."));
    openModal("نتيجة المباراة", body);
  }
  function openHelp() {
    var body = el("div", "kt-help"), steps = [
      ["فريقك", "أنت وشريكك المقابل فريق واحد. أول فريق يصل إلى ١٥٢ نقطة يتقدم للفوز، أو تُحسم المباراة بشراء القهوة."],
      ["الشراء", "اختر صن للعب دون حكم، أو حكم بلون الورقة المعروضة. «بس» يمرر الشراء. في الدورة الثانية تتاح ألوان الحكم الأخرى. أشكل يجعل ورقة الشراء لشريكك."],
      ["اللعب", "اتبع لون أول ورقة ما دامت لديك ورقة منه. الطاولة تضيء الأوراق المسموحة فقط. أعلى ورقة في اللون، أو الحكم الأقوى، يأخذ الأكلة ويبدأ التالية."],
      ["قوة الأوراق", "في الصن: آس، ١٠، شايب، بنت، ولد، ٩، ٨، ٧. في الحكم: ولد، ٩، آس، ١٠، شايب، بنت، ٨، ٧."],
      ["المشاريع", "تظهر سرا وخمسين ومية عندما تسمح أوراقك. أعلن مشروعك من زر الدور قبل أول ورقة لك. بلوت يُعلن عند لعب شايب وبنت الحكم."],
      ["التحكم", "اضغط ورقة مضيئة للعب. يمكنك تشغيل تأكيد الورقة من الإعدادات. على الكمبيوتر استخدم الأرقام ١–٨ أو Tab ثم Enter. Escape يفتح القائمة."],
      ["التدريب", "يمكنك العودة للرئيسية ومتابعة التدريب لاحقاً دون عقوبة. تتوقف حركة اللاعبين الآليين عند إخفاء الطاولة أو فتح هذه المساعدة."]
    ];
    steps.forEach(function (step) { var section = el("section"); section.append(el("h3", "", step[0]), el("p", "", step[1])); body.appendChild(section); });
    store("kammelna.table.help-seen.v1", "1"); openModal("كيف تلعب بلوت؟", body);
  }
  function openQuickSettings() {
    var body = el("div", "kt-quick-settings");
    [["confirm", "تأكيد الورقة قبل اللعب"], ["sort", "ترتيب الأوراق تلقائياً"], ["hints", "إظهار إرشادات اللعب"], ["reducedMotion", "تقليل الحركة"]].forEach(function (entry) {
      var label = el("label", "kt-setting-row"), input = el("input"); input.type = "checkbox"; input.checked = prefs.play[entry[0]];
      input.addEventListener("change", function () { prefs.play[entry[0]] = input.checked; applyPreferences(); if (typeof options.onPreferencesChange === "function") options.onPreferencesChange(clone(prefs)); });
      label.append(el("span", "", entry[1]), input); body.appendChild(label);
    });
    openModal("إعدادات اللعب", body);
  }
  function renderManualOrder(focusedCard, focusedDirection) {
    if (!refs.orderList || !game) return;
    refs.orderList.replaceChildren();
    var hand = handForDisplay();
    hand.forEach(function (card, index) {
      var row = el("div", "kt-order-row"), controls = el("div", "kt-order-controls");
      [-1, 1].forEach(function (direction) {
        var move = button(direction < 0 ? "←" : "→", "order-move", "kt-small");
        move.dataset.orderCard = card; move.dataset.direction = String(direction);
        move.setAttribute("aria-label", cardName(card) + (direction < 0 ? " · تحريك لليسار" : " · تحريك لليمين"));
        move.disabled = direction < 0 ? index === 0 : index === hand.length - 1;
        controls.appendChild(move);
      });
      row.append(img(frontUrl(card), "kt-order-card", cardName(card)), el("span", "kt-order-name", cardName(card)), controls); refs.orderList.appendChild(row);
    });
    if (focusedCard) {
      var candidates = Array.prototype.filter.call(refs.orderList.querySelectorAll("button"), function (node) { return node.dataset.orderCard === focusedCard && !node.disabled; });
      var target = candidates.find(function (node) { return node.dataset.direction === focusedDirection; }) || candidates[0];
      if (target) target.focus({ preventScroll: true });
    }
  }
  function openManualOrder() {
    if (!game || prefs.play.sort !== false || !game.hand.length) return;
    var body = el("div", "kt-order-body"), intro = el("p", "kt-hint", "حرّك الأوراق بالأسهم. يتغير ترتيب العرض فقط، وتبقى الأوراق والحركات نفسها.");
    var orderList = el("div", "kt-order-list"); body.append(intro, orderList);
    openModal("ترتيب الورق يدوياً", body); refs.orderList = orderList; renderManualOrder();
  }
  function moveManualCard(card, direction) {
    if (prefs.play.sort !== false || !dialogOpen || !refs.orderList || (direction !== -1 && direction !== 1)) return false;
    var hand = handForDisplay(), index = hand.indexOf(card), target = index + direction;
    if (index < 0 || target < 0 || target >= hand.length) return false;
    var other = hand[target]; hand[target] = card; hand[index] = other; manualOrder = hand;
    renderHand(); renderManualOrder(card, String(direction)); savePractice(); return true;
  }
  function dispatch(action, node) {
    audioUnlocked = true;
    if (action === "card") return chooseCard(node.dataset.card, false);
    if (action === "eika") return chooseCard(node.dataset.card, true);
    if (action === "move") return execute(node.dataset.actionId);
    if (action === "order-hand") return openManualOrder();
    if (action === "order-move") return moveManualCard(node.dataset.orderCard, Number(node.dataset.direction));
    if (action === "confirm-card") { var chosen = legalCardAction(game, selectedCard, chosenEika); if (chosen) return execute(chosen.id); }
    if (action === "cancel-card") { selectedCard = ""; renderHand(); renderActions(); return; }
    if (action === "next-practice" && mode === "practice" && localGame.phase === "roundEnd" && localGame.winner < 0) {
      var next = engine.publicGame(localGame, localGame.turn).actions.find(function (entry) { return entry.kind === "next"; });
      if (next) { engine.play(localGame, localGame.turn, next.id); savePractice(); refreshPractice(); } return;
    }
    if (action === "new-practice") return startPractice({ playerName: prefs.playerName });
    if (action === "scores") return openScores();
    if (action === "help") return openHelp();
    if (action === "close-modal") return closeModal();
    if (action === "settings") {
      if (typeof options.onSettings === "function") { hide(); options.onSettings(api); }
      else openQuickSettings(); return;
    }
    if (action === "mute") {
      prefs.sound.all = !prefs.sound.all; applyPreferences();
      if (!prefs.sound.all) stopAudio();
      if (typeof options.onPreferencesChange === "function") options.onPreferencesChange(clone(prefs)); return;
    }
    if (action === "chat") {
      if (mode === "online" && typeof options.onChat === "function") options.onChat();
      else openHelp(); return;
    }
    if (action === "home") {
      closeModal(); hide();
      if (typeof options.onHome === "function") options.onHome(mode);
      else if (window.KammelnaLobby) window.KammelnaLobby.show();
    }
  }
  function onKey(event) {
    if (!visible || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName || "")) return;
    if (event.key === "Escape") { event.preventDefault(); if (dialogOpen) closeModal(); else openQuickSettings(); return; }
    if (dialogOpen) {
      if (event.key === "Tab") {
        var nodes = Array.prototype.filter.call(modal.querySelectorAll("button,input,select,[tabindex='0']"), function (node) { return !node.disabled && node.getClientRects().length; });
        if (!nodes.length) return;
        if (event.shiftKey && document.activeElement === nodes[0]) { event.preventDefault(); nodes[nodes.length - 1].focus(); }
        else if (!event.shiftKey && document.activeElement === nodes[nodes.length - 1]) { event.preventDefault(); nodes[0].focus(); }
      }
      return;
    }
    if (/^[1-8]$/.test(event.key) && game) {
      var card = handForDisplay()[Number(event.key) - 1];
      if (card) { event.preventDefault(); chooseCard(card, false); }
    }
    if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && event.target.classList.contains("kt-hand-card")) {
      var enabled = Array.prototype.filter.call(refs.hand.children, function (card) { return !card.disabled; });
      var index = enabled.indexOf(event.target), delta = event.key === "ArrowRight" ? 1 : -1;
      if (index >= 0 && enabled.length) { event.preventDefault(); enabled[(index + delta + enabled.length) % enabled.length].focus(); }
    }
  }

  var api = { mount: mount, startPractice: startPractice, showOnline: showOnline, show: show, hide: hide,
    setPreferences: setPreferences, hasSave: hasSave, getArchive: getArchive, actionFinished: actionFinished,
    getMode: function () { return mode; }, isVisible: function () { return visible; },
    getSnapshot: function () { return game ? clone({ mode: mode, seat: localSeat, game: game, roomCode: room && room.code, pending: pending }) : null; },
    openHelp: openHelp, openScores: openScores };
  window.KammelnaTable = api;
}());
