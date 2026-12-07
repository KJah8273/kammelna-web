#!/usr/bin/env node
"use strict";

// Real browser checks of the default free interface and browser table. A fresh
// isolated profile is used, and every non-local request is blocked. No account,
// real room, global chat or ranked result is created by this gate.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");

const projectRoot = path.resolve(__dirname, "..");
const buildRoot = path.resolve(process.argv[2] || path.join(projectRoot, "Builds/WebGL"));
const outputDir = path.resolve(process.argv[3] || path.join(projectRoot, "BuildReports/free-interface-live"));
const chromePath = process.env.CHROME_BIN || "/usr/bin/google-chrome";
const report = {
  startedAtUtc: new Date().toISOString(), passed: false,
  scope: "Default browser interface and actual local Baloot table: settings, free cosmetics, profile editing, persistence, phone/tablet portrait/landscape viewport rotation, touch controls, legal actions, local match and native-free startup. Chromium viewport checks; no physical iPhone/iPad or Safari claim, real account, online room or ranked match.",
  chromiumSandbox: true, browserDownloaded: false, steps: [], screenshots: [],
  pageErrors: [], httpErrors: [], failedRequests: [], externalRequests: [], nativeRequests: [], console: [], touchSelections: []
};
let browser, server, page, context, noWebglContext;

async function step(name, operation) {
  const started = Date.now();
  try {
    const details = await operation();
    report.steps.push({ name, passed: true, durationMs: Date.now() - started, ...(details ? { details } : {}) });
    process.stdout.write(`PASS ${name}\n`);
    return details;
  } catch (error) {
    report.steps.push({ name, passed: false, durationMs: Date.now() - started, error: error.stack || error.message });
    process.stderr.write(`FAIL ${name}\n${error.stack || error.message}\n`);
    throw error;
  }
}

async function serve() {
  const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".json": "application/json", ".wasm": "application/wasm",
    ".data": "application/octet-stream", ".ttf": "font/ttf", ".otf": "font/otf", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };
  server = http.createServer(async (request, response) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405); response.end(); return; }
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
      const file = path.resolve(buildRoot, "." + (pathname === "/" ? "/index.html" : pathname));
      if (!file.startsWith(buildRoot + path.sep)) { response.writeHead(403); response.end(); return; }
      const stat = await fsp.stat(file);
      if (!stat.isFile()) { response.writeHead(404); response.end(); return; }
      let extension = path.extname(file), encoding;
      if (extension === ".gz") { encoding = "gzip"; extension = path.extname(file.slice(0, -3)); }
      response.writeHead(200, { "Content-Type": mime[extension] || "application/octet-stream", "Content-Length": stat.size,
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(encoding ? { "Content-Encoding": encoding } : {}) });
      if (request.method === "HEAD") response.end();
      else fs.createReadStream(file).on("error", () => response.destroy()).pipe(response);
    } catch (error) { response.writeHead(error.code === "ENOENT" ? 404 : 500); response.end(); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  return `http://127.0.0.1:${server.address().port}/`;
}

function observe(target, scenario) {
  target.on("request", request => {
    if (new URL(request.url()).pathname.includes("/Build/")) report.nativeRequests.push({ scenario, url: request.url() });
  });
  target.on("pageerror", error => report.pageErrors.push({ scenario, message: error.message, stack: error.stack }));
  target.on("response", response => { if (response.status() >= 400) report.httpErrors.push({ scenario, status: response.status(), url: response.url() }); });
  target.on("requestfailed", request => report.failedRequests.push({ scenario, url: request.url(), failure: request.failure() }));
  target.on("console", message => {
    if (message.type() === "error" || message.type() === "warning") report.console.push({ scenario, type: message.type(), text: message.text() });
  });
}

async function localOnly(target, baseUrl) {
  const origin = new URL(baseUrl).origin;
  await target.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin || url.protocol === "data:" || url.protocol === "blob:") return route.continue();
    report.externalRequests.push({ method: route.request().method(), url: route.request().url() });
    return route.abort("blockedbyclient");
  });
}

function assertRuntime() {
  assert.deepEqual(report.pageErrors, [], "Browser JavaScript threw an exception");
  assert.deepEqual(report.httpErrors, [], "A browser asset returned an HTTP error");
  assert.deepEqual(report.externalRequests, [], "Offline interface attempted external access");
  assert.deepEqual(report.nativeRequests, [], "Default browser play must not download the Unity runtime");
  const failed = report.failedRequests.filter(item => !/ERR_ABORTED|NS_BINDING_ABORTED/.test(item.failure?.errorText || ""));
  assert.deepEqual(failed, [], "An interface asset failed to load");
}

async function shot(name, target = page) {
  const file = name + ".png";
  const bytes = await target.screenshot({ path: path.join(outputDir, file), animations: "disabled" });
  report.screenshots.push({ file, bytes: bytes.length, sha256: crypto.createHash("sha256").update(bytes).digest("hex"), viewport: target.viewportSize() });
}

