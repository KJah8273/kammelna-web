#!/usr/bin/env node
"use strict";

// Offline browser integration test for the explicit ?table=native compatibility
// route and already compiled player. Default browser-table features have their
// own check-free-interface-live.cjs gate. This does not build
// Unity or validate a full match. No browser is downloaded, no existing browser
// profile is opened, and the Chromium sandbox remains enabled. Non-local requests
// are blocked: the routine menu gate must never create real online profiles.
// Environment: CHROME_BIN=/usr/bin/google-chrome
// PLAYWRIGHT_MODULE=/absolute/path/to/playwright-core (or resolvable module name)
// Optional: WEBGL_ROOT, MENU_TEST_OUTPUT. In CI only, a failed WebGL2 probe may
// retry SwiftShader with its explicit opt-in, on this test's loopback server.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");

const projectRoot = path.resolve(__dirname, "..");
const buildRoot = path.resolve(process.env.WEBGL_ROOT || process.argv[2] || path.join(projectRoot, "Builds/WebGL"));
const outputDir = path.resolve(process.env.MENU_TEST_OUTPUT || process.argv[3] || path.join(projectRoot, "BuildReports/menu-live"));
const chromePath = process.env.CHROME_BIN || "/usr/bin/google-chrome";
const report = {
  startedAtUtc: new Date().toISOString(),
  scope: "Explicit ?table=native compatibility route. Real Chromium initialization, native mode selection, five native wallpapers, Unity button bridge, saved-game/profile/wallpaper persistence, and native graphics failure handling. Default browser-table features are verified separately. External requests are blocked. No complete round, online play, full-match correctness, or physical iPad verification.",
  passed: false,
  buildRoot,
  viewport: { width: 709, height: 1536 },
  chromiumSandbox: true,
  browserDownloaded: false,
  softwareRendererFallbackUsed: false,
  launchAttempts: [],
  steps: [],
  screenshots: [],
  commands: [],
  console: [],
  pageErrors: [],
  failedRequests: [],
  httpErrors: [],
  externalRequests: []
};

let browser;
let server;
let page;
let mainContext;
let failureContext;

const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const fatalUnity = /SendMessage: object .+ (?:not found!|does not have receiver for function)|Failed to execute SendMessage|abort\("|RuntimeError:|memory access out of bounds/i;
// Managed failures include arbitrary framework/game exception types. Require an
// actual type token followed by ':' or a line end, rather than benign messages
// about exception support, exception handling, or caught-exception counters.
const managedException = /\b(?:[A-Za-z_][A-Za-z0-9_]*\.)*(?:[A-Za-z_][A-Za-z0-9_]*)?Exception(?=\s*:|\s*(?:$|\n))/;
const testWallpaper = { id: "majlis", name: "المجلس" };

async function step(name, operation) {
  const started = Date.now();
  try {
    const detail = await operation();
    report.steps.push({ name, passed: true, durationMs: Date.now() - started, ...(detail === undefined ? {} : { detail }) });
    process.stdout.write(`PASS ${name}\n`);
    return detail;
  } catch (error) {
    report.steps.push({ name, passed: false, durationMs: Date.now() - started, error: error.stack || error.message });
    process.stderr.write(`FAIL ${name}: ${error.message}\n`);
    throw error;
  }
}

async function startServer() {
  const mime = {
    ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
    ".wasm": "application/wasm", ".data": "application/octet-stream", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp",
    ".ttf": "font/ttf", ".otf": "font/otf", ".json": "application/json", ".ogg": "audio/ogg", ".wav": "audio/wav"
  };
  assert.ok(fs.existsSync(path.join(buildRoot, "index.html")), "Missing built index.html");
  const wasmFiles = fs.readdirSync(path.join(buildRoot, "Build")).filter(name => name.endsWith(".wasm"));
  assert.equal(wasmFiles.length, 1, "Prepare exactly one uncompressed WebAssembly player before running this test.");
  report.wasm = { file: wasmFiles[0], bytes: fs.statSync(path.join(buildRoot, "Build", wasmFiles[0])).size };
  server = http.createServer(async (request, response) => {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") { response.writeHead(405); response.end(); return; }
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      if (pathname === "/favicon.ico") { response.writeHead(204); response.end(); return; }
      if (pathname === "/__graphics-probe") {
        response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        response.end("<!doctype html><meta charset=utf-8><title>Isolated WebGL2 probe</title>");
        return;
      }
      const file = path.resolve(buildRoot, "." + (pathname === "/" ? "/index.html" : pathname));
      if (!file.startsWith(buildRoot + path.sep)) { response.writeHead(403); response.end(); return; }
      const stat = await fsp.stat(file);
      if (!stat.isFile()) { response.writeHead(404); response.end(); return; }
      let extension = path.extname(file), encoding;
      if (extension === ".gz" || extension === ".br") { encoding = extension === ".gz" ? "gzip" : "br"; extension = path.extname(file.slice(0, -path.extname(file).length)); }
      response.writeHead(200, { "Content-Type": mime[extension] || "application/octet-stream", "Content-Length": stat.size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...(encoding ? { "Content-Encoding": encoding } : {}) });
      if (request.method === "HEAD") response.end();
      else fs.createReadStream(file).on("error", () => response.destroy()).pipe(response);
    } catch (error) { response.writeHead(error.code === "ENOENT" ? 404 : 500); response.end(); }
  });
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const url = `http://127.0.0.1:${server.address().port}/`;
  report.baseUrl = url;
  return url;
}

