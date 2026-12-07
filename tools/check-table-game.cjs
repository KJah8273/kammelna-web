'use strict';
// Engine/save/presentation contracts. This does not substitute for the real
// browser gate: the small DOM below checks behavior, not layout or WebGL.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const menu = path.join(root, 'Assets/WebGLTemplates/Kammelna/Menu');
const engine = require(path.join(menu, 'baloot-engine.js'));
const pure = require(path.join(menu, 'table.js'));
const clone = value => JSON.parse(JSON.stringify(value));
const catalogContext = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(menu, 'catalog.js'), 'utf8'), catalogContext);
const catalog = clone(catalogContext.window.KammelnaCatalog);

function saveOf(game, changes = {}) {
  return JSON.stringify({ schema: 1, kind: 'practice', engine: engine.fingerprint,
    id: 'practice-test', savedAt: Date.now(), startedAt: Date.now(), game, ...changes });
}
function roomOf(game, owner = 0) {
  return { code: 'ROOM01', matchId: 'match-01', gameType: 'baloot', seat: owner,
    players: [0, 1, 2, 3].map(seat => ({ id: `player${seat}`, seat, name: `Player ${seat}`, bot: false })),
    game: engine.publicGame(game, owner), turnDeadline: 100000, serverTime: 50000 };
}

test('browser engine body exactly matches the audited server engine', () => {
  const server = fs.readFileSync(path.join(root, 'server/kammelna-cloud.js'), 'utf8');
  const body = server.slice(server.indexOf('const baloot=(()=>{'), server.indexOf('\nconst jackaroo='));
  assert.equal(crypto.createHash('sha256').update(body).digest('hex'), engine.fingerprint);
  const browser = fs.readFileSync(path.join(menu, 'baloot-engine.js'), 'utf8');
  assert.ok(browser.includes(body));
  assert.equal(browser.includes('createCloudGame'), false);
  assert.equal(browser.includes('PASSWORD_ITERATIONS'), false);
});

test('50 complete practice matches preserve 32 unique cards, legal actions and score history at every move', () => {
  let moves = 0, completed = 0, rounds = 0;
  for (let match = 0; match < 50; match++) {
    const game = engine.newGame({ dealer: match % 4 });
    for (let step = 0; step < 20000 && game.winner < 0; step++) {
      assert.equal(pure.validPracticeGame(game), true, `Invalid state ${game.phase} v${game.version}`);
      const publicView = engine.publicGame(game, game.turn);
      assert.ok(publicView.actions.length > 0);
      const action = engine.chooseBotAction(game, game.turn);
      assert.ok(action && publicView.actions.some(candidate => candidate.id === action.id));
      const previous = game.version;
      engine.play(game, game.turn, action.id);
      assert.ok(game.version > previous);
      moves++;
    }
    assert.ok(game.winner === 0 || game.winner === 1, 'Match must finish');
    assert.equal(game.phase, 'roundEnd');
    assert.equal(pure.validPracticeGame(game), true);
    assert.deepEqual(game.history[game.history.length - 1].score, game.score);
    assert.ok(game.contract.multiplier === 5 || Math.max(...game.score) >= 152);
    rounds += game.history.length; completed++;
  }
  assert.equal(completed, 50);
  assert.ok(moves > 10000 && rounds > 300);
});

test('saved practice resumes with identical private view, action list and next state', () => {
  const original = engine.newGame();
  for (let i = 0; i < 70; i++) engine.play(original, original.turn, engine.chooseBotAction(original, original.turn).id);
  const saved = pure.readPractice(saveOf(original), engine.fingerprint);
  assert.ok(saved);
  const resumed = saved.game;
  assert.deepEqual(engine.publicGame(original, 0), engine.publicGame(resumed, 0));
  if (original.phase !== 'roundEnd') {
    const action = engine.chooseBotAction(original, original.turn);
    engine.play(original, original.turn, action.id); engine.play(resumed, resumed.turn, action.id);
    assert.deepEqual(original, resumed);
  }
});