async function ready(target) {
  await target.waitForFunction(() => !!window.KammelnaInterface && !!window.KammelnaTable && !!window.KammelnaPreferences,
    null, { timeout: 60000 });
  await target.locator("#kammelna-lobby").waitFor({ state: "visible", timeout: 60000 });
  await target.waitForFunction(() => document.querySelector(".kl-play")?.getAttribute("aria-disabled") !== "true", null, { timeout: 60000 });
}

async function openSettings() {
  await page.locator('.kl-header-button[data-action="more"]').click();
  await page.locator("#ki-more-menu").getByRole("button", { name: "الإعدادات", exact: true }).click();
  await page.locator('#kammelna-interface[data-page="settings"]').waitFor({ state: "visible" });
}

async function closeInterface() {
  await page.locator(".ki-header .ki-back").click();
  await page.locator("#kammelna-interface").waitFor({ state: "hidden" });
}

async function chooseCatalog(tab, id) {
  await page.locator(".ki-tabs").getByRole("button", { name: tab, exact: true }).click();
  await page.locator(`[data-use="${id}"]`).click();
  assert.equal(await page.locator(`[data-use="${id}"]`).isDisabled(), true);
  assert.equal(await page.locator(`[data-use="${id}"]`).innerText(), "مستخدم حالياً");
}

async function startPractice() {
  await page.locator(".kl-play").click();
  await page.locator(".ko-mode-choices").waitFor({ state: "visible" });
  await page.getByRole("button", { name: "تدريب محلي", exact: true }).click();
  await page.locator("#kammelna-table").waitFor({ state: "visible" });
}

