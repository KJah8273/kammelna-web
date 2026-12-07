#!/usr/bin/env node
"use strict";
// Preference validation and persistence contracts; no browser or network used.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "../Assets/WebGLTemplates/Kammelna/Menu/preferences.js"), "utf8");
const KEY = "kammelna.preferences.v2";
const plain = value => JSON.parse(JSON.stringify(value));

function harness(initial = {}, failure = {}) {
  const storage = new Map(Object.entries(initial)), writes = [], errors = [];
  const window = { localStorage: {
    getItem(key) { if (failure.read) throw new Error("storage disabled"); return storage.get(key) ?? null; },
    setItem(key, value) { if (failure.write) throw new Error("quota exceeded"); writes.push({ key, value }); storage.set(key, value); }
  }, console: { error(error) { errors.push(error.message); } } };
  vm.runInNewContext(source, { window }, { filename: "preferences.js", timeout: 1000 });
  return { api: window.KammelnaPreferences, storage, writes, errors };
}

test("fresh preferences are usable without writing storage and getters cannot mutate state", () => {
  const h = harness(); const initial = h.api.get();
  assert.equal(initial.version, 2); assert.equal(initial.appearance.wallpaperId, "classic");
  assert.equal(initial.sound.all, true); assert.equal(initial.play.confirm, false);
  assert.equal(h.writes.length, 0);
  initial.sound.all = false; initial.appearance.wallpaperId = "modified-copy";
  assert.equal(h.api.get().sound.all, true); assert.equal(h.api.get().appearance.wallpaperId, "classic");
});

test("legacy wallpaper and sound preferences migrate only when no current record exists", () => {
  const legacy = { "kammelna.wallpaper.v1": "majlis", "kammelna.lobby.muted.v1": "true" };
  const h = harness(legacy);
  assert.equal(h.api.get().appearance.wallpaperId, "majlis"); assert.equal(h.api.get().sound.all, false);
  const current = harness({ ...legacy, [KEY]: JSON.stringify({ appearance: { wallpaperId: "train-red" }, sound: { all: true } }) });
  assert.equal(current.api.get().appearance.wallpaperId, "train-red"); assert.equal(current.api.get().sound.all, true);
  assert.equal(harness({ "kammelna.wallpaper.v1": "../remote.png" }).api.get().appearance.wallpaperId, "classic");
});

test("corrupt JSON and inaccessible storage recover to defaults; blocked writes still apply for the session", () => {
  assert.equal(harness({ [KEY]: "{broken" }).api.get().appearance.wallpaperId, "classic");
  const h = harness({}, { read: true, write: true });
  const result = h.api.update({ appearance: { wallpaperId: "train-red" }, play: { confirm: true } });
  assert.equal(result.persisted, false); assert.equal(h.api.wasPersisted(), false);
  assert.equal(h.api.get().appearance.wallpaperId, "train-red"); assert.equal(h.api.get().play.confirm, true);
  assert.equal(h.writes.length, 0);
});

test("updates persist the validated schema and reject unknown fields, invalid IDs, enums and boolean types", () => {
  const h = harness();
  h.api.update({ appearance: { wallpaperId: "train-red", cardBackId: "ornate-blue", patternId: "gold", unknown: "ignored" },
    play: { speed: "fast", sort: false }, privacy: { showFriendCode: false }, arbitrary: { admin: true } });
  const saved = JSON.parse(h.storage.get(KEY));
  assert.equal(saved.appearance.wallpaperId, "train-red"); assert.equal(saved.play.speed, "fast");
  assert.equal(saved.privacy.showFriendCode, false); assert.equal(saved.arbitrary, undefined); assert.equal(saved.appearance.unknown, undefined);
  h.api.update({ appearance: { wallpaperId: "https://outside.invalid/image" }, play: { speed: "instant", sort: "false" }, sound: { all: "yes" } });
  assert.equal(h.api.get().appearance.wallpaperId, "classic"); assert.equal(h.api.get().play.speed, "normal");
  assert.equal(h.api.get().play.sort, true); assert.equal(h.api.get().sound.all, true);
});

test("avatar preference accepts bounded inline raster data and excludes SVG, URLs and oversized payloads", () => {
  const h = harness(); const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j3X8AAAAASUVORK5CYII=";
  h.api.update({ appearance: { avatarImage: png } }); assert.equal(h.api.get().appearance.avatarImage, png);
  for (const bad of ["https://outside.invalid/avatar.png", "data:image/svg+xml;base64,PHN2Zy8+", "data:text/html;base64,WA==", "data:image/png;base64,<script>", "data:image/png;base64," + "A".repeat(850001)]) {
    h.api.update({ appearance: { avatarImage: bad } }); assert.equal(h.api.get().appearance.avatarImage, "");
  }
});

test("names, titles and biography preserve Arabic while removing controls, direction overrides and angle brackets", () => {
  const h = harness();
  assert.equal(h.api.clean("  <خالد>\u202e\u0000  ", 20), "خالد");
  h.api.update({ profile: { bio: "<نبذة>\u2066" + "أ".repeat(200) }, appearance: { title: "<محب البلوت>\u202e" } });
  const value = h.api.get(); assert.equal(value.appearance.title, "محب البلوت");
  assert.equal(value.profile.bio.length, 180); assert.doesNotMatch(value.profile.bio, /[<>\u2066\u202e]/);
  assert.equal(h.api.clean("x".repeat(40), 20).length, 20);
});

test("subscribers receive detached state, isolate listener failures and unsubscribe cleanly", () => {
  const h = harness(); const observations = [];
  const unsubscribe = h.api.subscribe(value => { observations.push(plain(value)); value.sound.all = false; });
  h.api.subscribe(() => { throw new Error("listener failed"); });
  h.api.update({ play: { confirm: true } });
  assert.equal(observations.length, 1); assert.equal(h.api.get().sound.all, true);
  assert.deepEqual(h.errors, ["listener failed"]);
  unsubscribe(); h.api.update({ play: { confirm: false } }); assert.equal(observations.length, 1);
});