test('corrupt, stale-engine, duplicate-card, online and oversized saves are rejected', () => {
  const game = engine.newGame();
  assert.equal(pure.readPractice('{', engine.fingerprint), null);
  assert.equal(pure.readPractice(saveOf(game, { schema: 99 }), engine.fingerprint), null);
  assert.equal(pure.readPractice(saveOf(game, { kind: 'online' }), engine.fingerprint), null);
  assert.equal(pure.readPractice(saveOf(game, { engine: 'older-build' }), engine.fingerprint), null);
  const bad = clone(game); bad.hands[0][0] = bad.hands[1][0];
  assert.equal(pure.readPractice(saveOf(bad), engine.fingerprint), null);
  const invalid = clone(game); invalid.turn = 7;
  assert.equal(pure.validPracticeGame(invalid), false);
  const malformedMelds = clone(game); malformedMelds.melds[0] = [null];
  assert.equal(pure.readPractice(saveOf(malformedMelds), engine.fingerprint), null);
  assert.equal(pure.readPractice(' '.repeat(1200001), engine.fingerprint), null);
});

test('redacted online views enforce seat ownership, known cards, no private hands and action version', () => {
  const game = engine.newGame(), room = roomOf(game, 0);
  assert.equal(pure.validRoom(room, 'player0'), true);
  assert.equal(pure.validRoom(room, 'player1'), false);
  const leaked = clone(room); leaked.game.hands = game.hands;
  assert.equal(pure.validRoom(leaked, 'player0'), false);
  const otherSeat = clone(room); otherSeat.seat = 1;
  assert.equal(pure.validRoom(otherSeat, 'player0'), false);
  const stale = clone(room); stale.game.actions[0].id = '0:pass';
  assert.equal(pure.validRoom(stale, 'player0'), false);
  const badCard = clone(room); badCard.game.hand[0] = '../secret';
  assert.equal(pure.validRoom(badCard, 'player0'), false);
  const bots = clone(room); bots.players[0].bot = true;
  assert.equal(pure.validRoom(bots, 'player0'), false);
});

test('illegal, stale and out-of-turn actions cannot mutate the local engine', () => {
  const game = engine.newGame(), before = clone(game), action = engine.publicGame(game, 0).actions[0];
  assert.throws(() => engine.play(game, 1, action.id)); assert.deepEqual(game, before);
  assert.throws(() => engine.play(game, 0, '1:card:sa')); assert.deepEqual(game, before);
  engine.play(game, 0, action.id);
  const after = clone(game); assert.throws(() => engine.play(game, game.turn, action.id)); assert.deepEqual(game, after);
});

test('sorting does not mutate server-owned hand and Eika is a separate legal action', () => {
  const hand = ['sa', 'c7', 'h10', 'ca']; const copy = hand.slice();
  assert.deepEqual(pure.sortedHand(hand, false), hand);
  assert.deepEqual(pure.sortedHand(hand, true), ['ca', 'c7', 'h10', 'sa']);
  assert.deepEqual(hand, copy);
  assert.deepEqual(pure.orderedHand(hand, ['ca', 'sa', 'sa', 'd7']), ['ca', 'sa', 'c7', 'h10']);
  assert.deepEqual(hand, copy);
  const game = { actions: [{ id: '4:card:sa', kind: 'card', card: 'sa' }, { id: '4:eika:sa', kind: 'eika', card: 'sa' }] };
  assert.equal(pure.legalCardAction(game, 'sa', false).id, '4:card:sa');
  assert.equal(pure.legalCardAction(game, 'sa', true).id, '4:eika:sa');
  assert.equal(pure.legalCardAction(game, 'ca', false), null);
});