async function main() {
  await fsp.mkdir(outputDir, { recursive: true });
  try {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
    const url = await serve();
    assert.ok(fs.existsSync(chromePath), "Installed Chrome is required; this script never downloads a browser");
    browser = await chromium.launch({ executablePath: chromePath, headless: true, chromiumSandbox: true });
    report.browserVersion = browser.version();
    context = await browser.newContext({ viewport: { width: 709, height: 1536 }, deviceScaleFactor: 1, locale: "ar", hasTouch: true, reducedMotion: "reduce" });
    await localOnly(context, url);
    page = await context.newPage(); page.setDefaultTimeout(20000); observe(page, "default-interface");

    await step("Default interface starts without creating an online account", async () => {
      await page.goto(url, { waitUntil: "load" }); await ready(page);
      assert.equal(await page.evaluate(() => window.KammelnaServices.getState().user), null);
      assert.equal(await page.evaluate(() => window.KammelnaTable.hasSave()), false);
      await shot("01-default-lobby"); assertRuntime();
    });

    await step("More opens screenshot-guided settings with working preferences", async () => {
      await openSettings();
      for (const label of ["الخصوصية", "تصميم الورق", "تصميم خلفية الجلسة", "تحكم اللعب", "تحكم الصوت", "الحسابات"])
        assert.ok((await page.locator(".ki-body").innerText()).includes(label), label);
      await page.getByRole("checkbox", { name: "تأكيد الورقة قبل لعبها", exact: true }).check();
      await page.getByRole("checkbox", { name: "كل الأصوات", exact: true }).uncheck();
      await page.getByRole("combobox", { name: "سرعة التدريب المحلي", exact: true }).selectOption("fast");
      const state = await page.evaluate(() => window.KammelnaPreferences.get());
      assert.equal(state.play.confirm, true); assert.equal(state.sound.all, false); assert.equal(state.play.speed, "fast");
      await shot("02-settings-portrait");
      await closeInterface();
    });

    await step("Recovered wallpaper and card design are permanently free and equip through the UI", async () => {
      await page.locator('.kl-nav-button[data-action="store"]').click();
      await page.locator('#kammelna-interface[data-page="store"]').waitFor({ state: "visible" });
      const catalog = await page.evaluate(() => ({ wallpapers: window.KammelnaCatalog.wallpapers, cardBacks: window.KammelnaCatalog.cardBacks, patterns: window.KammelnaCatalog.patterns }));
      assert.ok(catalog.wallpapers.length >= 7); assert.ok(catalog.cardBacks.length >= 3);
      assert.ok(Object.values(catalog).flat().every(item => item.free === true));
      await page.locator('[data-item="train-red"]').click();
      await page.locator(".ki-preview-layer").waitFor({ state: "visible" });
      assert.notEqual(await page.evaluate(() => window.KammelnaPreferences.get().appearance.wallpaperId), "train-red", "Preview must not equip before confirmation");
      await page.locator(".ki-preview-layer").getByRole("button", { name: "أفقي", exact: true }).click();
      await page.waitForFunction(() => { const image = document.querySelector(".ki-preview-image"); return image?.complete && image.naturalWidth > 0 && image.dataset.orientation === "landscape"; });
      await shot("03-wallpaper-preview");
      await page.locator(".ki-preview-layer").getByRole("button", { name: "استخدام", exact: true }).click();
      assert.equal(await page.evaluate(() => window.KammelnaPreferences.get().appearance.wallpaperId), "train-red");
      await chooseCatalog("تصاميم الورق", "ornate-blue");
      await shot("04-free-card-designs"); await closeInterface();
      return { wallpapers: catalog.wallpapers.length, cardBacks: catalog.cardBacks.length, patterns: catalog.patterns.length, selectedWallpaper: "train-red", selectedCardBack: "ornate-blue" };
    });

    await step("Profile name, biography, title, uploaded avatar and free pattern are saved", async () => {
      await openSettings();
      await page.locator(".ki-profile-edit").click();
      await page.locator('.ki-profile-form [name="playerName"]').fill("اختبار الواجهة");
      await page.locator('.ki-profile-form [name="bio"]').fill("ملف محلي لاختبار حفظ التصاميم.");
      await page.locator('.ki-profile-form [name="title"]').fill("محب البلوت");
      await page.locator(".ki-profile-form").getByRole("button", { name: "حفظ", exact: true }).click();
      await page.waitForFunction(() => window.KammelnaLobby.getPlayerName() === "اختبار الواجهة");
      await page.locator(".ki-file-input").setInputFiles(path.join(buildRoot, "Menu/assets/recovered/avatars/avatar1.webp"));
      await page.waitForFunction(() => window.KammelnaPreferences.get().appearance.avatarImage.startsWith("data:image/"));
      await page.locator('[data-pattern="gold"]').click();
      assert.equal(await page.locator('[data-pattern="gold"]').getAttribute("aria-pressed"), "true");
      await shot("05-profile-editor"); await closeInterface();
      const settings = await page.evaluate(() => window.KammelnaPreferences.get());
      assert.equal(settings.profile.bio, "ملف محلي لاختبار حفظ التصاميم."); assert.equal(settings.appearance.title, "محب البلوت");
      assert.equal(settings.appearance.patternId, "gold"); assert.equal(await page.evaluate(() => window.KammelnaServices.getState().user), null);
      const pattern = await page.locator(".kl-profile").evaluate(element => getComputedStyle(element, "::after").backgroundImage);
      assert.match(pattern, /recovered\/patterns\/gold\.webp/);
    });

    // Actual table assertions and match completion follow the table's public
    // read-only state and visible legal-action controls, never a test-only win.
    await step("Selected artwork appears on the actual playable table in both orientations", verifyTableAppearance);
    await step("Phone and tablet rotations preserve the live hand with reachable touch controls and settings", verifyResponsiveViewports);
    await step("Saved profile, artwork and current local hand survive reload", verifyReload);
    await step("A complete local match finishes through legal player actions and records its result", completeLocalMatch);
    await step("Default training remains playable when WebGL is unavailable", () => verifyNoWebgl(url));
    assertRuntime(); report.passed = true;
  } catch (error) {
    report.error = error.stack || error.message; process.exitCode = 1;
    if (page && !page.isClosed()) {
      try {
        report.failureLayout = await page.evaluate(() => ({
          viewport: { width: innerWidth, height: innerHeight },
          document: { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight },
          elements: Array.from(document.querySelectorAll('#kammelna-interface,.ki-shell,.ki-header,.ki-notice,.ki-body,.ki-footer,.ki-settings-column,.ki-switch,#kammelna-table,.kt-stage,.kt-hand,.kt-hand-card,.kl-stage,.kl-resume')).map(element => {
            const style = getComputedStyle(element), rect = element.getBoundingClientRect();
            return { tag: element.tagName, id: element.id, className: element.className, label: element.getAttribute('aria-label'), hidden: element.hidden,
              rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom },
              clientWidth: element.clientWidth, clientHeight: element.clientHeight, scrollWidth: element.scrollWidth, scrollHeight: element.scrollHeight,
              scrollTop: element.scrollTop, scrollLeft: element.scrollLeft,
              style: { display: style.display, height: style.height, minHeight: style.minHeight, maxHeight: style.maxHeight,
                overflowX: style.overflowX, overflowY: style.overflowY, gridRow: style.gridRow, gridTemplateRows: style.gridTemplateRows } };
          })
        }));
      } catch (diagnosticError) { report.failureLayoutError = diagnosticError.message; }
      try { await shot("failure"); } catch (_) {}
    }
  } finally {
    if (noWebglContext) await noWebglContext.close().catch(() => {});
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise(resolve => server.close(resolve));
    report.finishedAtUtc = new Date().toISOString();
    await fsp.writeFile(path.join(outputDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
    process.stdout.write(`Free interface browser test ${report.passed ? "passed" : "failed"}; report: ${path.join(outputDir, "report.json")}\n`);
  }
}

async function verifyTableAppearance() {
  await startPractice();
  await page.waitForFunction(() => Array.from(document.querySelectorAll("#kammelna-table img")).every(image => image.complete && image.naturalWidth > 0));
  const state = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  assert.equal(state.mode, "practice"); assert.equal(state.seat, 0); assert.equal(state.game.hand.length, 5);
  assert.equal(await page.locator(".kt-hand-card").count(), 5);
  const selected = await page.evaluate(() => {
    const wall = window.KammelnaCatalog.wallpapers.find(item => item.id === "train-red");
    const back = window.KammelnaCatalog.cardBacks.find(item => item.id === "ornate-blue");
    return { portrait: wall.portrait, landscape: wall.landscape, back: back.image };
  });
  await page.waitForFunction(expected => document.querySelector(".kt-background img")?.currentSrc.endsWith("/Menu/assets/" + expected), selected.portrait);
  const backs = await page.locator(".kt-opponent-card").evaluateAll(images => images.map(image => ({ src: image.currentSrc, loaded: image.complete && image.naturalWidth > 0 })));
  assert.ok(backs.length > 0); assert.ok(backs.every(image => image.loaded && image.src.endsWith("/Menu/assets/" + selected.back)));
  assert.equal(await page.locator(".kt-seat-0 .kt-avatar").getAttribute("src"), await page.evaluate(() => window.KammelnaPreferences.get().appearance.avatarImage));
  assert.equal(await page.locator("#kammelna-table").evaluate(element => element.classList.contains("kt-muted")), true);
  await shot("06-table-portrait-recovered-art");
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.waitForFunction(expected => { const image = document.querySelector(".kt-background img"); return image?.complete && image.naturalWidth > 0 && image.currentSrc.endsWith("/Menu/assets/" + expected); }, selected.landscape);
  await shot("07-table-landscape-recovered-art");
  assert.equal(await page.locator(".kt-hand-card").count(), 5);
  await page.setViewportSize({ width: 709, height: 1536 });
  await page.waitForFunction(expected => document.querySelector(".kt-background img")?.currentSrc.endsWith("/Menu/assets/" + expected), selected.portrait);
  assertRuntime();
  return { initialCards: 5, wallpaper: selected, opponentBacks: backs.length, uploadedAvatarVisible: true, orientations: ["portrait", "landscape"] };
}

async function controlBounds(selector, label, minimum = { width: 30, height: 30 }) {
  const measured = await page.locator(selector).evaluateAll(elements => elements.filter(element => {
    const style = getComputedStyle(element);
    return element.getClientRects().length && style.visibility !== "hidden" && style.display !== "none";
  }).map(element => {
    const rect = element.getBoundingClientRect();
    let exposed = null, touchPatch = null;
    // Fanned cards overlap intentionally. A point must belong to this actual
    // control, not merely to its bounding box or a card painted above it.
    for (const y of [.5, .25, .75, .1, .9]) {
      for (const x of [.5, .25, .75, .1, .9]) {
        const point = { x: rect.left + rect.width * x, y: rect.top + rect.height * y };
        const hit = document.elementFromPoint(point.x, point.y);
        if (hit && (hit === element || element.contains(hit))) { exposed = point; break; }
      }
      if (exposed) break;
    }
    // A single exposed pixel is insufficient for an overlapping card fan.
    // Require a small contiguous patch sampled at its corners, edges and
    // center; it must hit this card, not an adjacent card or bottom control.
    if (element.dataset.card) {
      const halfWidth = 10, halfHeight = 14;
      const hitsCard = (x, y) => {
        const hit = document.elementFromPoint(x, y);
        return hit && (hit === element || element.contains(hit));
      };
      for (let y = rect.top + halfHeight + 2; y <= rect.bottom - halfHeight - 2 && !touchPatch; y += 8) {
        for (let x = rect.left + halfWidth + 2; x <= rect.right - halfWidth - 2; x += 4) {
          if ([-halfHeight, 0, halfHeight].every(dy => [-halfWidth, 0, halfWidth].every(dx => hitsCard(x + dx, y + dy)))) {
            touchPatch = { x, y, width: halfWidth * 2, height: halfHeight * 2 }; exposed = { x, y }; break;
          }
        }
      }
    }
    return { text: element.getAttribute("aria-label") || element.textContent.trim(), card: element.dataset.card || null,
      action: element.dataset.ktAction || element.dataset.action || null,
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom }, exposed, touchPatch };
  }));
  assert.ok(measured.length, label + ": no visible controls");
  const viewport = page.viewportSize();
  for (const control of measured) {
    const detail = label + ": " + (control.card || control.action || control.text) + " " + JSON.stringify(control.rect);
    assert.ok(control.rect.width >= minimum.width && control.rect.height >= minimum.height, detail + " is too small");
    assert.ok(control.rect.x >= -1 && control.rect.y >= -1 && control.rect.right <= viewport.width + 1 && control.rect.bottom <= viewport.height + 1, detail + " is clipped by the viewport");
    assert.ok(control.exposed, detail + " has no exposed touch point");
    if (control.card) assert.ok(control.touchPatch, detail + " has no usable exposed card patch");
  }
  return measured;
}

