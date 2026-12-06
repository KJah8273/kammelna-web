#!/usr/bin/env node
// Contract-level regressions for the HTML-to-existing-Unity menu bridge.
// These tests do not instantiate WebGL or claim a Unity gameplay test.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'Assets/WebGLTemplates/Kammelna/Menu/bridge.js'), 'utf8');
const SAVE_HINT_KEY = 'kammelna.lobby.has-save.v1';
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

function harness({ saved = false, hint = false, blockedStorage = false, missingPress = false, nativeOnline = false, stateAck = true, rejectView = false, missingAck = false } = {}) {
  const store = new Map(hint ? [[SAVE_HINT_KEY, '1']] : []);
  const elements = new Map();
  const calls = [];
  const state = { saved, view: 'menu', starts: 0, resumes: 0, toggles: 0, paused: false, ready: false, error: null };
  const canvas = { focus() {}, getBoundingClientRect() { return { left: 0, top: 0, width: 1080, height: 1920 }; } };
  elements.set('unity-canvas', canvas);
  let configuration;
  const lobby = {
    mount(value) { configuration = value; state.resumeAvailable = value.resumeAvailable; },
    setReady(value) { state.ready = value; },
    setResumeAvailable(value) { state.resumeAvailable = value; },
    setMuted(value) { state.muted = value; },
    show() { state.lobbyShown = true; },
    hide() { state.lobbyShown = false; },
    showError(value) { state.error = value; state.lobbyShown = true; }
  };
  const window = {
    KammelnaLobby: lobby,
    KammelnaNativeCapabilities: nativeOnline ? { online: true, wallpaper: true, stateAck } : {},
    localStorage: {
      getItem(key) { if (blockedStorage) throw new Error('Storage blocked'); return store.get(key) || null; },
      setItem(key, value) { if (blockedStorage) throw new Error('Storage blocked'); store.set(key, value); },
      removeItem(key) { if (blockedStorage) throw new Error('Storage blocked'); store.delete(key); }
    },
    setTimeout,
    requestAnimationFrame(callback) { setImmediate(() => callback(0)); },
    addEventListener() {}
  };
  const document = {
    getElementById(id) { return elements.get(id) || null; },
    createElement() { return { style: {}, events: {}, setAttribute() {}, addEventListener(name, handler) { this.events[name] = handler; } }; },
    body: { appendChild(element) { elements.set(element.id, element); } }
  };
  const context = vm.createContext({ window, document, console, Promise });
  vm.runInContext(source, context, { filename: 'bridge.js' });
  const bridge = window.KammelnaBridge;
  const player = {
    Module: {
      pauseMainLoop() { state.paused = true; },
      resumeMainLoop() { state.paused = false; }
    },
    SendMessage(target, method, argument) {
      calls.push([target, method]);
      if (target === 'Kammelna Application' && method === 'ApplyOnlineState') {
        assert.equal(state.paused, false, 'Online state cannot be sent into a paused player');
        const room = JSON.parse(argument);
        if (rejectView) bridge.onViewRejected('Invalid room view');
        else {
          state.view = 'online';
          state.onlineRoom = room;
          if (!missingAck) bridge.onStateApplied({ roomCode: room.code, matchId: room.matchId, version: room.game.version });
        }
      } else if (target === 'Kammelna Application' && method === 'LeaveOnlineGame') {
        state.view = 'menu';
        state.onlineRoom = null;
      } else if (target === 'Kammelna Application' && method === 'SetWallpaper') state.wallpaper = argument;
      else if (target === 'Kammelna Application' && method === 'OnlineActionFinished') state.actionError = argument;
      else if (target === 'Kammelna Application' && method === 'ReturnToMenu') {
        if (state.view === 'game') state.saved = true;
        state.view = 'menu';
      } else if (method === 'Press' && state.view === 'menu') {
        if (missingPress) {
          bridge.observeLog(`SendMessage: object ${target} does not have receiver for function Press!`);
        } else if (target === 'Play Button') {
          state.starts++;
          state.saved = true;
          state.view = 'game';
        } else if (target === 'Resume Button') {
          if (!state.saved) bridge.observeLog('SendMessage: object Resume Button not found!');
          else { state.resumes++; state.view = 'game'; }
        } else if (target === 'Sound Button') state.toggles++;
      } else throw new Error(`Unexpected or unsafe bridge call: ${target}.${method}`);
    }
  };
  bridge.mount();
  return { bridge, player, configuration, state, calls, store, elements };
}