class Element {
  constructor(tag, doc) {
    this.tagName = tag.toUpperCase(); this.nodeType = 1; this.doc = doc; this.childNodes = []; this.parentNode = null;
    this.dataset = {}; this.attributes = {}; this.style = { setProperty() {} }; this.events = {}; this.className = ''; this.hidden = false;
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name),
      toggle: (name, value) => { const parts = this.className.split(/\s+/).filter(Boolean); const has = parts.includes(name); value = value === undefined ? !has : !!value;
        this.className = (value ? has ? parts : [...parts, name] : parts.filter(part => part !== name)).join(' '); return value; }
    };
  }
  get children() { return this.childNodes.filter(node => node.nodeType === 1); }
  get firstChild() { return this.childNodes[0] || null; }
  set textContent(value) { this.childNodes = []; this._text = String(value); }
  get textContent() { return (this._text || '') + this.childNodes.map(node => node.nodeValue || node.textContent || '').join(''); }
  appendChild(node) { node.parentNode = this; this.childNodes.push(node); return node; }
  append(...nodes) { for (const node of nodes) this.appendChild(node); }
  replaceChildren(...nodes) { this.childNodes = []; this._text = ''; this.append(...nodes); }
  insertBefore(node, old) { node.parentNode = this; const index = this.childNodes.indexOf(old); this.childNodes.splice(index < 0 ? this.childNodes.length : index, 0, node); }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  removeAttribute(name) { delete this.attributes[name]; }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(name, callback) { this.events[name] = callback; }
  getClientRects() { return this.hidden ? [] : [{}]; }
  contains(node) { return this === node || this.children.some(child => child.contains(node)); }
  focus() { this.doc.activeElement = this; }
  matches(selector) {
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (selector === '[data-kt-action]') return this.dataset.ktAction !== undefined;
    return selector.split(',').some(item => item.trim().toUpperCase() === this.tagName);
  }
  querySelectorAll(selector) { const found = []; for (const child of this.children) { if (child.matches(selector)) found.push(child); found.push(...child.querySelectorAll(selector)); } return found; }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { return this.matches(selector) ? this : this.parentNode && this.parentNode.closest(selector); }
}

function presentationHarness(configuration = {}) {
  const storage = new Map(), timeouts = new Map(), events = {}, calls = []; let time = 50000, sequence = 0;
  const playedAudio = [], audioInstances = [];
  const document = { hidden: false, events: {}, addEventListener(name, fn) { this.events[name] = fn; },
    createElement(tag) { return new Element(tag, this); }, createTextNode(value) { return { nodeType: 3, nodeValue: value }; },
    contains(node) { return this.body.contains(node); } };
  document.body = document.createElement('body'); document.activeElement = document.body;
  const window = { document, KammelnaBaloot: engine,
    localStorage: { getItem: key => storage.get(key) || null, setItem: (key, value) => storage.set(key, value) },
    location: { href: 'https://example.test/game/', origin: 'https://example.test' },
    matchMedia: () => ({ matches: false }),
    setTimeout: (fn, delay) => { timeouts.set(++sequence, { fn, due: time + delay }); return sequence; },
    clearTimeout: id => timeouts.delete(id), setInterval: () => 0,
    addEventListener: (name, fn) => { events[name] = fn; }
  };
  if (configuration.audio) {
    window.KammelnaCatalog = clone(catalog);
    window.Audio = class MockAudio {
      constructor(src) { this.src = src; this.paused = true; audioInstances.push(this); }
      play() { this.paused = false; playedAudio.push(this.src); return Promise.resolve(); }
      pause() { this.paused = true; }
      finish() { this.paused = true; if (this.onended) this.onended(); }
    };
    if (typeof configuration.audio.ogg === 'string') window.Audio.prototype.canPlayType = type => type === 'audio/ogg; codecs="vorbis"' ? configuration.audio.ogg : '';
  }
  const context = vm.createContext({ window, document, console, URL, performance: { now: () => time }, setTimeout, Promise });
  vm.runInContext(fs.readFileSync(path.join(menu, 'table.js'), 'utf8'), context);
  const api = window.KammelnaTable;
  api.mount({ onHome: mode => calls.push(['home', mode]), onComplete: entry => calls.push(['complete', entry]), onOnlineAction: id => { calls.push(['action', id]); return true; } });
  const table = document.body.children.find(node => node.id === 'kammelna-table');
  function find(predicate, at = table) { if (predicate(at)) return at; for (const child of at.children) { const found = find(predicate, child); if (found) return found; } return null; }
  function click(predicate) { const node = find(predicate); assert.ok(node, 'Required visible control exists'); assert.notEqual(node.disabled, true, 'Control is enabled'); table.events.click({ target: node }); return node; }
  function advance(milliseconds) { time += milliseconds; const ready = [...timeouts].filter(([, job]) => job.due <= time); for (const [id, job] of ready) { if (timeouts.delete(id)) job.fn(); } }
  return { api, table, document, window, storage, calls, find, click, advance, timeouts, playedAudio, audioInstances };
}