async function noHorizontalOverflow(label) {
  const sizes = await page.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
  assert.ok(sizes.document <= sizes.viewport + 1 && sizes.body <= sizes.viewport + 1, label + " has horizontal overflow: " + JSON.stringify(sizes));
}

async function sameLiveHand(expected, label) {
  const actual = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  assert.equal(actual.mode, "practice", label); assert.equal(actual.seat, expected.seat, label);
  for (const key of ["version", "phase", "turn"]) assert.equal(actual.game[key], expected.game[key], label + ": " + key);
  assert.deepEqual(actual.game.hand, expected.game.hand, label + ": hand changed");
  assert.deepEqual(actual.game.score, expected.game.score, label + ": score changed");
}

async function verifyResponsiveViewports() {
  const initial = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  const sun = initial.game.actions.find(action => action.kind === "sun"); assert.ok(sun, "Initial legal Sun bid is required");
  await page.locator(`[data-kt-action="move"][data-action-id="${sun.id}"]`).tap();
  await page.waitForFunction(() => { const state = window.KammelnaTable.getSnapshot(); return state.game.phase === "playing" && state.game.turn === state.seat && state.game.hand.length === 8; });
  const baseline = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  const legalCard = baseline.game.actions.find(action => action.kind === "card"); assert.ok(legalCard);
  const wall = await page.evaluate(() => window.KammelnaCatalog.wallpapers.find(item => item.id === "train-red"));
  const viewports = [
    { name: "phone-portrait", width: 390, height: 844 },
    { name: "phone-landscape", width: 844, height: 390 },
    { name: "tablet-portrait", width: 768, height: 1024 },
    { name: "tablet-landscape", width: 1024, height: 768 },
    { name: "desktop", width: 1440, height: 900 }
  ];
  const measurements = [];
  for (const viewport of viewports) {
    const { name, width, height } = viewport;
    await page.setViewportSize({ width, height });
    const wallpaper = width > height ? wall.landscape : wall.portrait;
    await page.waitForFunction(expected => { const image = document.querySelector(".kt-background img"); return image?.complete && image.naturalWidth > 0 && image.currentSrc.endsWith("/Menu/assets/" + expected); }, wallpaper);
    await sameLiveHand(baseline, name + " rotation"); await noHorizontalOverflow(name + " table");
    const cards = await controlBounds(".kt-hand-card", name + " hand", { width: 44, height: 60 });
    assert.equal(cards.length, 8);
    const header = await controlBounds('.kt-header .kt-button, .kt-sidebar .kt-side-controls .kt-button', name + " table controls");
    const normalFooter = await page.locator(".kt-table-controls").isVisible();
    const footer = await controlBounds(normalFooter ? ".kt-table-controls .kt-button" : ".kt-actions .kt-button", name + " bottom controls");
    if (normalFooter) assert.deepEqual(footer.map(control => control.action).sort(), ["chat", "mute", "scores", "settings"]);
    const framing = await page.evaluate(() => {
      const rectOf = selector => {
        const element = document.querySelector(selector), rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom,
          visible: !!element.getClientRects().length && getComputedStyle(element).display !== "none" };
      };
      return { stage: rectOf(".kt-stage"), board: rectOf(".kt-board"), sidebar: rectOf(".kt-sidebar"),
        trayImage: getComputedStyle(document.querySelector(".kt-board"), "::after").backgroundImage };
    });
    if (name === "tablet-landscape" || name === "desktop") {
      assert.ok(framing.sidebar.visible, name + ": landscape table needs its sidebar");
      assert.ok(framing.sidebar.width >= 180, name + ": sidebar is too narrow for its controls");
      assert.ok(framing.board.x >= framing.sidebar.right - 1, name + ": sidebar overlaps the playable board");
      assert.ok(framing.stage.x <= 1 && framing.stage.right >= width - 1 && framing.stage.y <= 1 && framing.stage.bottom >= height - 1,
        name + ": table stage does not fill the viewport");
    }
    assert.match(framing.trayImage, /table\/ui\/tray\.png/, name + ": recovered bottom tray artwork is missing");
    const chosen = cards.find(card => card.card === legalCard.card); assert.ok(chosen?.exposed);
    const touch = { viewport: name, card: legalCard.card, point: chosen.exposed, patch: chosen.touchPatch };
    report.touchSelections.push(touch);
    touch.before = await page.evaluate(({ x, y, card }) => {
      const hit = document.elementFromPoint(x, y), target = Array.from(document.querySelectorAll(".kt-hand-card")).find(node => node.dataset.card === card);
      const events = [], types = ["pointerover", "pointerdown", "pointerup", "touchstart", "touchend", "mouseover", "mousedown", "mouseup", "click"];
      const record = event => {
        const control = event.target.closest?.("[data-kt-action]");
        events.push({ type: event.type, pointerType: event.pointerType || null, target: event.target.tagName,
          card: control?.dataset.card || null, action: control?.dataset.ktAction || null,
          x: event.clientX, y: event.clientY,
          intendedCardTransform: target && getComputedStyle(target).transform,
          intendedCardActive: target?.matches(":active"), intendedCardHovered: target?.matches(":hover") });
      };
      for (const type of types) document.addEventListener(type, record, { capture: true, passive: true });
      window.__kammelnaTouchProbe = { events, types, record };
      return { hitCard: hit?.closest(".kt-hand-card")?.dataset.card || null, disabled: target?.disabled,
        transform: target && getComputedStyle(target).transform, hovered: target?.matches(":hover"),
        hoverCapable: matchMedia("(hover: hover) and (pointer: fine)").matches,
        confirmEnabled: window.KammelnaPreferences.get().play.confirm, version: window.KammelnaTable.getSnapshot().game.version };
    }, { ...chosen.exposed, card: legalCard.card });
    try {
      assert.equal(touch.before.hitCard, legalCard.card, name + ": measured card target changed before touch");
      assert.equal(touch.before.disabled, false, name + ": selected test card is not enabled");
      assert.equal(touch.before.confirmEnabled, true);
      await page.touchscreen.tap(chosen.exposed.x, chosen.exposed.y);
      await page.locator('[data-kt-action="cancel-card"]').waitFor({ state: "visible" });
    } finally {
      touch.after = await page.evaluate(({ x, y }) => {
        const probe = window.__kammelnaTouchProbe;
        if (probe) for (const type of probe.types) document.removeEventListener(type, probe.record, { capture: true });
        const snapshot = window.KammelnaTable.getSnapshot(), hit = document.elementFromPoint(x, y);
        const result = { events: probe?.events || [], hitCard: hit?.closest(".kt-hand-card")?.dataset.card || null,
          selectedCard: document.querySelector(".kt-card-selected")?.dataset.card || null,
          confirmationHidden: document.querySelector(".kt-confirm-card").hidden,
          version: snapshot.game.version, turn: snapshot.game.turn, cards: snapshot.game.hand.length };
        delete window.__kammelnaTouchProbe; return result;
      }, chosen.exposed);
    }
    await sameLiveHand(baseline, name + " card selection");
    assert.equal(await page.locator(".kt-table-controls").isVisible(), false, "Card confirmation must replace the normal bottom controls");
    await controlBounds(".kt-confirm-card button", name + " confirmation");
    await page.locator('[data-kt-action="cancel-card"]').tap();
    await page.locator(".kt-confirm-card").waitFor({ state: "hidden" });
    await shot("viewport-" + name + "-table");

    await page.locator('.kt-header [data-kt-action="settings"]:visible, .kt-sidebar [data-kt-action="settings"]:visible').tap();
    await page.locator('#kammelna-interface[data-page="settings"]').waitFor({ state: "visible" });
    await noHorizontalOverflow(name + " settings");
    await controlBounds(".ki-header .ki-back", name + " settings back");
    const settings = await page.locator(".ki-body").evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { scrollHeight: element.scrollHeight, clientHeight: element.clientHeight, scrollWidth: element.scrollWidth, clientWidth: element.clientWidth,
        x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom };
    });
    assert.ok(settings.clientHeight > 100 && settings.scrollHeight > settings.clientHeight, name + ": settings need a usable scroll region");
    assert.ok(settings.scrollWidth <= settings.clientWidth + 1, name + ": settings overflow horizontally");
    assert.ok(settings.x >= -1 && settings.y >= -1 && settings.right <= width + 1 && settings.bottom <= height + 1, name + ": settings scroll region is clipped");
    const lastSetting = page.locator(".ki-body button:visible").last();
    await lastSetting.scrollIntoViewIfNeeded();
    assert.ok(await page.locator(".ki-body").evaluate(element => element.scrollTop > 0), name + ": settings did not scroll");
    await shot("viewport-" + name + "-settings");
    await closeInterface();
    await page.locator("#kammelna-table").waitFor({ state: "visible" });
    await sameLiveHand(baseline, name + " settings return");

    await page.locator('[data-kt-action="home"]:visible').tap();
    await page.locator("#kammelna-lobby").waitFor({ state: "visible" });
    await noHorizontalOverflow(name + " lobby");
    const lobbyControls = await controlBounds('.kl-header-button, .kl-nav-button, .kl-play, .kl-resume', name + " lobby controls");
    await page.locator('.kl-header-button[data-action="more"]').tap();
    await page.locator("#ki-more-menu").waitFor({ state: "visible" });
    await controlBounds("#ki-more-menu button", name + " More menu");
    await page.locator("#ki-more-menu").getByRole("button", { name: "الإعدادات", exact: true }).tap();
    await page.locator('#kammelna-interface[data-page="settings"]').waitFor({ state: "visible" });
    await closeInterface();
    await shot("viewport-" + name + "-lobby");
    await page.locator(".kl-resume").tap();
    await page.locator("#kammelna-table").waitFor({ state: "visible" });
    await sameLiveHand(baseline, name + " lobby resume");
    measurements.push({ ...viewport, cards: cards.length, minCardWidth: Math.min(...cards.map(card => card.rect.width)), tableButtons: header.length,
      minExposedCardPatch: { width: 20, height: 28 }, framing,
      footer: { kind: normalFooter ? "table-controls" : "legal-actions", buttons: footer.length },
      lobbyButtons: lobbyControls.length, settings, wallpaper, touchSelectionCancelled: true, exactHandPreserved: true });
  }
  await page.setViewportSize({ width: 709, height: 1536 });
  await page.waitForFunction(expected => document.querySelector(".kt-background img")?.currentSrc.endsWith("/Menu/assets/" + expected), wall.portrait);
  await sameLiveHand(baseline, "Final portrait restoration"); assertRuntime();
  return { engine: "Chromium with touch input", physicalDeviceTest: false, stableVersion: baseline.game.version, viewports: measurements };
}