const checks = [];
async function check(name, run) {
  await run();
  checks.push(name);
  console.log(`PASS ${name}`);
}

await check('buttons remain unavailable until the player is connected', async () => {
  const h = harness();
  assert.equal(await h.configuration.onPlay(), false);
  assert.equal(h.calls.length, 0);
  await h.bridge.connect(h.player);
  assert.equal(h.state.ready, true);
  assert.equal(h.state.paused, true);
  assert.equal(h.configuration.muted, null);
});

await check('rapid repeated play requests start exactly one match', async () => {
  const h = harness();
  await h.bridge.connect(h.player);
  const outcomes = await Promise.all([h.configuration.onPlay(), h.configuration.onPlay()]);
  assert.equal(outcomes.filter(Boolean).length, 1);
  assert.equal(h.state.starts, 1);
  assert.equal(h.store.get(SAVE_HINT_KEY), '1');
  assert.equal(h.state.paused, false);
});

await check('return saves through Unity and resume invokes the retained save closure', async () => {
  const h = harness();
  await h.bridge.connect(h.player);
  await h.configuration.onPlay();
  await h.bridge.showHome();
  assert.equal(h.state.view, 'menu');
  assert.equal(h.state.paused, true);
  assert.equal(h.state.resumeAvailable, true);
  assert.equal(await h.configuration.onResume(), true);
  assert.equal(h.state.starts, 1);
  assert.equal(h.state.resumes, 1);
  assert.deepEqual(h.calls, [['Play Button', 'Press'], ['Kammelna Application', 'ReturnToMenu'], ['Resume Button', 'Press']]);
});

