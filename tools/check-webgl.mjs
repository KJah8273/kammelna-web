#!/usr/bin/env node
// Built-in Node modules; original exports and explicit shell overlays each have
// a strict validator. A shell overlay never counts as a new Unity compilation.
// Checks integrity and launcher control flow, not browser rendering or gameplay.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const buildRoot = path.resolve(process.argv[2] || path.join(projectRoot, 'Builds/WebGL'));
const reportPath = path.resolve(process.argv[3] || path.join(projectRoot, 'BuildReports/web-check.json'));
const report = {
  checkedAtUtc: new Date().toISOString(), nodeVersion: process.version,
  scope: 'WebGL artifact integrity and simulated launcher control flow; no browser rendering or gameplay.',
  unityRebuilt: false, tests: [],
};
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const flush = () => new Promise(resolve => setImmediate(resolve));

async function check(name, run) {
  const started = performance.now();
  try {
    const details = await run();
    report.tests.push({ name, passed: true, durationMs: Math.round(performance.now() - started), ...(details ? { details } : {}) });
  } catch (error) {
    report.tests.push({ name, passed: false, durationMs: Math.round(performance.now() - started), error: error.message });
  }
}

const html = await fs.readFile(path.join(buildRoot, 'index.html'), 'utf8');
const buildFiles = await fs.readdir(path.join(buildRoot, 'Build'));
function compiledArtifact(suffix) {
  const matches = buildFiles.filter(name => name.endsWith(suffix));
  assert.equal(matches.length, 1, `Expected exactly one uncompressed ${suffix} artifact`);
  return 'Build/' + matches[0];
}
const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)]
  .filter(match => !/\bsrc\s*=/i.test(match[1])).map(match => match[2]);
const launcherSource = inlineScripts.join('\n');

class ElementStub {
  constructor(tagName, id = '') {
    this.tagName = tagName.toUpperCase(); this.id = id;
    this.hidden = false; this.dataset = {}; this.style = {}; this.attributes = {};
    this.listeners = new Map(); this.children = []; this.textContent = ''; this.focusCount = 0;
    this.clientWidth = 1024; this.clientHeight = 1366;
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name]; }
  addEventListener(type, handler) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(handler);
  }
  emit(type) {
    const event = { type, target: this, preventDefault() { this.defaultPrevented = true; } };
    for (const handler of this.listeners.get(type) || []) handler(event);
  }
  appendChild(child) { this.children.push(child); return child; }
  focus() { this.focusCount++; }
}