async function verifyReload() {
  const before = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  assert.equal(before.game.turn, before.seat, "Save comparison waits at a stable human turn");
  await page.locator('[data-kt-action="home"]:visible').click();
  await page.locator("#kammelna-table").waitFor({ state: "hidden" });
  await page.locator("#kammelna-lobby").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => window.KammelnaTable.hasSave()), true);
  await page.reload({ waitUntil: "load" }); await ready(page);
  const prefs = await page.evaluate(() => window.KammelnaPreferences.get());
  assert.equal(prefs.appearance.wallpaperId, "train-red"); assert.equal(prefs.appearance.cardBackId, "ornate-blue");
  assert.equal(prefs.appearance.patternId, "gold"); assert.equal(prefs.appearance.title, "محب البلوت");
  assert.ok(prefs.appearance.avatarImage.startsWith("data:image/"));
  assert.equal(prefs.play.confirm, true); assert.equal(prefs.play.speed, "fast"); assert.equal(prefs.sound.all, false);
  assert.equal(await page.locator(".kl-player-name").innerText(), "اختبار الواجهة");
  await page.locator(".kl-resume").waitFor({ state: "visible" }); await page.locator(".kl-resume").click();
  await page.locator("#kammelna-table").waitFor({ state: "visible" });
  const after = await page.evaluate(() => window.KammelnaTable.getSnapshot());
  assert.equal(after.game.version, before.game.version); assert.deepEqual(after.game.hand, before.game.hand);
  assert.deepEqual(after.game.score, before.game.score); assert.equal(after.game.phase, before.game.phase);
  await shot("08-restored-hand-and-cosmetics"); assertRuntime();
  return { version: after.game.version, handCount: after.game.hand.length, preferencesRestored: true, exactHandRestored: true };
}

