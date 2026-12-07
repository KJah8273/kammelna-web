(function (host) {
  "use strict";
  var KEY = "kammelna.preferences.v2", listeners = [], persisted = true;
  var defaults = {
    version: 2,
    appearance: { wallpaperId: "classic", cardBackId: "classic", patternId: "none", title: "", avatarId: "default", avatarImage: "" },
    profile: { bio: "" },
    sound: { all: true, effects: true, voices: true, music: false, voice: "default" },
    play: { confirm: false, sort: true, speed: "normal", reducedMotion: false, highlightLegal: true, staggerSuits: false, haptics: false, emphasizeTurn: true },
    privacy: { showFriendCode: true, hideGlobalChat: false }
  };
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function clean(value, length) { return String(value || "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>]/g, "").trim().slice(0, length); }
  function normalize(value) {
    var out = copy(defaults); value = value && typeof value === "object" ? value : {};
    ["sound", "play", "privacy"].forEach(function (section) {
      var source = value[section] || {};
      Object.keys(out[section]).forEach(function (key) {
        if (typeof out[section][key] === "boolean" && typeof source[key] === "boolean") out[section][key] = source[key];
      });
    });
    if (["slow", "normal", "fast"].indexOf(value.play && value.play.speed) !== -1) out.play.speed = value.play.speed;
    out.sound.voice = clean(value.sound && value.sound.voice, 24) || "default";
    var appearance = value.appearance || {};
    ["wallpaperId", "cardBackId", "patternId", "avatarId"].forEach(function (key) {
      if (typeof appearance[key] === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(appearance[key])) out.appearance[key] = appearance[key];
    });
    out.appearance.title = clean(appearance.title, 24);
    // Only locally selected raster images are accepted. SVG/remote URLs never enter a profile.
    if (typeof appearance.avatarImage === "string" && appearance.avatarImage.length <= 850000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(appearance.avatarImage)) out.appearance.avatarImage = appearance.avatarImage;
    out.profile.bio = clean(value.profile && value.profile.bio, 180);
    return out;
  }
  var state;
  try {
    var saved = host.localStorage.getItem(KEY);
    state = normalize(saved ? JSON.parse(saved) : null);
    if (!saved) {
      var wallpaper = host.localStorage.getItem("kammelna.wallpaper.v1");
      if (wallpaper && /^[a-zA-Z0-9_-]{1,64}$/.test(wallpaper)) state.appearance.wallpaperId = wallpaper;
      if (host.localStorage.getItem("kammelna.lobby.muted.v1") === "true") state.sound.all = false;
    }
  } catch (_) { state = copy(defaults); }
  function get() { return copy(state); }
  function update(patch) {
    var next = get();
    Object.keys(defaults).forEach(function (section) {
      if (section !== "version" && patch && patch[section] && typeof patch[section] === "object") Object.keys(defaults[section]).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(patch[section], key)) next[section][key] = patch[section][key];
      });
    });
    state = normalize(next);
    try { host.localStorage.setItem(KEY, JSON.stringify(state)); persisted = true; } catch (_) { persisted = false; }
    listeners.slice().forEach(function (callback) { try { callback(get(), persisted); } catch (error) { if (host.console) host.console.error(error); } });
    return { preferences: get(), persisted: persisted };
  }
  var api = { get: get, update: update, clean: clean, normalize: normalize, wasPersisted: function () { return persisted; }, subscribe: function (callback) {
    listeners.push(callback); return function () { listeners = listeners.filter(function (item) { return item !== callback; }); };
  } };
  host.KammelnaPreferences = api;
  if (typeof module === "object" && module.exports) module.exports = api;
}(typeof window === "object" ? window : globalThis));