async function launchBrowser(chromium, url) {
  assert.ok(fs.existsSync(chromePath), `Chrome is not installed at CHROME_BIN=${chromePath}`);
  for (const explicitSwiftShader of [false, true]) {
    if (explicitSwiftShader && !/^(1|true)$/i.test(process.env.CI || "")) {
      throw new Error("WebGL2 unavailable. Explicit SwiftShader opt-in is restricted to this isolated CI test.");
    }
    const args = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl"];
    if (explicitSwiftShader) args.push("--enable-unsafe-swiftshader");
    browser = await chromium.launch({ executablePath: chromePath, headless: true, chromiumSandbox: true, args });
    const probeContext = await browser.newContext();
    const probe = await probeContext.newPage();
    await probe.goto(new URL("/__graphics-probe", url).href, { waitUntil: "domcontentloaded" });
    const graphics = await probe.evaluate(() => {
      const canvas = document.createElement("canvas");
      const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false });
      if (!gl) return { webgl2: false };
      const extension = gl.getExtension("WEBGL_debug_renderer_info");
      const result = { webgl2: true, version: gl.getParameter(gl.VERSION), renderer: extension ? gl.getParameter(extension.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) };
      const release = gl.getExtension("WEBGL_lose_context");
      if (release) release.loseContext();
      return result;
    });
    report.launchAttempts.push({ explicitSwiftShader, args, graphics });
    await probeContext.close();
    if (graphics.webgl2) {
      report.softwareRendererFallbackUsed = explicitSwiftShader;
      report.browserVersion = browser.version();
      report.chromePath = chromePath;
      report.graphics = graphics;
      return;
    }
    await browser.close();
    browser = null;
  }
  throw new Error("Installed Chrome could not create WebGL2 with either supported software-rendering configuration.");
}

function observe(target, scenario) {
  target.on("console", message => report.console.push({ scenario, type: message.type(), text: message.text(), at: new Date().toISOString() }));
  target.on("pageerror", error => report.pageErrors.push({ scenario, message: error.message, stack: error.stack }));
  target.on("requestfailed", request => report.failedRequests.push({ scenario, url: request.url(), failure: request.failure() }));
  target.on("response", response => { if (response.status() >= 400) report.httpErrors.push({ scenario, status: response.status(), url: response.url() }); });
}

async function localOnly(context, baseUrl) {
  const origin = new URL(baseUrl).origin;
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin === origin) return route.continue();
    report.externalRequests.push({ method: route.request().method(), url: route.request().url() });
    return route.abort("blockedbyclient");
  });
}