test('public announcements map to the selected original actor and skip duplicate contract events', () => {
  assert.deepEqual(pure.voiceCueNames({ type: 'contract', text: 'صن' }), []);
  assert.deepEqual(pure.voiceCueNames({ type: 'bid', text: 'صن' }), ['sun']);
  assert.deepEqual(pure.voiceCueNames({ type: 'bid', text: 'حكم ♠' }), ['hokm', 'spades']);
  assert.deepEqual(pure.voiceCueNames({ type: 'challenge', text: 'دبل مفتوح' }), ['double', 'hokmOpen']);
  assert.deepEqual(pure.voiceCueNames({ type: 'challenge', text: 'فور مقفل' }), ['four', 'hokmClosed']);
  assert.deepEqual(pure.voiceCueNames({ type: 'meld', text: 'سرا + خمسين' }), ['sira', 'fifty']);
  assert.equal(pure.resolveVoiceCue(catalog.voiceActors, 'sarah', 'sun', 2), 'recovered/audio/sarah/sun.ogg');
  assert.equal(pure.resolveVoiceCue(catalog.voiceActors, 'default', 'sun', 2), 'recovered/audio/turki/sun.ogg');
  assert.equal(pure.resolveVoiceCue(catalog.voiceActors, 'unknown', 'sun', 2), 'recovered/audio/turki/sun.ogg');
  assert.equal(pure.resolveVoiceCue(catalog.voiceActors, 'turki', 'accept', 2), '');
  assert.equal(pure.resolveVoiceCue([{ id: 'bad', cues: { sun: 'https://outside.example/sun.ogg' } }], 'bad', 'sun', 2), '');
});

test('visible online updates play one selected Sun announcement without poll or preference replays', () => {
  const h = presentationHarness({ audio: { ogg: 'probably' } }), game = engine.newGame();
  h.api.setPreferences({ sound: { voice: 'sarah', effects: false } });
  h.api.showOnline(roomOf(game), 'player0'); h.table.events.pointerdown();
  const sun = engine.publicGame(game, game.turn).actions.find(action => action.kind === 'sun');
  engine.play(game, game.turn, sun.id); h.api.showOnline(roomOf(game), 'player0');
  assert.deepEqual(h.playedAudio, ['Menu/assets/recovered/audio/sarah/sun.ogg']);
  h.api.showOnline(roomOf(game), 'player0'); h.api.setPreferences({ play: { sort: false } });
  assert.equal(h.playedAudio.length, 1);
  h.api.hide(); h.api.show();
  assert.equal(h.playedAudio.length, 1, 'Returning to a table does not repeat its last bid');
  const fresh = presentationHarness({ audio: { ogg: 'probably' } });
  fresh.table.events.pointerdown(); fresh.api.showOnline(roomOf(game), 'player0');
  assert.equal(fresh.playedAudio.length, 0, 'Opening an existing session does not replay old announcements');
});

test('hidden and muted public bids are not replayed later and actor changes affect the next bid', () => {
  const h = presentationHarness({ audio: { ogg: 'probably' } }), game = engine.newGame();
  h.api.setPreferences({ sound: { voice: 'sarah', effects: false } });
  h.api.showOnline(roomOf(game), 'player0'); h.table.events.pointerdown();
  const pass = () => { const action = engine.publicGame(game, game.turn).actions.find(item => item.kind === 'pass'); engine.play(game, game.turn, action.id); };
  pass(); h.api.showOnline(roomOf(game), 'player0');
  assert.deepEqual(h.playedAudio, ['Menu/assets/recovered/audio/sarah/pass.ogg']);
  h.api.hide(); pass(); h.api.showOnline(roomOf(game), 'player0', { show: false });
  h.api.setPreferences({ sound: { voice: 'abeer' } }); h.api.show();
  assert.equal(h.playedAudio.length, 1);
  pass(); h.api.showOnline(roomOf(game), 'player0');
  assert.equal(h.playedAudio[1], 'Menu/assets/recovered/audio/abeer/pass.ogg');
  h.api.setPreferences({ sound: { voices: false } });
  pass(); h.api.showOnline(roomOf(game), 'player0');
  h.api.setPreferences({ sound: { voices: true } }); h.api.showOnline(roomOf(game), 'player0');
  assert.equal(h.playedAudio.length, 2);
  pass(); h.api.showOnline(roomOf(game), 'player0');
  assert.equal(h.playedAudio[2], 'Menu/assets/recovered/audio/abeer/wala.ogg');
  h.api.setPreferences({ sound: { all: false } });
  assert.ok(h.audioInstances.every(audio => audio.paused), 'Master mute stops active speech');
});