async function completeLocalMatch() {
  const deadline = Date.now() + 7 * 60 * 1000;
  const counts = { playerMoves: 0, cardClicks: 0, confirmedCards: 0, roundAdvances: 0 };
  let previousVersion = -1, lastProgress = Date.now(), final, normalFooterVerified = false;
  while (Date.now() < deadline) {
    const snapshot = await page.evaluate(() => window.KammelnaTable.getSnapshot());
    assert.ok(snapshot && snapshot.mode === "practice", "The actual local table disappeared");
    const game = snapshot.game;
    if (game.version !== previousVersion) { previousVersion = game.version; lastProgress = Date.now(); }
    assert.ok(Date.now() - lastProgress < 30000, "Local match stalled for 30 seconds");
    if (game.winner >= 0) { final = snapshot; break; }
    if (game.phase === "roundEnd") {
      process.stdout.write(`Local round ${game.handNumber} finished at ${game.score.join(" : ")}\n`);
      await page.locator('[data-kt-action="next-practice"]').click(); counts.roundAdvances++; continue;
    }
    if (snapshot.pending || game.turn !== snapshot.seat || !game.actions.length) {
      await page.waitForTimeout(120); continue;
    }
    // Prefer a valid Sun purchase, accept challenges, and declare available
    // projects. Card decisions use only the human player's legal public actions.
    const actions = game.actions;
    const action = actions.find(item => item.kind === "sun") || actions.find(item => item.kind === "accept") ||
      actions.find(item => item.kind === "declare") || actions.find(item => item.kind === "card") || actions[0];
    if (action.kind === "card") {
      if (!normalFooterVerified && await page.locator(".kt-table-controls").isVisible()) {
        const controls = await controlBounds(".kt-table-controls .kt-button", "Normal footer at a stable player turn");
        assert.deepEqual(controls.map(control => control.action).sort(), ["chat", "mute", "scores", "settings"]);
        normalFooterVerified = true;
      }
      const card = page.locator(`.kt-hand-card[data-card="${action.card}"]`);
      assert.equal(await card.isDisabled(), false); await card.click(); counts.cardClicks++;
      // Confirmation is a real player control; selecting alone must not play.
      const selected = await page.evaluate(() => window.KammelnaTable.getSnapshot());
      assert.equal(selected.game.version, game.version, "Selecting a card bypassed the enabled confirmation preference");
      await page.locator('[data-kt-action="confirm-card"]').click(); counts.confirmedCards++;
    } else {
      assert.notEqual(action.kind, "eika", "A normal legal card action should exist before an optional Eika action");
      await page.locator(`[data-kt-action="move"][data-action-id="${action.id}"]`).click();
    }
    counts.playerMoves++;
    await page.waitForFunction(version => window.KammelnaTable.getSnapshot()?.game.version > version, game.version, { timeout: 5000 });
  }
  assert.ok(final, "A full local match did not finish within seven minutes");
  assert.ok(normalFooterVerified, "Normal bottom controls were not reachable during a real human turn");
  assert.ok(counts.cardClicks >= 8, "No complete human hand was exercised");
  assert.equal(counts.confirmedCards, counts.cardClicks);
  assert.ok(final.game.history.length >= 1); assert.ok([0, 1].includes(final.game.winner));
  assert.equal(await page.locator('[data-kt-action="new-practice"]').isVisible(), true);
  const archive = await page.evaluate(() => window.KammelnaTable.getArchive());
  assert.ok(archive.length >= 1); assert.deepEqual(archive[0].score, final.game.score);
  assert.equal(await page.evaluate(() => window.KammelnaTable.hasSave()), false, "A finished match must not show as resumable");
  assert.equal(await page.evaluate(() => window.KammelnaServices.getState().user), null);
  const resultPresentation = await verifyFinishedResult(final);
  await shot("09-completed-local-match");
  await page.locator('.kt-round-result [data-kt-action="home"]').click();
  await page.locator("#kammelna-lobby").waitFor({ state: "visible" });
  await page.locator('.kl-header-button[data-action="more"]').click();
  await page.locator("#ki-more-menu").getByRole("button", { name: "أرشيف اللعب", exact: true }).click();
  await page.locator('#kammelna-interface[data-page="archive"]').waitFor({ state: "visible" });
  assert.ok((await page.locator(".ki-body").innerText()).includes(String(final.game.score[0])));
  await shot("10-local-match-archive"); await closeInterface(); assertRuntime();
  return { ...counts, version: final.game.version, winner: final.game.winner, score: final.game.score, completedRounds: final.game.history.length, archivedResults: archive.length, normalFooterVerified, resultPresentation };
}