function assertNoRuntimeErrors() {
  assert.deepEqual(report.externalRequests, [], "Offline menu verification attempted an external request.");
  const failures = report.console.filter(item => item.scenario === "runtime" &&
    (fatalUnity.test(item.text) || managedException.test(item.text)));
  assert.deepEqual(failures, [], "Unity reported a missing SendMessage receiver or a runtime exception.");
  assert.deepEqual(report.pageErrors.filter(item => item.scenario === "runtime"), [], "Browser JavaScript threw an exception.");
  assert.deepEqual(report.httpErrors.filter(item => item.scenario === "runtime"), [], "A runtime asset returned an HTTP error.");
  // Full navigations can cancel nonessential in-flight downloads. Any other
  // failed request is retained as a failure rather than silently ignored.
  const networkFailures = report.failedRequests.filter(item => item.scenario === "runtime" && !/ERR_ABORTED/.test(item.failure?.errorText || ""));
  assert.deepEqual(networkFailures, [], "A runtime asset failed to download.");
  assert.deepEqual(report.console.filter(item => item.scenario === "runtime" && /Kammelna wallpaper (?:is missing|rejected|preference:)/.test(item.text)), [], "Unity could not load, apply, or persist the selected wallpaper.");
}

async function waitForReady(target) {
  await target.waitForFunction(() => ["ready", "error"].includes(window.kammelnaStatus?.phase), null, { timeout: 120000 });
  const state = await target.evaluate(() => ({ phase: window.kammelnaStatus?.phase, error: document.getElementById("error-details")?.textContent, unity: !!window.kammelnaUnity }));
  assert.equal(state.phase, "ready", state.error || "Player never reached ready.");
  assert.ok(state.unity, "The real Unity instance is absent.");
  await target.waitForFunction(() => document.querySelector(".kl-play")?.getAttribute("aria-disabled") === "false", null, { timeout: 20000 });
  await target.evaluate(() => document.fonts.ready);
  await target.waitForFunction(() => Array.from(document.querySelectorAll("#kammelna-lobby img")).every(img => img.complete && img.naturalWidth > 0));
  await installCommandRecorder(target);
  return state;
}

async function installCommandRecorder(target) {
  await target.evaluate(() => {
    if (window.__klTestCommandRecorder) return;
    window.__klTestCommandRecorder = [];
    const instance = window.kammelnaUnity;
    const original = instance.SendMessage;
    instance.SendMessage = function () {
      const args = Array.from(arguments);
      window.__klTestCommandRecorder.push({ target: args[0], method: args[1], ...(args[1] === "SetWallpaper" ? { wallpaper: args[2] } : {}), at: new Date().toISOString() });
      return original.apply(this, args);
    };
  });
}

async function recordCommands(target, label) {
  const commands = await target.evaluate(() => window.__klTestCommandRecorder || []);
  report.commands.push({ label, commands });
  return commands;
}

async function screenshot(target, name, canvasOnly) {
  const file = name + ".png";
  const image = canvasOnly ? await target.locator("#unity-canvas").screenshot({ path: path.join(outputDir, file) }) : await target.screenshot({ path: path.join(outputDir, file), animations: "disabled" });
  report.screenshots.push({ file, bytes: image.length, sha256: digest(image), canvasOnly: !!canvasOnly });
}

async function waitForGame(target) {
  await target.locator("#kammelna-lobby").waitFor({ state: "hidden", timeout: 20000 });
  if (await target.evaluate(() => !!window.KammelnaOnline)) await target.locator("#kammelna-online").waitFor({ state: "hidden" });
  await target.locator("#lobby-return").waitFor({ state: "visible" });
  await target.waitForTimeout(1800);
  const canvas = await target.locator("#unity-canvas").evaluate(el => ({ width: el.width, height: el.height }));
  assert.ok(canvas.width > 0 && canvas.height > 0, "Unity canvas has no backing surface.");
  assertNoRuntimeErrors();
  return canvas;
}

async function goHome(target) {
  await target.locator("#lobby-return").click();
  await target.locator("#kammelna-lobby").waitFor({ state: "visible" });
  await target.locator("#lobby-return").waitFor({ state: "hidden" });
  await target.locator(".kl-resume").waitFor({ state: "visible" });
  assertNoRuntimeErrors();
}