test('unsupported or missing Vorbis capability uses catalog MP3 fallbacks for actor, turn and card audio', () => {
  for (const ogg of ['probably', '', undefined]) {
    const h = presentationHarness({ audio: { ogg } }), game = engine.newGame();
    h.api.setPreferences({ sound: { voice: 'ahmad', effects: false } });
    h.api.showOnline(roomOf(game, 1), 'player1'); h.table.events.pointerdown();
    const pass = engine.publicGame(game, game.turn).actions.find(action => action.kind === 'pass');
    engine.play(game, game.turn, pass.id); h.api.showOnline(roomOf(game, 1), 'player1');
    const extension = ogg ? 'ogg' : 'mp3';
    assert.equal(h.playedAudio[0], `Menu/assets/recovered/audio/ahmad/pass.${extension}`);
    assert.equal(h.playedAudio[1], ogg ? 'Menu/assets/table/audio/your-turn.ogg' : 'Menu/assets/recovered/audio-compat/your-turn.mp3');
    h.api.setPreferences({ sound: { voices: false, effects: true } });
    const sun = engine.publicGame(game, game.turn).actions.find(action => action.kind === 'sun');
    engine.play(game, game.turn, sun.id); h.api.showOnline(roomOf(game, 1), 'player1');
    const card = engine.publicGame(game, game.turn).actions.find(action => action.kind === 'card');
    engine.play(game, game.turn, card.id); h.api.showOnline(roomOf(game, 1), 'player1');
    assert.equal(h.playedAudio[2], ogg ? `Menu/assets/table/audio/card${game.version % 6 + 1}.ogg` : `Menu/assets/recovered/audio-compat/card${game.version % 6 + 1}.mp3`);
    assert.equal(h.playedAudio.length, 3);
  }
});

test('practice UI saves, pauses bot turns while hidden, and resumes without restarting', () => {
  const h = presentationHarness(); assert.equal(h.api.startPractice({ playerName: 'خالد' }), true);
  const start = h.api.getSnapshot(); assert.equal(start.mode, 'practice'); assert.equal(start.game.hand.length, 5);
  const pass = start.game.actions.find(action => action.kind === 'pass');
  h.click(node => node.dataset.actionId === pass.id);
  const after = h.api.getSnapshot(); assert.equal(after.game.turn, 1); assert.equal(h.api.hasSave(), true);
  h.api.hide(); h.advance(10000); assert.equal(h.api.getSnapshot().game.version, after.game.version);
  h.api.show(); h.advance(1000); assert.ok(h.api.getSnapshot().game.version > after.game.version);
  h.api.hide(); const saved = h.api.getSnapshot();
  assert.equal(h.api.startPractice({ resume: true, playerName: 'خالد' }), true);
  assert.deepEqual(h.api.getSnapshot().game, saved.game);
  assert.equal(h.api.getArchive().length, 0);
});

test('table preferences apply actual wallpaper and card backs, and unsafe external URLs fall back', () => {
  const h = presentationHarness(); h.api.startPractice({ playerName: 'Guest' });
  h.api.setPreferences({ wallpaper: { portraitUrl: 'Menu/assets/test-phone.webp', landscapeUrl: 'Menu/assets/test-wide.webp' },
    cardBackUrl: 'Menu/assets/test-back.webp', play: { speed: 'fast', confirm: true } });
  assert.equal(h.find(node => node.className === 'kt-background').querySelector('img').src, 'https://example.test/game/Menu/assets/test-phone.webp');
  assert.equal(h.find(node => node.className === 'kt-opponent-card').src, 'https://example.test/game/Menu/assets/test-back.webp');
  h.api.setPreferences({ cardBackUrl: 'https://untrusted.example/back.png' });
  assert.equal(h.find(node => node.className === 'kt-opponent-card').src, 'Menu/assets/table/cards/back.png');
});

test('manual hand ordering changes only the displayed order and survives practice save/resume', () => {
  const h = presentationHarness(); h.api.setPreferences({ play: { sort: false } }); h.api.startPractice({ playerName: 'خالد' });
  const original = clone(h.api.getSnapshot().game.hand);
  h.click(node => node.dataset.ktAction === 'order-hand');
  h.click(node => node.dataset.ktAction === 'order-move' && node.dataset.orderCard === original[0] && node.dataset.direction === '1');
  const expected = [original[1], original[0], ...original.slice(2)];
  const displayed = () => h.find(node => node.className === 'kt-hand').children.map(node => node.dataset.card);
  assert.deepEqual(displayed(), expected);
  assert.deepEqual(clone(h.api.getSnapshot().game.hand), original, 'Engine hand is never reordered');
  h.click(node => node.dataset.ktAction === 'close-modal');
  h.api.hide(); h.api.startPractice({ resume: true, playerName: 'خالد' });
  assert.deepEqual(displayed(), expected);
  assert.deepEqual(clone(h.api.getSnapshot().game.hand), original);
  h.api.setPreferences({ play: { sort: true } }); assert.deepEqual(displayed(), pure.sortedHand(original, true));
});