async function verifyFinishedResult(final) {
  const ownTeam = final.seat % 2, outcome = final.game.winner === ownTeam ? "win" : "loss";
  const result = page.locator(".kt-round-result");
  assert.equal(await result.getAttribute("data-outcome"), outcome, "Result colors must follow the actual winning team");
  assert.equal(await result.getAttribute("data-finished"), "true");
  assert.equal(await result.locator(".kt-result-banner").isVisible(), true);
  const teams = await result.locator(".kt-result-team").all();
  assert.equal(teams.length, 2, "The match result must show both teams");
  const expectedNames = [];
  for (const positions of [[0, 2], [1, 3]]) expectedNames.push(await Promise.all(positions.map(position => page.locator(`.kt-seat-${position} .kt-player-name`).innerText())));
  for (let i = 0; i < teams.length; i++) {
    const names = await teams[i].locator(".kt-result-team-players .kt-result-player").allTextContents();
    assert.equal(names.length, 2, "Each result team needs both player names");
    assert.deepEqual(names.map(name => name.trim()).sort(), expectedNames[i].slice().sort());
    assert.equal(Number(await teams[i].locator(".kt-result-team-score").innerText()), final.game.score[i === 0 ? ownTeam : 1 - ownTeam],
      "Team result must show the actual cumulative score");
  }
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".kt-result-team img")).every(image => image.complete && image.naturalWidth > 0));
  const checked = [];
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await noHorizontalOverflow("Finished result " + viewport.width + "×" + viewport.height);
    const bounds = await result.boundingBox(); assert.ok(bounds);
    assert.ok(bounds.x >= -1 && bounds.y >= -1 && bounds.x + bounds.width <= viewport.width + 1 && bounds.y + bounds.height <= viewport.height + 1,
      "Finished result leaves the viewport: " + JSON.stringify({ viewport, bounds }));
    const resultActions = await page.locator(".kt-result-actions .kt-button").all();
    assert.ok(resultActions.length >= 2, "The finished result needs replay/navigation controls");
    for (const control of resultActions) {
      await control.scrollIntoViewIfNeeded();
      const action = await control.getAttribute("data-kt-action");
      await controlBounds(`.kt-result-actions [data-kt-action="${action}"]`, "Finished result action " + action);
    }
    checked.push(viewport);
    if (viewport.width === 390 || viewport.width === 844 || viewport.width === 1440) await shot("result-" + viewport.width + "x" + viewport.height);
  }
  await page.setViewportSize({ width: 709, height: 1536 });
  return { outcome, cumulativeScore: final.game.score, namedPlayers: 4, viewports: checked, source: "actual completed local match" };
}