async function changeName(target, value) {
  await target.locator(".kl-player-name").click();
  await target.locator(".kl-profile-input").fill(value);
  await target.locator(".kl-dialog-action-primary").click();
  await target.locator(".kl-dialog-layer").waitFor({ state: "hidden" });
  assert.equal(await target.locator(".kl-player-name").innerText(), value);
}

async function main() {
  await fsp.mkdir(outputDir, { recursive: true });
  try {
    const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright-core");
    const url = await startServer();
    await step("Installed Chrome creates WebGL2 with sandbox enabled", () => launchBrowser(chromium, url));
    mainContext = await browser.newContext({ viewport: report.viewport, deviceScaleFactor: 1, locale: "ar", hasTouch: true, reducedMotion: "reduce" });
    await localOnly(mainContext, url);
    page = await mainContext.newPage();
    page.setDefaultTimeout(20000);
    observe(page, "runtime");

    await step("Real Unity player initializes and original-art lobby becomes playable", async () => {
      await page.goto(url + "?table=native", { waitUntil: "load" });
      const state = await waitForReady(page);
      assert.equal(await page.locator(".kl-play span").innerText(), "العب بلوت");
      assert.equal(await page.locator(".kl-player-name").innerText(), "لاعب ضيف");
      assert.equal(await page.locator(".kl-resume").isVisible(), false);
      if (await page.evaluate(() => !!window.KammelnaOnline)) {
        const lobbyText = await page.locator("#kammelna-lobby").innerText();
        for (const label of ["الإشعارات", "اشترك الآن", "جلسة صوتية", "لعبة ودية", "بطولة كملنا", "كأس كملنا", "الدوريات"]) assert.ok(!lobbyText.includes(label), `Removed menu item is still shown: ${label}`);
        assert.equal(await page.evaluate(() => window.KammelnaServices.getState().user), null, "A fresh offline visit must not create an online profile.");
      }
      await screenshot(page, "01-lobby-portrait");
      assertNoRuntimeErrors();
      return state;
    });

    await step("Wallpaper shop previews five choices and applies a saved selection through native Unity", async () => {
      assert.equal(await page.evaluate(() => window.KammelnaNativeCapabilities?.wallpaper), true, "This shop gate requires the rebuilt player with native wallpaper support.");
      await page.locator('.kl-nav-button[data-action="store"]').click();
      await page.locator(".kl-dialog-shop").waitFor({ state: "visible" });
      const choices = await page.locator(".kl-wallpaper-option").evaluateAll(nodes => nodes.map(node => node.getAttribute("data-wallpaper")).sort());
      assert.deepEqual(choices, ["abha", "bait-shaar", "classic", "garden", "majlis"]);
      await page.waitForFunction(() => Array.from(document.querySelectorAll(".kl-wallpaper-swatch")).every(img => img.complete && img.naturalWidth > 0));
      const previous = await page.evaluate(() => window.KammelnaLobby.getWallpaper().id);
      assert.equal(previous, "classic", "The isolated browser should start with the default table.");
      const selected = page.locator(`.kl-wallpaper-option[data-wallpaper="${testWallpaper.id}"]`);
      await selected.click();
      assert.equal(await selected.getAttribute("aria-pressed"), "true");
      assert.equal(await page.evaluate(() => window.KammelnaLobby.getWallpaper().id), previous, "Previewing must not apply a choice before confirmation.");
      await page.waitForFunction(id => {
        const image = document.querySelector(".kl-shop-preview-image");
        return image?.complete && image.naturalWidth > 0 && image.getAttribute("src")?.endsWith(id + "-phone.png");
      }, testWallpaper.id);
      await page.locator(".kl-shop-apply").click();
      await page.waitForFunction(() => document.querySelector(".kl-shop-apply")?.getAttribute("aria-busy") === "false" && document.querySelector(".kl-shop-status")?.textContent === "تم تطبيق الخلفية وحفظ اختيارك.");
      assert.equal(await page.evaluate(() => window.KammelnaLobby.getWallpaper().id), testWallpaper.id);
      assert.equal(await page.evaluate(() => localStorage.getItem("kammelna.wallpaper.v1")), testWallpaper.id);
      assert.equal(await selected.locator(".kl-wallpaper-selected").isVisible(), true);
      assert.equal(await page.locator(".kl-wallpaper-current").innerText(), testWallpaper.name);
      const commands = await recordCommands(page, "wallpaper selection");
      assert.ok(commands.some(item => item.target === "Kammelna Application" && item.method === "SetWallpaper" && item.wallpaper === testWallpaper.id), "The real Unity instance did not receive the selected wallpaper.");
      assertNoRuntimeErrors();
      await screenshot(page, "01b-wallpaper-shop-majlis");
      await page.getByRole("button", { name: "عودة للرئيسية", exact: true }).click();
      await page.locator(".kl-dialog-layer").waitFor({ state: "hidden" });
      report.wallpaper = { ...testWallpaper, nativeCommandObserved: true, restoredAfterReload: false };
      return { choices, selected: testWallpaper.id, previewRequiresApply: true };
    });

    await step("Local training dispatches real Play Button.Press and opens the Unity table", async () => {
      await page.locator(".kl-play").click();
      if (await page.evaluate(() => !!window.KammelnaOnline)) {
        await page.locator(".ko-mode-choices").waitFor({ state: "visible" });
        await page.getByRole("button", { name: "تدريب محلي", exact: true }).click();
      }
      const canvas = await waitForGame(page);
      const commands = await recordCommands(page, "new game");
      assert.ok(commands.some(item => item.target === "Play Button" && item.method === "Press"));
      await screenshot(page, "02-game-start");
      await screenshot(page, "03-game-canvas-majlis", true);
      return canvas;
    });

    await step("Home saves the game and restores the new lobby", async () => {
      await goHome(page);
      const commands = await recordCommands(page, "home");
      assert.ok(commands.some(item => item.target === "Kammelna Application" && item.method === "ReturnToMenu"));
      assert.equal(await page.evaluate(() => localStorage.getItem("kammelna.lobby.has-save.v1")), "1");
    });

    await step("Resume dispatches real Resume Button.Press in the same session", async () => {
      await page.locator(".kl-resume").click();
      await waitForGame(page);
      const commands = await recordCommands(page, "same-session resume");
      assert.ok(commands.some(item => item.target === "Resume Button" && item.method === "Press"));
      await screenshot(page, "04-resumed-game");
      await goHome(page);
    });

    await step("Local profile, wallpaper selection, and saved game survive a full page reload", async () => {
      await changeName(page, "اختبار بلوت");
      await page.waitForTimeout(1500); // Let Unity's asynchronous IndexedDB save settle.
      await page.reload({ waitUntil: "load" });
      await waitForReady(page);
      assert.equal(await page.locator(".kl-player-name").innerText(), "اختبار بلوت");
      assert.equal(await page.evaluate(() => window.KammelnaLobby.getWallpaper().id), testWallpaper.id);
      assert.equal(await page.evaluate(() => localStorage.getItem("kammelna.wallpaper.v1")), testWallpaper.id);
      assert.equal(await page.locator(".kl-wallpaper-current").innerText(), testWallpaper.name);
      report.wallpaper.restoredAfterReload = true;
      await page.locator(".kl-resume").waitFor({ state: "visible" });
      assertNoRuntimeErrors();
    });

    await step("Resume after reload restores an actual Unity save", async () => {
      await page.locator(".kl-resume").click();
      await waitForGame(page);
      const commands = await recordCommands(page, "after-reload resume");
      assert.ok(commands.some(item => item.target === "Resume Button" && item.method === "Press"));
      await screenshot(page, "05-game-after-reload-majlis");
      await goHome(page);
    });

    await step("Rules dialog opens and closes; final lobby resets guest label", async () => {
      await page.locator('.kl-header-button[data-action="more"]').click();
      await page.locator('.kl-dialog-list [data-action="rules"]').click();
      assert.equal(await page.locator(".kl-dialog-title").innerText(), "قواعد اللعب");
      assert.ok(await page.locator(".kl-rules li").count() >= 5);
      await screenshot(page, "06-rules-dialog");
      await page.keyboard.press("Escape");
      await page.locator(".kl-dialog-layer").waitFor({ state: "hidden" });
      await changeName(page, "لاعب ضيف");
      await screenshot(page, "07-lobby-final");
      assertNoRuntimeErrors();
    });

    await step("Missing WebGL2 keeps menu usable and Play explains its persistent failure", async () => {
      failureContext = await browser.newContext({ viewport: report.viewport, deviceScaleFactor: 1, locale: "ar" });
      await localOnly(failureContext, url);
      await failureContext.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (kind) {
          if (kind === "webgl2") return null;
          return original.apply(this, arguments);
        };
      });
      const failurePage = await failureContext.newPage();
      failurePage.setDefaultTimeout(20000);
      observe(failurePage, "simulated-no-webgl2");
      await failurePage.goto(url + "?table=native", { waitUntil: "load" });
      await failurePage.locator("#error-panel").waitFor({ state: "visible" });
      await failurePage.locator("#menu-after-error").click();
      await failurePage.locator("#error-panel").waitFor({ state: "hidden" });
      await failurePage.locator("#kammelna-lobby").waitFor({ state: "visible" });
      const reason = await failurePage.locator(".kl-play-status").innerText();
      assert.ok(reason.length > 10 && !reason.includes("جارٍ تجهيز"), "Failure reason was replaced by indefinite loading.");
      assert.equal(await failurePage.locator(".kl-play").getAttribute("aria-disabled"), "true");
      assert.equal(await failurePage.locator(".kl-play").getAttribute("aria-busy"), "false");
      // aria-disabled remains deliberately clickable to explain the limitation.
      const bounds = await failurePage.locator(".kl-play").boundingBox();
      await failurePage.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await failurePage.locator(".kl-dialog-layer").waitFor({ state: "visible" });
      assert.equal(await failurePage.locator(".kl-runtime-unavailable").innerText(), reason);
      assert.equal(await failurePage.locator(".kl-dialog-action-primary").innerText(), "إعادة المحاولة");
      await screenshot(failurePage, "08-graphics-unavailable-dialog");
      await Promise.all([failurePage.waitForNavigation({ waitUntil: "load" }), failurePage.locator(".kl-dialog-action-primary").click()]);
      await failurePage.locator("#error-panel").waitFor({ state: "visible" });
      await failurePage.locator("#menu-after-error").click();
      assert.equal(await failurePage.locator(".kl-play-status").innerText(), reason);
      assert.deepEqual(report.pageErrors.filter(item => item.scenario === "simulated-no-webgl2"), []);
      return { reason, retryReloadedPage: true };
    });

    // The original runtime page stays open while the failure-path scenario runs.
    // Catch errors emitted later than the earlier interaction-specific checks.
    assertNoRuntimeErrors();
    report.passed = true;
  } catch (error) {
    report.error = error.stack || error.message;
    process.exitCode = 1;
    if (page && !page.isClosed()) {
      try { await screenshot(page, "failure"); } catch (_) {}
      try { await recordCommands(page, "failure"); } catch (_) {}
      try { report.failurePage = await page.evaluate(() => ({ status: window.kammelnaStatus, error: document.getElementById("error-details")?.textContent, lobbyStatus: document.querySelector(".kl-play-status")?.textContent })); } catch (_) {}
    }
  } finally {
    if (failureContext) await failureContext.close().catch(() => {});
    if (mainContext) await mainContext.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise(resolve => server.close(resolve));
    report.finishedAtUtc = new Date().toISOString();
    await fsp.writeFile(path.join(outputDir, "report.json"), JSON.stringify(report, null, 2) + "\n");
    process.stdout.write(`Browser smoke test ${report.passed ? "passed" : "failed"}; report: ${path.join(outputDir, "report.json")}\n`);
  }
}

main().catch(error => { process.stderr.write((error.stack || error.message) + "\n"); process.exitCode = 1; });
