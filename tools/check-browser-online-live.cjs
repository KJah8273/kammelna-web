#!/usr/bin/env node
'use strict';
// Explicit CI gate for the default HTML table against the real Unity service.
// Four fresh isolated guests; one private password room; one completed trick
// plus one next-trick card to verify a real update behind the settings screen.
// No original account, global chat, completed/ranked match, browser download,
// exported tokens, storage-state export, or disabled Chromium sandbox.
// Requires ONLINE_LIVE_TEST=1. Guest profiles remain with zero completed games.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const crypto = require('node:crypto');
const repo = path.resolve(__dirname, '..');
const buildRoot = path.resolve(process.env.WEBGL_ROOT || process.argv[2] || path.join(repo, 'Builds/WebGL'));
const outputDir = path.resolve(process.env.BROWSER_ONLINE_TEST_OUTPUT || process.argv[3] || path.join(repo, 'BuildReports/browser-online-table'));
const executablePath = process.env.CHROME_BIN || '/usr/bin/google-chrome';
const runId = crypto.randomBytes(4).toString('hex');
const password = 'table-' + crypto.randomBytes(12).toString('hex');
const pages = [], contexts = [], secrets = [password];
let browser, server, baseUrl, responseSequence = 0;
const report = {
  startedAt: new Date().toISOString(), runId, passed: false,
  scope: 'Four default browser tables with real isolated UGS guest identities; private password room, actual Sun button, five actual legal card clicks, one full trick plus one next-trick card, redacted views, a real state update behind settings and room cleanup. No completed match, global chat, ranked result or physical-device claim.',
  clients: 4, nativeClients: 0, chromiumSandbox: true, browserDownloaded: false,
  steps: [], screenshots: [], console: [], pageErrors: [], httpErrors: [], failedRequests: [], nativeRequests: [], cleanup: [],
  authenticationResponses: [], authenticationSessions: [], recoveredAuthenticationErrors: []
};
function redact(value) {
  let text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const secret of secrets) text = text.split(secret).join('[redacted]');
  return text.replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, '[redacted-token]');
}
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
async function step(name, operation) {
  const began = Date.now();
  try { const details = await operation(); report.steps.push({ name, passed: true, milliseconds: Date.now() - began, ...details }); console.log('PASS ' + name); }
  catch (error) { report.steps.push({ name, passed: false, milliseconds: Date.now() - began, error: redact(error.message) }); throw error; }
}
function observe(page, client) {
  page.on('console', message => report.console.push({ client, type: message.type(), text: redact(message.text()) }));
  page.on('pageerror', error => report.pageErrors.push({ client, message: redact(error.message) }));
  page.on('response', response => {
    const observation = { client, sequence: ++responseSequence, at: Date.now(), method: response.request().method(), status: response.status(), url: response.url() };
    if (observation.status >= 400) report.httpErrors.push(observation);
    // Record metadata only, never request bodies, session tokens or responses.
    if (observation.method === 'POST' && /^https:\/\/player-auth\.services\.api\.unity\.com\/v1\/authentication\/(?:anonymous|session-token)$/.test(observation.url))
      report.authenticationResponses.push(observation);
  });
  page.on('requestfailed', request => report.failedRequests.push({ client, url: request.url(), failure: request.failure()?.errorText || '' }));
  page.on('request', request => { if (new URL(request.url()).pathname.includes('/Build/')) report.nativeRequests.push({ client, url: request.url() }); });
}
async function serve() {
  assert.ok(fs.existsSync(path.join(buildRoot, 'Menu/table.js')), 'Packaged browser table is required');
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
  server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
      const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
      if (pathname === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      const file = path.resolve(buildRoot, '.' + (pathname === '/' ? '/index.html' : pathname));
      if (!file.startsWith(buildRoot + path.sep)) { res.writeHead(403); res.end(); return; }
      const stat = await fsp.stat(file); if (!stat.isFile()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Content-Length': stat.size, 'Cache-Control': 'no-store' });
      if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (error) { res.writeHead(error.code === 'ENOENT' ? 404 : 500); res.end(); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  baseUrl = `http://127.0.0.1:${server.address().port}/`;
}
async function shot(page, name) {
  const file = name + '.png';
  const bytes = await page.screenshot({ path: path.join(outputDir, file), animations: 'disabled' });
  report.screenshots.push({ file, bytes: bytes.length, sha256: hash(bytes) });
}
function assertRuntime() {
  assert.deepEqual(report.pageErrors, [], 'Unexpected browser exception');
  const recovered = new Set();
  for (const session of report.authenticationSessions) {
    if (!session.succeeded) continue;
    const responses = report.authenticationResponses.filter(item => item.client === session.client && item.sequence > session.startSequence && item.sequence <= session.endSequence);
    if (responses.length < 2 || responses.length > 3) continue;
    const last = responses[responses.length - 1];
    if (last.status < 200 || last.status >= 300) continue;
    const preceding = responses.slice(0, -1);
    if (!preceding.every(item => item.url === last.url && [429, 500, 502, 503, 504].includes(item.status))) continue;
    for (const item of preceding) recovered.add(item.sequence);
  }
  // Only this explicit ensureSession call's bounded auth retries can recover.
  // Every error remains in the evidence; failures in assets, Cloud Code,
  // expired sessions, uncertain network requests or later logins still fail.
  report.recoveredAuthenticationErrors = report.httpErrors.filter(item => recovered.has(item.sequence));
  assert.deepEqual(report.httpErrors.filter(item => !recovered.has(item.sequence)), [], 'Unexpected asset/service HTTP error');
  assert.deepEqual(report.failedRequests.filter(item => !/ERR_ABORTED/.test(item.failure)), [], 'Unexpected failed browser request');
  assert.deepEqual(report.nativeRequests, [], 'The default table must not download the Unity runtime');
}
async function createGuestSession(client) {
  const session = { client, startSequence: responseSequence, startedAt: Date.now(), succeeded: false };
  report.authenticationSessions.push(session);
  try {
    await pages[client].evaluate(name => window.KammelnaServices.ensureSession(name), `فحص طاولة ${runId} ${client + 1}`);
    assert.ok((await state(pages[client])).user?.id, 'Authentication must establish a real guest identity');
    session.succeeded = true;
  } finally {
    session.endSequence = responseSequence;
    session.finishedAt = Date.now();
  }
}
function assertPrivate(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!['hands', 'stock', 'password', 'hash', 'salt', 'receipts', 'limits', 'matchPlayers', 'buyerHadAce'].includes(key), 'Private field leaked: ' + key);
    assertPrivate(child);
  }
}
const state = page => page.evaluate(() => window.KammelnaServices.getState());
const refresh = page => page.evaluate(() => window.KammelnaServices.refresh());
const request = (page, route, body = {}) => page.evaluate(({ route, body }) => window.KammelnaServices.request(route, body), { route, body });
async function waitView(page, version) {
  await page.waitForFunction(version => {
    const snapshot = window.KammelnaTable?.getSnapshot();
    return window.KammelnaTable?.isVisible() && snapshot?.mode === 'online' && snapshot.game.version === version;
  }, version, { timeout: 20000 });
  await page.locator('#kammelna-table[data-mode="online"]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#kammelna-lobby').isVisible(), false);
}
async function inspectPrivatePresentation(page, expected) {
  const snapshot = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  assertPrivate(snapshot.game); assertPrivate(expected.room.game);
  assert.equal(snapshot.seat, expected.room.seat);
  assert.equal(snapshot.game.version, expected.room.game.version);
  assert.deepEqual(snapshot.game.hand, expected.room.game.hand);
  const visibleHand = await page.locator('#kammelna-table .kt-hand-card').evaluateAll(nodes => nodes.map(node => node.dataset.card));
  assert.deepEqual(visibleHand.slice().sort(), expected.room.game.hand.slice().sort());
  const legalCards = expected.room.game.actions.filter(action => action.kind === 'card').map(action => action.card).sort();
  const enabled = await page.locator('#kammelna-table .kt-hand-card:not(:disabled)').evaluateAll(nodes => nodes.map(node => node.dataset.card).sort());
  assert.deepEqual(enabled, legalCards, 'Only the owning seat has legal card controls');
  const publicCards = new Set([...expected.room.game.hand, expected.room.game.upcard,
    ...(expected.room.game.trick || []).map(card => card.card), ...(expected.room.game.lastTrick?.cards || []).map(card => card.card)]);
  const frontCards = await page.locator('#kammelna-table img').evaluateAll(nodes => nodes.map(node => {
    const match = new URL(node.src).pathname.match(/\/cards\/([cdhs](?:7|8|9|10|j|q|k|a))\.png$/);
    return match && match[1];
  }).filter(Boolean));
  for (const card of frontCards) assert.ok(publicCards.has(card), 'DOM must not include an opponent private card front');
  return { seat: snapshot.seat, version: snapshot.game.version, privateCards: visibleHand.length, legalCardButtons: enabled.length };
}
async function refreshAll(version) {
  const states = await Promise.all(pages.map(refresh));
  for (const page of pages) await waitView(page, version);
  return states;
}