function harness(options = {}) {
  const elements = new Map();
  for (const match of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="([^"]+)"[^>]*)>/gi)) {
    const element = new ElementStub(match[1], match[3]);
    element.hidden = /\shidden(?:\s|=|$)/i.test(match[2]);
    elements.set(element.id, element);
  }
  let now = 0, nextTimer = 1, reloads = 0, quits = 0, probeReleased = false;
  const timers = new Map();
  const document = new ElementStub('document');
  document.hidden = false;
  document.body = new ElementStub('body'); document.body.dataset.state = 'boot';
  document.documentElement = new ElementStub('html');
  document.fullscreenEnabled = options.fullscreen !== false;
  document.fullscreenElement = null;
  document.documentElement.requestFullscreen = () => {
    document.fullscreenElement = document.documentElement; document.emit('fullscreenchange');
    return Promise.resolve();
  };
  document.exitFullscreen = () => { document.fullscreenElement = null; document.emit('fullscreenchange'); return Promise.resolve(); };
  document.getElementById = id => {
    assert.ok(elements.has(id), `Launcher references a missing HTML element: ${id}`);
    return elements.get(id);
  };
  document.createElement = tag => {
    const element = new ElementStub(tag);
    if (tag === 'canvas') element.getContext = kind => {
      assert.equal(kind, 'webgl2');
      if (options.webglThrows) throw new Error('Graphics context creation failed');
      return options.webgl === false ? null : {
        getExtension: name => name === 'WEBGL_lose_context' ? { loseContext() { probeReleased = true; } } : null,
      };
    };
    return element;
  };
  const schedule = (fn, delay, repeat) => {
    const id = nextTimer++; const interval = Math.max(1, Number(delay) || 1);
    timers.set(id, { id, fn, due: now + interval, interval, repeat }); return id;
  };
  const logs = [];
  const sandbox = {
    document, location: { protocol: options.protocol || 'https:', search: options.browserTable ? '' : '?table=native', reload() { reloads++; } },
    URL, URLSearchParams,
    devicePixelRatio: options.devicePixelRatio || 2,
    WebAssembly: options.wasm === false ? undefined : { instantiate() {} },
    console: { warn(...args) { logs.push(args.join(' ')); } },
    Date: class extends Date { static now() { return now; } },
    setTimeout: (fn, delay) => schedule(fn, delay, false),
    setInterval: (fn, delay) => schedule(fn, delay, true),
    clearTimeout: id => timers.delete(id), clearInterval: id => timers.delete(id),
  };
  sandbox.window = sandbox;
  if (options.browserTable) {
    sandbox.KammelnaTable = {};
    // The real interface marks the lobby ready after mounting the browser table.
    sandbox.KammelnaInterface = { mount() { sandbox.KammelnaLobby.setReady(true); } };
    sandbox.KammelnaLobby = { setReady(value) { sandbox.browserLobbyReady = value; } };
    sandbox.KammelnaBridge = { mount() {}, fail() {}, connect() { return Promise.resolve(); } };
  }
  const instance = { Quit() { quits++; return Promise.resolve(); } };
  let call = null, resolveUnity, rejectUnity;
  if (!options.missingFactory) sandbox.createUnityInstance = (canvas, config, progress) => {
    call = { canvas, config, progress };
    if (options.mode === 'throw') throw new Error('Synchronous Unity startup failure');
    if (options.mode === 'reject') return Promise.reject(new Error('Unity initialization rejected'));
    if (options.mode === 'banner-error') config.showBanner('Unity reported a fatal error', 'error');
    if (options.mode === 'banner-warning') config.showBanner('Unity warning', 'warning');
    if (options.mode === 'pending') return new Promise((resolve, reject) => { resolveUnity = resolve; rejectUnity = reject; });
    return Promise.resolve(instance);
  };
  vm.runInNewContext(launcherSource, sandbox, { filename: 'index.html:inline', timeout: 1000 });
  return {
    window: sandbox, document, elements, timers, instance, logs,
    get loader() { return document.body.children.find(child => child.tagName === 'SCRIPT'); },
    get call() { return call; }, get reloads() { return reloads; }, get quits() { return quits; },
    get probeReleased() { return probeReleased; },
    async load() { assert.ok(this.loader, 'Loader script was not appended'); this.loader.onload(); await flush(); },
    resolve() { assert.ok(resolveUnity); resolveUnity(instance); },
    reject() { assert.ok(rejectUnity); rejectUnity(new Error('Delayed Unity rejection')); },
    async advance(milliseconds) {
      const target = now + milliseconds; let ticks = 0;
      while (true) {
        const next = [...timers.values()].filter(timer => timer.due <= target).sort((a, b) => a.due - b.due || a.id - b.id)[0];
        if (!next) break;
        assert.ok(ticks++ < 1000, 'Timer runaway'); now = next.due;
        if (next.repeat) next.due += next.interval; else timers.delete(next.id);
        next.fn(); await flush();
      }
      now = target; await flush();
    },
  };
}

function expectFailure(h, detailsPattern) {
  assert.equal(h.window.kammelnaStatus.phase, 'error');
  assert.equal(h.document.body.dataset.state, 'error');
  assert.equal(h.elements.get('error-panel').hidden, false);
  assert.equal(h.elements.get('loading').hidden, true);
  assert.equal(h.elements.get('fullscreen').hidden, true);
  assert.ok(h.elements.get('error-message').textContent.length > 0);
  assert.equal(h.elements.get('retry').focusCount, 1);
  assert.equal(h.timers.size, 0, 'Failure must cancel outstanding timers');
  if (detailsPattern) assert.match(h.elements.get('error-details').textContent, detailsPattern);
}