async function verifyNoWebgl(url) {
  noWebglContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, locale: "ar", hasTouch: true });
  await localOnly(noWebglContext, url);
  await noWebglContext.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind) {
      if (kind === "webgl2" || kind === "webgl") return null;
      return original.apply(this, arguments);
    };
  });
  const target = await noWebglContext.newPage(); target.setDefaultTimeout(20000); observe(target, "no-webgl-browser-table");
  await target.goto(url, { waitUntil: "load" }); await ready(target);
  assert.equal(await target.locator("#error-panel").isVisible(), false);
  assert.equal(await target.evaluate(() => window.kammelnaStatus.browserReady), true);
  await target.locator(".kl-play").click();
  await target.getByRole("button", { name: "تدريب محلي", exact: true }).click();
  await target.locator("#kammelna-table").waitFor({ state: "visible" });
  assert.equal(await target.locator(".kt-hand-card").count(), 5);
  const before = await target.evaluate(() => window.KammelnaTable.getSnapshot());
  const bid = before.game.actions.find(action => action.kind === "sun"); assert.ok(bid);
  await target.locator(`[data-kt-action="move"][data-action-id="${bid.id}"]`).click();
  await target.waitForFunction(version => window.KammelnaTable.getSnapshot()?.game.version > version, before.game.version);
  await shot("11-phone-training-without-webgl", target);
  assert.equal(await target.evaluate(() => window.KammelnaServices.getState().user), null); assertRuntime();
  return { viewport: target.viewportSize(), webglBlocked: true, realLegalBidCompleted: true };
}

main().catch(error => { process.stderr.write((error.stack || error.message) + "\n"); process.exitCode = 1; });