test('online table sends only a legal action once until acknowledgement and rejects stale/foreign views', () => {
  const h = presentationHarness(), game = engine.newGame(), room = roomOf(game, 0);
  assert.equal(h.api.showOnline(room, 'player0'), true);
  const clocks = h.table.querySelectorAll('.kt-clock');
  assert.equal(clocks.length, 2, 'Phone and desktop use the same online countdown');
  assert.ok(clocks.every(clock => !clock.hidden && clock.textContent === '50 ث'));
  assert.equal(h.api.showOnline(room, 'player1'), false);
  const action = room.game.actions[0]; h.click(node => node.dataset.actionId === action.id);
  assert.equal(h.calls.filter(call => call[0] === 'action').length, 1); assert.equal(h.api.getSnapshot().pending, true);
  h.api.actionFinished(''); assert.equal(h.api.getSnapshot().pending, false);
  engine.play(game, 0, action.id); const newer = roomOf(game, 0); newer.serverTime = newer.turnDeadline - 5000;
  assert.equal(h.api.showOnline(newer, 'player0'), true);
  assert.ok(clocks.every(clock => clock.textContent === '5 ث' && clock.classList.contains('kt-clock-urgent')));
  assert.equal(h.api.showOnline(room, 'player0'), false);
  assert.equal(h.api.getSnapshot().game.version, newer.game.version);
  assert.equal(h.api.hasSave(), false);
  h.api.startPractice();
  assert.ok(clocks.every(clock => clock.hidden), 'Local practice does not show an online countdown');
});

test('hidden online polls update the private view without showing the table or resuming a practice bot', () => {
  const h = presentationHarness(), game = engine.newGame(), room = roomOf(game, 0);
  assert.equal(h.api.showOnline(room, 'player0', { show: false }), true);
  assert.equal(h.api.isVisible(), false); assert.equal(h.table.hidden, true);
  assert.equal(h.api.getSnapshot().game.version, game.version);
  h.api.show(); assert.equal(h.api.isVisible(), true);
  h.api.hide();
  const action = engine.chooseBotAction(game, game.turn); engine.play(game, game.turn, action.id);
  const next = roomOf(game, 0);
  assert.equal(h.api.showOnline(next, 'player0', { show: false }), true);
  assert.equal(h.api.getSnapshot().game.version, game.version);
  assert.equal(h.api.isVisible(), false); assert.equal(h.table.hidden, true);
  h.api.show(); assert.equal(h.table.dataset.version, String(game.version));
  assert.equal(h.api.showOnline(next, 'player0', { show: false }), true);
  assert.equal(h.api.isVisible(), true, 'A non-activating refresh does not hide a visible table');
  h.api.hide(); assert.equal(h.api.showOnline(next, 'player0'), true);
  assert.equal(h.api.isVisible(), true, 'Normal explicit entry preserves the existing default');
});

test('one completed online game is archived once without changing server-owned stats', () => {
  const h = presentationHarness(), game = engine.newGame();
  for (let i = 0; i < 20000 && game.winner < 0; i++) engine.play(game, game.turn, engine.chooseBotAction(game, game.turn).id);
  const room = roomOf(game, 0); room.rankingEligible = true;
  assert.equal(h.api.showOnline(room, 'player0'), true); assert.equal(h.api.getArchive().length, 1);
  assert.equal(h.api.showOnline(room, 'player0'), true); assert.equal(h.api.getArchive().length, 1);
  assert.equal(h.calls.filter(call => call[0] === 'complete').length, 1);
  const archived = h.api.getArchive()[0]; assert.equal(archived.kind, 'online'); assert.equal(archived.ranked, true);
  assert.equal(archived.rounds.length, game.history.length);
  assert.deepEqual(clone(archived.score), game.score);
  assert.equal(h.api.hasSave(), false);
});