async function main() {
  await fsp.mkdir(outputDir, { recursive: true });
  try {
    assert.ok(/^(1|true)$/i.test(process.env.ONLINE_LIVE_TEST || ''), 'Set ONLINE_LIVE_TEST=1 for this explicit four-guest live test');
    assert.ok(fs.existsSync(executablePath), 'Use an installed Chrome via CHROME_BIN');
    await serve();
    await step('four isolated default browser tables load without Unity or automatic guest creation', async () => {
      const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
      browser = await chromium.launch({ executablePath, headless: true, chromiumSandbox: true }); report.browserVersion = browser.version();
      for (let i = 0; i < 4; i++) {
        const context = await browser.newContext({ viewport: i === 0 ? { width: 1440, height: 900 } : { width: 709, height: 1536 }, deviceScaleFactor: 1, locale: 'ar', hasTouch: i !== 0, reducedMotion: 'reduce' });
        contexts.push(context); const page = await context.newPage(); pages.push(page); observe(page, i); page.setDefaultTimeout(20000);
        await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => window.KammelnaTable && window.KammelnaServices && window.kammelnaStatus?.browserReady === true);
        assert.equal(await page.evaluate(() => window.KammelnaUseBrowserTable), true);
        assert.equal(await page.evaluate(() => !!window.kammelnaUnity), false);
        assert.equal(await page.evaluate(() => window.KammelnaServices.getState().user), null);
        await page.evaluate(() => window.KammelnaPreferences.update({ sound: { all: false }, play: { confirm: false, reducedMotion: true } }));
      }
      assertRuntime(); return { contexts: 4, nativeDownloads: 0, freshGuestsBeforeExplicitSession: 0 };
    });
    await step('four actual guests create and join a private password room', async () => {
      for (let i = 0; i < 4; i++) await createGuestSession(i);
      const created = await request(pages[0], '/rooms/create', { name: `فحص طاولة ${runId}`, gameType: 'baloot', visibility: 'private', password });
      report.roomCode = created.room.code;
      for (let i = 1; i < 4; i++) await request(pages[i], '/rooms/join', { code: created.room.code, password });
      const snapshots = await Promise.all(pages.map(refresh));
      assert.equal(new Set(snapshots.map(snapshot => snapshot.user.id)).size, 4);
      for (let i = 0; i < 4; i++) {
        const value = snapshots[i]; assertPrivate(value.room); assert.equal(value.room.seat, i);
        assert.equal(value.room.visibility, 'private'); assert.equal(value.room.locked, true);
        assert.equal(value.room.players.filter(player => !player.bot).length, 4);
        assert.equal(value.user.stats.games, 0);
        await pages[i].evaluate(() => window.KammelnaOnline.getLobbyCallbacks().onCreateRoom());
        await pages[i].getByRole('heading', { name: 'غرفتك', exact: true }).waitFor();
        await pages[i].evaluate(() => window.KammelnaServices.stopPolling());
      }
      return { guests: 4, humanSeats: 4, visibility: 'private', passwordRequired: true };
    });
    await step('the real start button opens four private hands in the browser table', async () => {
      await pages[0].getByRole('button', { name: 'ابدأ بأربعة لاعبين', exact: true }).click();
      await pages[0].waitForFunction(() => !!window.KammelnaServices.getState().room?.game);
      const states = await refreshAll(1);
      const cards = states.flatMap(snapshot => snapshot.room.game.hand);
      assert.equal(cards.length, 20); assert.equal(new Set(cards).size, 20);
      const observations = [];
      for (let i = 0; i < 4; i++) observations.push(await inspectPrivatePresentation(pages[i], states[i]));
      await shot(pages[0], '01-desktop-own-five-cards'); await shot(pages[1], '02-portrait-own-five-cards');
      assertRuntime(); return { distinctPrivateCards: 20, observations };
    });
    await step('the actual Sun button buys the hand and distributes 32 distinct cards', async () => {
      const initial = await state(pages[0]); const action = initial.room.game.actions.find(item => item.kind === 'sun'); assert.ok(action);
      await pages[0].locator(`#kammelna-table button[data-kt-action="move"][data-action-id="${action.id}"]`).click();
      await pages[0].waitForFunction(() => window.KammelnaServices.getState().room?.game?.version === 2);
      await pages[0].waitForFunction(() => window.KammelnaTable.getSnapshot()?.pending === false);
      const states = await refreshAll(2);
      assert.ok(states.every(snapshot => snapshot.room.game.phase === 'playing'));
      const cards = states.flatMap(snapshot => snapshot.room.game.hand); assert.equal(cards.length, 32); assert.equal(new Set(cards).size, 32);
      for (let i = 0; i < 4; i++) await inspectPrivatePresentation(pages[i], states[i]);
      await shot(pages[0], '03-desktop-own-eight-cards'); await shot(pages[1], '04-portrait-own-eight-cards');
      return { version: 2, distinctPrivateCards: 32, contract: 'sun', source: 'visible bid button click' };
    });
    await step('four visible legal card clicks complete one authoritative trick', async () => {
      report.cardActions = [];
      for (let i = 0; i < 4; i++) {
        const current = await refresh(pages[i]); await waitView(pages[i], i + 2);
        assert.equal(current.room.game.turn, current.room.seat);
        const action = current.room.game.actions.find(item => item.kind === 'card'); assert.ok(action);
        const control = pages[i].locator(`#kammelna-table .kt-hand-card[data-card="${action.card}"]`);
        assert.equal(await control.isEnabled(), true); await control.click();
        await pages[i].waitForFunction(version => window.KammelnaServices.getState().room?.game?.version === version, i + 3);
        await pages[i].waitForFunction(() => window.KammelnaTable.getSnapshot()?.pending === false);
        report.cardActions.push({ seat: current.room.seat, card: action.card, oldVersion: i + 2, newVersion: i + 3, source: 'visible card button click' });
      }
      const states = await refreshAll(6);
      const common = snapshot => ({ version: snapshot.room.game.version, score: snapshot.room.game.score, contract: snapshot.room.game.contract,
        turn: snapshot.room.game.turn, lastTrick: snapshot.room.game.lastTrick, tricksDone: snapshot.room.game.tricksDone, counts: snapshot.room.game.counts });
      for (let i = 1; i < 4; i++) assert.deepEqual(common(states[i]), common(states[0]));
      assert.equal(states[0].room.game.lastTrick.cards.length, 4); assert.equal(states[0].room.game.tricksDone, 1);
      assert.deepEqual(states[0].room.game.counts, [7, 7, 7, 7]);
      const remaining = states.flatMap(snapshot => snapshot.room.game.hand); assert.equal(new Set(remaining).size, 28);
      for (const action of report.cardActions) assert.equal(remaining.includes(action.card), false);
      for (let i = 0; i < 4; i++) {
        await inspectPrivatePresentation(pages[i], states[i]);
        assert.equal(states[i].room.game.winner, -1); assert.equal(states[i].user.stats.games, 0);
        assert.equal(states[i].room.autoMoves.length, 0, 'No timeout or bot replacement should be needed');
      }
      await shot(pages[0], '05-desktop-completed-trick'); await shot(pages[1], '06-portrait-completed-trick');
      assertRuntime(); return { version: 6, completedTricks: 1, handCounts: [7, 7, 7, 7], actualCardClicks: 4, rankedGamesAdded: 0 };
    });
    await step('settings preserve a hidden table while a real next-trick card advances its state', async () => {
      const before = await state(pages[0]);
      assert.equal(before.room.game.version, 6);
      const actingClient = before.room.game.turn;
      // The client under settings must not own this move. Prefer desktop as the
      // hidden client, except when desktop is the current trick winner.
      const hiddenClient = actingClient === 0 ? 1 : 0;
      const hiddenPage = pages[hiddenClient], actingPage = pages[actingClient];
      await hiddenPage.locator('.kt-header [data-kt-action="settings"]:visible, .kt-sidebar [data-kt-action="settings"]:visible').click();
      await hiddenPage.locator('#kammelna-interface[data-page="settings"]').waitFor({ state: 'visible' });
      assert.equal(await hiddenPage.locator('#kammelna-table').isVisible(), false);
      assert.equal(await hiddenPage.evaluate(() => window.KammelnaTable.getSnapshot().game.version), 6);

      const current = await refresh(actingPage); await waitView(actingPage, 6);
      assert.equal(current.room.seat, actingClient);
      assert.equal(current.room.game.turn, actingClient);
      const action = current.room.game.actions.find(item => item.kind === 'card'); assert.ok(action);
      const card = actingPage.locator(`#kammelna-table .kt-hand-card[data-card="${action.card}"]`);
      assert.equal(await card.isEnabled(), true); await card.click();
      await actingPage.waitForFunction(() => window.KammelnaServices.getState().room?.game?.version === 7);
      await actingPage.waitForFunction(() => window.KammelnaTable.getSnapshot()?.pending === false);
      report.cardActions.push({ seat: actingClient, card: action.card, oldVersion: 6, newVersion: 7,
        source: 'visible next-trick card button while another client has settings open' });

      const updated = await refresh(hiddenPage);
      await hiddenPage.waitForFunction(() => window.KammelnaTable.getSnapshot()?.game.version === 7);
      assert.equal(updated.room.matchId, before.room.matchId);
      assert.equal(updated.room.game.version, 7);
      assert.equal(updated.room.game.tricksDone, 1);
      assert.equal(updated.room.game.trick.length, 1);
      assert.equal(updated.room.game.winner, -1);
      assert.equal(updated.user.stats.games, 0);
      assert.equal(await hiddenPage.locator('#kammelna-table').isVisible(), false, 'A changed server snapshot must not uncover the table');
      assert.equal(await hiddenPage.locator('#kammelna-interface[data-page="settings"]').isVisible(), true);
      const hiddenSnapshot = await hiddenPage.evaluate(() => window.KammelnaTable.getSnapshot());
      assertPrivate(hiddenSnapshot.game); assert.deepEqual(hiddenSnapshot.game.hand, updated.room.game.hand);
      await shot(hiddenPage, '07-settings-during-real-online-update');
      await hiddenPage.locator('#kammelna-interface .ki-back').click(); await waitView(hiddenPage, 7);
      await inspectPrivatePresentation(hiddenPage, updated);
      await shot(hiddenPage, '08-return-to-updated-online-table');
      assertRuntime(); return { hiddenClient, actingClient, oldVersion: 6, updatedVersion: 7,
        completedTricks: 1, nextTrickCards: 1, actualCardClicks: report.cardActions.length, overlayPreserved: true };
    });
    report.passed = true;
  } catch (error) {
    report.error = redact(error.stack || error.message); console.error(redact(error.message)); process.exitCode = 1;
  } finally {
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i]; if (page.isClosed()) continue;
      try {
        const hasUser = await page.evaluate(() => { window.KammelnaServices?.stopPolling(); return !!window.KammelnaServices?.getState().user; });
        if (hasUser) { const left = await request(page, '/rooms/leave'); assert.equal(left.room, null); report.cleanup.push({ client: i, leftRoom: true, completedGames: left.user.stats.games }); }
      } catch (error) { report.cleanup.push({ client: i, leftRoom: false, error: redact(error.message) }); report.passed = false; process.exitCode = 1; }
    }
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    report.finishedAt = new Date().toISOString();
    report.notes = ['Four temporary guest profiles remain; no session token or browser storage state was exported.', 'The temporary private room is removed when the last human leaves. No global message or completed ranked game was written.', 'Every bid/card action in the gameplay steps came from an actual visible default-table control.', 'This gate exercises the default browser table; the separate native gate covers the unchanged compiled Unity player.'];
    await fsp.writeFile(path.join(outputDir, 'report.json'), redact(JSON.stringify(report, null, 2)) + '\n');
    console.log(JSON.stringify({ passed: report.passed, outputDir, steps: report.steps.length }, null, 2));
  }
}
main().catch(error => { console.error(redact(error.message)); process.exitCode = 1; });