await check('a known persisted save can resume after a fresh page load', async () => {
  const h = harness({ saved: true, hint: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.configuration.onResume(), true);
  assert.equal(h.state.resumes, 1);
  assert.equal(h.state.starts, 0);
});

await check('an older save without a browser hint remains accessible through the native menu', async () => {
  const h = harness({ saved: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.configuration.onNativeMenu(), true);
  assert.equal(h.state.lobbyShown, false);
  assert.equal(h.state.paused, false);
  assert.equal(h.state.starts, 0);
  assert.equal(h.state.saved, true);
  await h.bridge.showHome();
  assert.equal(h.state.saved, true);
  assert.equal(h.store.has(SAVE_HINT_KEY), false);
});

await check('a stale saved-game hint cannot silently replace a match', async () => {
  const h = harness({ hint: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.configuration.onResume(), false);
  await tick();
  assert.equal(h.state.starts, 0);
  assert.equal(h.state.resumeAvailable, false);
  assert.equal(h.store.has(SAVE_HINT_KEY), false);
  assert.match(h.state.error, /لا توجد لعبة محفوظة/);
  assert.equal(h.state.paused, true);
});

await check('an unavailable retained method is reported without claiming a started game', async () => {
  const h = harness({ missingPress: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.configuration.onPlay(), false);
  await tick();
  assert.equal(h.state.starts, 0);
  assert.equal(h.store.has(SAVE_HINT_KEY), false);
  assert.match(h.state.error, /تعذر فتح الطاولة/);
});

await check('sound uses the existing toggle without asserting an unknown mute state', async () => {
  const h = harness();
  await h.bridge.connect(h.player);
  assert.equal(await h.configuration.onMute(true), null);
  assert.equal(h.state.toggles, 1);
  assert.equal(h.state.muted, null);
  assert.equal(h.state.paused, true);
});

await check('blocked browser storage still permits same-session play and resume', async () => {
  const h = harness({ blockedStorage: true });
  await h.bridge.connect(h.player);
  await h.configuration.onPlay();
  await h.bridge.showHome();
  assert.equal(h.state.resumeAvailable, true);
  assert.equal(await h.configuration.onResume(), true);
  assert.equal(h.state.starts, 1);
});

await check('the HTML return control covers the native HUD menu and hides on failure', async () => {
  const h = harness();
  await h.bridge.connect(h.player);
  await h.configuration.onPlay();
  const button = h.elements.get('lobby-return');
  assert.equal(button.hidden, false);
  assert.equal(button.style.left, '20px');
  assert.equal(button.style.top, '14px');
  assert.ok(parseFloat(button.style.width) >= 154);
  assert.ok(parseFloat(button.style.height) >= 62);
  h.bridge.fail();
  assert.equal(button.hidden, true);
  assert.equal(h.state.lobbyShown, false);
  assert.equal(await h.configuration.onPlay(), false);
});

const room = { code: 'TEST12', matchId: 'match-test', seat: 0, players: [], game: { version: 3, hand: ['ha'] } };

await check('online entry requires a rebuilt player and an exact native acknowledgement', async () => {
  const old = harness();
  await old.bridge.connect(old.player);
  assert.equal(await old.bridge.presentOnlineRoom(room), false);
  assert.equal(old.calls.length, 0);
  const noAcknowledgements = harness({ nativeOnline: true, stateAck: false });
  await noAcknowledgements.bridge.connect(noAcknowledgements.player);
  assert.equal(await noAcknowledgements.bridge.presentOnlineRoom(room), false);
  assert.equal(noAcknowledgements.calls.length, 0);
  for (const flags of [{ rejectView: true }, { missingAck: true }]) {
    const h = harness({ nativeOnline: true, ...flags });
    await h.bridge.connect(h.player);
    assert.equal(await h.bridge.presentOnlineRoom(room), false);
    assert.equal(h.bridge.getView(), 'menu');
  }
});

await check('online state and returning home never create or replace an offline save', async () => {
  const h = harness({ nativeOnline: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.bridge.presentOnlineRoom(room), true);
  assert.equal(h.state.lobbyShown, false);
  assert.equal(h.state.paused, false);
  assert.equal(h.store.has(SAVE_HINT_KEY), false);
  await h.bridge.showOnlineHome();
  assert.equal(h.state.saved, false);
  assert.equal(h.state.paused, true);
  assert.equal(h.state.lobbyShown, true);
  assert.deepEqual(h.calls, [['Kammelna Application', 'ApplyOnlineState'], ['Kammelna Application', 'LeaveOnlineGame']]);
});

await check('offline play is saved before joining online and can resume after leaving the view', async () => {
  const h = harness({ nativeOnline: true });
  await h.bridge.connect(h.player);
  await h.bridge.startOfflineGame(false);
  await h.bridge.presentOnlineRoom(room);
  await h.bridge.showOnlineHome();
  assert.equal(await h.bridge.startOfflineGame(true), true);
  assert.equal(h.state.starts, 1);
  assert.equal(h.state.resumes, 1);
  assert.equal(h.store.get(SAVE_HINT_KEY), '1');
});

await check('wallpaper changes use only the whitelist and restore lobby pause state', async () => {
  const h = harness({ nativeOnline: true });
  await h.bridge.connect(h.player);
  assert.equal(await h.bridge.sendNative('SetWallpaper', '../foreign'), false);
  assert.equal(await h.bridge.sendNative('ReturnToMenu', ''), false);
  assert.equal(await h.bridge.sendNative('SetWallpaper', 'majlis'), true);
  assert.equal(h.state.wallpaper, 'majlis');
  assert.equal(h.state.paused, true);
});

await check('an online snapshot waits for a concurrent wallpaper call', async () => {
  const h = harness({ nativeOnline: true });
  await h.bridge.connect(h.player);
  const outcomes = await Promise.all([h.bridge.sendNative('SetWallpaper', 'garden'), h.bridge.presentOnlineRoom(room)]);
  assert.deepEqual(outcomes, [true, true]);
  assert.equal(h.state.wallpaper, 'garden');
  assert.equal(h.state.onlineRoom.game.version, room.game.version);
  assert.equal(h.state.paused, false);
});

// Minimal DOM for async coordinator contracts only. Real layout, keyboard and
// touch behavior remain in check-online-browser.cjs and the browser review.
function onlineHarness() {
  let document, clock = 0, listener;
  class Node {
    constructor(tag) { this.tagName = tag; this.children = []; this.dataset = {}; this.style = {}; this.events = {}; this.attributes = {}; this.classList = { toggle() {}, add() {}, remove() {} }; }
    append(...nodes) { nodes.forEach(node => this.appendChild(node)); }
    appendChild(node) { this.children.push(node); node.parentNode = this; return node; }
    replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    addEventListener(key, callback) { this.events[key] = callback; }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    querySelectorAll(selector) { const all = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]); return selector === '[data-view]' ? all.filter(node => node.dataset.view) : all; }
    focus() { document.activeElement = this; }
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(node => node !== this); }
  }
  const body = new Node('body'), menu = new Node('section'), canvas = new Node('canvas');
  menu.id = 'kammelna-lobby'; canvas.id = 'unity-canvas'; body.append(menu, canvas);
  document = { body, activeElement: body, createElement: tag => new Node(tag), contains: node => body.contains(node), getElementById: id => body.querySelectorAll('*').find(node => node.id === id) || null };
  const snapshot = { serverTime: 1000000, user: { id: 'self', name: 'Guest', handle: 'TEST', stats: {} }, room: { ...room, name: 'Test', gameType: 'baloot', hostId: 'other', status: 'playing', players: [{ id: 'self', name: 'Guest', seat: 0 }], game: { version: 1, hand: ['ha'], actions: [] } }, publicRooms: [], friends: [], requests: [], sentRequests: [], invitations: [], blocked: [], leaderboard: [], globalChat: [] };
  const connection = { status: 'online', connected: true }, views = [], releases = [];
  const clone = value => JSON.parse(JSON.stringify(value));
  const state = { homeCalls: 0 };
  const bridge = { isReady: () => true, presentOnlineRoom: value => { views.push(clone(value)); return new Promise(resolve => releases.push(resolve)); }, showOnlineHome: async () => { state.homeCalls++; return true; } };
  const window = { performance: { now: () => clock }, KammelnaNativeCapabilities: { online: true, stateAck: true, wallpaper: false }, KammelnaLobby: { getWallpaper: () => ({ id: 'classic' }), getPlayerName: () => 'Guest', setProfile() {}, setConnectionStatus() {}, show() { menu.hidden = false; } }, KammelnaServices: { hasSavedSession: () => false, subscribe: callback => { listener = callback; callback(clone(snapshot), connection); return () => {}; }, getState: () => clone(snapshot), startPolling() {} } };
  vm.runInContext(fs.readFileSync(path.join(root, 'Assets/WebGLTemplates/Kammelna/Menu/online.js'), 'utf8'), vm.createContext({ window, document, console, URL, Promise }), { filename: 'online.js' });
  const online = window.KammelnaOnline; online.connect(bridge);
  return { online, views, releases, state, setClock: value => { clock = value; }, emit(version) { snapshot.room.game.version = version; listener(clone(snapshot), connection); } };
}

await check('coordinator drains newer states and estimates server time without the device wall clock', async () => {
  const h = onlineHarness(); h.setClock(1250);
  h.online.getLobbyCallbacks().onCreateRoom(); await tick();
  assert.equal(h.views.length, 1);
  assert.equal(h.views[0].serverTime, 1001250);
  h.emit(2); h.releases.shift()(true); await tick();
  assert.deepEqual(h.views.map(value => value.game.version), [1, 2]);
  h.emit(3); h.releases.shift()(true); await tick();
  assert.deepEqual(h.views.map(value => value.game.version), [1, 2, 3]);
  h.releases.shift()(true); await tick();
  assert.equal(h.state.homeCalls, 0);
});

await check('leaving during native entry cancels the pending presentation', async () => {
  const h = onlineHarness(); h.online.getLobbyCallbacks().onCreateRoom(); await tick();
  assert.equal(h.views.length, 1);
  h.online.onHome(); h.emit(2); h.releases.shift()(true); await tick();
  assert.equal(h.views.length, 1);
  assert.ok(h.state.homeCalls > 0);
});

console.log(`\n${checks.length} menu-bridge checks passed. Mocked bridge contract only; live browser verification remains separate.`);