await check('HTML template variables resolved and element IDs unique', () => {
  assert.ok(inlineScripts.length > 0, 'No launcher script found');
  assert.equal(html.includes('{{{'), false, 'Unresolved Unity template variable');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, 'Duplicate HTML element IDs');
  return { inlineScripts: inlineScripts.length, elementIds: ids.length, htmlSha256: digest(html) };
});

await check('Native export and browser release provenance are validated', async () => {
  const manifestPath = path.join(buildRoot, 'build-manifest.json');
  try { await fs.access(manifestPath); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { unityRebuilt: false, reason: 'No rebuild manifest; the player remains the supplied compiled artifact.' };
  }
  const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  let result;
  let shellOverlay = false;
  try { await fs.access(path.join(buildRoot, 'shell-release.json')); shellOverlay = true; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const validator = shellOverlay ? 'validate-published-webgl.py' : 'import-cloud-build.py';
  const arguments_ = shellOverlay
    ? [buildRoot, '--project-root', projectRoot]
    : [buildRoot, '--validate-only', '--artifacts-only'];
  try {
    result = execFileSync(python, [path.join(projectRoot, 'tools', validator), ...arguments_],
      { encoding: 'utf8', timeout: 120000, maxBuffer: 1024 * 1024 });
  } catch (error) {
    throw new Error(String(error.stderr || error.message).trim());
  }
  const verification = JSON.parse(result);
  assert.equal(verification.validated, true);
  if (shellOverlay) {
    assert.equal(verification.nativeBuildReused, true);
    assert.equal(verification.unityRebuiltThisRelease, false);
    assert.equal(verification.unityRebuilt, false);
  } else assert.equal(verification.unityRebuilt, true);
  report.unityRebuilt = verification.unityRebuilt;
  report.nativeBuildReused = shellOverlay;
  report.buildMetadata = verification;
  return verification;
});

await check('Inline, Unity and recovered-menu JavaScript parse', async () => {
  new vm.Script(launcherSource, { filename: 'index.html:inline' });
  const scripts = [compiledArtifact('.loader.js'), compiledArtifact('.framework.js')];
  async function menuScripts(directory) {
    for (const entry of await fs.readdir(path.join(buildRoot, directory), { withFileTypes: true })) {
      const relative = directory + '/' + entry.name;
      if (entry.isDirectory()) await menuScripts(relative);
      else if (entry.isFile() && entry.name.endsWith('.js')) scripts.push(relative);
    }
  }
  await menuScripts('Menu');
  for (const name of ['Menu/online-client.js', 'Menu/online.js']) {
    try { await fs.access(path.join(buildRoot, name)); scripts.push(name); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const name of scripts) {
    new vm.Script(await fs.readFile(path.join(buildRoot, name), 'utf8'), { filename: name });
  }
  return { parsedScripts: inlineScripts.length + scripts.length, executedUnityLoader: false };
});

await check('Recovered menu artwork, fonts and style references are intact', async () => {
  const menuRoot = path.join(buildRoot, 'Menu');
  const provenance = JSON.parse(await fs.readFile(path.join(menuRoot, 'assets/provenance.json'), 'utf8'));
  assert.ok(provenance.assets.length > 0, 'No recovered menu asset provenance');
  for (const asset of provenance.assets) {
    const bytes = await fs.readFile(path.join(menuRoot, 'assets', asset.file));
    assert.equal(digest(bytes), asset.sha256, `Recovered asset mismatch: ${asset.file}`);
  }
  const css = await fs.readFile(path.join(menuRoot, 'menu.css'), 'utf8');
  const menu = await fs.readFile(path.join(menuRoot, 'menu.js'), 'utf8');
  const refs = new Set([...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(match => match[1]));
  for (const match of menu.matchAll(/asset\("([^"]+)"/g)) refs.add(`assets/${match[1]}`);
  for (const ref of refs) {
    assert.ok(!/^\w+:/.test(ref), `Unexpected external menu resource: ${ref}`);
    const local = path.resolve(menuRoot, ref);
    assert.ok(!path.relative(menuRoot, local).startsWith('..'), 'Menu resource escapes its directory');
    assert.ok((await fs.stat(local)).size > 0, `Empty menu resource: ${ref}`);
  }
  return { verifiedOriginalAssets: provenance.assets.length, referencedMenuResources: refs.size };
});

await check('All launcher-referenced asset files exist and are nonempty', async () => {
  const h = harness(); await h.load();
  const refs = new Set([h.loader.src]);
  for (const key of ['dataUrl', 'frameworkUrl', 'codeUrl', 'workerUrl']) if (h.call.config[key]) refs.add(h.call.config[key]);
  for (const match of html.matchAll(/\b(?:src|href|poster)="([^"]+)"/g)) {
    if (!match[1].startsWith('#') && !match[1].startsWith('data:')) refs.add(match[1]);
  }
  const assets = [];
  for (const ref of refs) {
    assert.ok(!/^\w+:/.test(ref), `Unexpected external asset: ${ref}`);
    const localPath = path.resolve(buildRoot, decodeURIComponent(ref.split(/[?#]/)[0]));
    assert.ok(!path.relative(buildRoot, localPath).startsWith('..'), `Asset escapes build directory: ${ref}`);
    const bytes = await fs.readFile(localPath); assert.ok(bytes.length > 0, `Empty asset: ${ref}`);
    assets.push({ path: ref, sizeBytes: bytes.length, sha256: digest(bytes) });
  }
  return { assets, optionalStreamingAssetsDirectory: h.call.config.streamingAssetsUrl };
});

await check('Exported WebAssembly module validates and compiles in Node V8', async () => {
  const bytes = await fs.readFile(path.join(buildRoot, compiledArtifact('.wasm')));
  assert.deepEqual([...bytes.subarray(0, 8)], [0, 97, 115, 109, 1, 0, 0, 0]);
  assert.ok(WebAssembly.validate(bytes), 'WebAssembly.validate rejected the exported module');
  const module = await WebAssembly.compile(bytes);
  return { sizeBytes: bytes.length, imports: WebAssembly.Module.imports(module).length,
    exports: WebAssembly.Module.exports(module).length, instantiated: false,
    note: 'V8 compilation is not a Unity source rebuild; unityRebuilt is established separately by export-manifest verification.' };
});

await check('Unity data header and all entry ranges are valid', async () => {
  const bytes = await fs.readFile(path.join(buildRoot, compiledArtifact('.data')));
  const magic = Buffer.from('UnityWebData1.0\0', 'ascii');
  assert.ok(bytes.subarray(0, magic.length).equals(magic), 'Unexpected Unity data format');
  const headerEnd = bytes.readUInt32LE(magic.length);
  assert.ok(headerEnd >= magic.length + 4 && headerEnd <= bytes.length, 'Invalid header length');
  let offset = magic.length + 4; const entries = [], names = new Set();
  while (offset < headerEnd) {
    assert.ok(offset + 12 <= headerEnd, 'Truncated data entry');
    const start = bytes.readUInt32LE(offset), size = bytes.readUInt32LE(offset + 4), nameSize = bytes.readUInt32LE(offset + 8);
    offset += 12;
    assert.ok(offset + nameSize <= headerEnd, 'Filename escapes header');
    const name = bytes.subarray(offset, offset + nameSize).toString('utf8'); offset += nameSize;
    assert.ok(name.length && !names.has(name), `Empty or duplicate entry: ${name}`); names.add(name);
    assert.ok(start >= headerEnd && start + size <= bytes.length, `Entry escapes data payload: ${name}`);
    entries.push({ name, sizeBytes: size });
  }
  assert.equal(offset, headerEnd); assert.ok(names.has('data.unity3d'), 'Main Unity data entry missing');
  return { sizeBytes: bytes.length, headerBytes: headerEnd, entries };
});

await check('Missing loader file shows recoverable failure', () => {
  const h = harness(); h.loader.onerror(); expectFailure(h, /Could not load/);
});
await check('Loaded script without Unity factory fails clearly', async () => {
  const h = harness({ missingFactory: true }); await h.load(); expectFailure(h, /without createUnityInstance/);
});
await check('Unavailable WebAssembly is handled before loader injection', () => {
  const h = harness({ wasm: false }); expectFailure(h); assert.equal(h.loader, undefined);
});
await check('Unavailable WebGL 2 is handled before loader injection', () => {
  const h = harness({ webgl: false }); expectFailure(h); assert.equal(h.loader, undefined);
});
await check('Throwing graphics probe is handled', () => {
  const h = harness({ webglThrows: true }); expectFailure(h); assert.equal(h.loader, undefined);
});
await check('Direct file URL produces hosting guidance', () => {
  const h = harness({ protocol: 'file:' }); expectFailure(h, /HTTP\(S\)/); assert.equal(h.loader, undefined);
});
await check('Rejected Unity initialization is handled', async () => {
  const h = harness({ mode: 'reject' }); await h.load(); expectFailure(h, /Unity initialization rejected/);
});
await check('Synchronous Unity exception is handled', async () => {
  const h = harness({ mode: 'throw' }); await h.load(); expectFailure(h, /Synchronous Unity startup failure/);
});
await check('Progress is clamped, monotonic and ignores nonfinite values', async () => {
  const h = harness({ mode: 'pending' }); await h.load();
  for (const [value, expected] of [[-1, 0], [0.4, 40], [0.2, 40], [NaN, 40], [Infinity, 40], [1.5, 100]]) {
    h.call.progress(value); assert.equal(h.window.kammelnaStatus.progress, expected);
    assert.equal(h.elements.get('progress').getAttribute('aria-valuenow'), String(expected));
    assert.equal(h.elements.get('progress-fill').style.width, expected + '%');
  }
});
await check('Loader timeout fires at 30 seconds and ignores late load', async () => {
  const h = harness(); await h.advance(29999); assert.notEqual(h.window.kammelnaStatus.phase, 'error');
  await h.advance(1); expectFailure(h, /30 seconds/); await h.load(); expectFailure(h); assert.equal(h.call, null);
});
await check('Slow Unity startup offers retry without falsely failing', async () => {
  const h = harness({ mode: 'pending' }); await h.load(); await h.advance(45000);
  assert.equal(h.elements.get('slow-retry').hidden, true); await h.advance(5000);
  assert.equal(h.elements.get('slow-retry').hidden, false); assert.equal(h.window.kammelnaStatus.phase, 'loading');
  h.call.progress(0.2); assert.equal(h.elements.get('slow-retry').hidden, true);
  assert.equal(h.elements.get('error-panel').hidden, true);
});
await check('Background visibility does not cause a false stall warning', async () => {
  const h = harness({ mode: 'pending' }); await h.load(); h.document.hidden = true; await h.advance(60000);
  assert.equal(h.elements.get('slow-retry').hidden, true);
  h.document.hidden = false; h.document.emit('visibilitychange'); await h.advance(45000);
  assert.equal(h.elements.get('slow-retry').hidden, true);
});
await check('Successful startup reaches ready and clears timers', async () => {
  const h = harness(); await h.load();
  assert.equal(h.window.kammelnaStatus.phase, 'ready'); assert.equal(h.document.body.dataset.state, 'ready');
  assert.equal(h.window.kammelnaStatus.progress, 100); assert.equal(h.window.kammelnaUnity, h.instance);
  assert.equal(h.elements.get('loading').hidden, true); assert.equal(h.elements.get('error-panel').hidden, true);
  assert.equal(h.elements.get('loading').getAttribute('aria-busy'), 'false');
  assert.equal(h.elements.get('fullscreen').hidden, false); assert.equal(h.timers.size, 0); assert.ok(h.probeReleased);
});
await check('Graphics context loss after startup shows restart UI', async () => {
  const h = harness(); await h.load(); h.elements.get('unity-canvas').emit('webglcontextlost');
  expectFailure(h, /graphics context was lost/);
});
await check('Late Unity success after failure is discarded and quit', async () => {
  const h = harness({ mode: 'pending' }); await h.load(); h.elements.get('unity-canvas').emit('webglcontextlost');
  h.resolve(); await flush(); expectFailure(h); assert.equal(h.quits, 1); assert.equal(h.window.kammelnaUnity, undefined);
});
await check('Fatal Unity banner cannot be overwritten by ready state', async () => {
  const h = harness({ mode: 'banner-error' }); await h.load(); expectFailure(h, /fatal error/); assert.equal(h.quits, 1);
});
await check('Nonfatal Unity banner permits successful startup', async () => {
  const h = harness({ mode: 'banner-warning' }); await h.load();
  assert.equal(h.window.kammelnaStatus.phase, 'ready'); assert.deepEqual(h.logs, ['Unity warning']);
});
await check('Retry buttons request page reload', async () => {
  const failure = harness(); failure.loader.onerror(); failure.elements.get('retry').emit('click'); assert.equal(failure.reloads, 1);
  const slow = harness({ mode: 'pending' }); await slow.load(); await slow.advance(50000);
  slow.elements.get('slow-retry').emit('click'); assert.equal(slow.reloads, 1);
});
await check('Tablet render scale respects configured pixel budget', async () => {
  const h = harness({ devicePixelRatio: 3 }); await h.load();
  const scale = h.call.config.devicePixelRatio;
  assert.ok(scale >= 0.5 && scale <= 2); assert.ok(1024 * 1366 * scale * scale <= 2500000.01);
  return { simulatedCssWidth: 1024, simulatedCssHeight: 1366, suppliedRenderScale: scale };
});
await check('Fullscreen control remains hidden when unsupported', async () => {
  const h = harness({ fullscreen: false }); await h.load(); assert.equal(h.elements.get('fullscreen').hidden, true);
});

if (html.includes('KammelnaUseBrowserTable')) {
  await check('Default browser table remains usable without WebGL2', () => {
    const h = harness({ browserTable: true, webgl: false });
    assert.equal(h.window.KammelnaUseBrowserTable, true);
    assert.equal(h.window.kammelnaStatus.browserReady, true);
    assert.equal(h.window.browserLobbyReady, true);
    assert.equal(h.elements.get('error-panel').hidden, true);
    assert.equal(h.elements.get('loading').hidden, true);
    assert.equal(h.loader, undefined);
  });
  await check('Default browser table starts without a native download or WebAssembly', async () => {
    const h = harness({ browserTable: true, wasm: false, webglThrows: true });
    h.elements.get('unity-canvas').emit('webglcontextlost');
    assert.equal(h.window.kammelnaStatus.browserReady, true);
    assert.equal(h.window.kammelnaStatus.phase, 'ready');
    assert.equal(h.window.browserLobbyReady, true);
    assert.equal(h.document.body.dataset.state, 'ready');
    assert.equal(h.elements.get('error-panel').hidden, true);
    assert.equal(h.elements.get('loading').hidden, true);
    assert.equal(h.loader, undefined);
    assert.equal(h.call, null);
    assert.equal(h.probeReleased, false);
    assert.equal(h.timers.size, 0);
    assert.equal(h.elements.get('fullscreen').hidden, false);
    h.elements.get('fullscreen').emit('click');
    assert.equal(h.document.fullscreenElement, h.document.documentElement);
  });
}

report.passed = report.tests.filter(test => test.passed).length;
report.failed = report.tests.length - report.passed;
report.result = report.failed ? 'failed' : 'passed';
await fs.mkdir(path.dirname(reportPath), { recursive: true });
await fs.writeFile(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(`${report.passed}/${report.tests.length} checks passed. ${report.scope}`);
console.log(`Report: ${reportPath}`);
for (const test of report.tests.filter(test => !test.passed)) console.error(`FAIL ${test.name}: ${test.error}`);
process.exitCode = report.failed ? 1 : 0;
