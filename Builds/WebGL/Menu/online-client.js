(function () {
  'use strict';

  var PROJECT_ID = 'fc16d10b-06a2-4f37-8319-3c1bc83a0a2a';
  var ENVIRONMENT = 'production';
  var SCRIPT_NAME = 'KammelnaWeb';
  var AUTH_URL = 'https://player-auth.services.api.unity.com/v1/authentication/';
  var CLOUD_URL = 'https://cloud-code.services.api.unity.com/v1/projects/' + PROJECT_ID + '/scripts/' + SCRIPT_NAME;
  var STORAGE_KEY = 'kammelna-ugs-session-v1';
  var READ_ROUTES = ['/me', '/rooms', '/health', '/leaderboard', '/chat'];
  var STATE_FIELDS = ['user', 'room', 'publicRooms', 'friends', 'requests', 'sentRequests', 'invitations', 'blocked', 'leaderboard', 'globalChat'];
  var listeners = new Set();
  var auth = { idToken: '', sessionToken: readSession(), playerId: '', expiresAt: 0 };
  var authPromise = null, sessionPromise = null, refreshPromise = null;
  var ready = false, polling = false, pollTimer = null, pollRunning = false;
  var failures = 0, requestCounter = 0, lastAppliedTime = 0;
  var state = emptyState();
  var connection = { status: 'idle', connected: false, busy: 0, lastSuccessAt: 0, lastError: null, nextPollAt: 0 };

  function emptyState() {
    return { revision: -1, serverTime: 0, user: null, room: null, publicRooms: [], friends: [], requests: [], sentRequests: [], invitations: [], blocked: [], leaderboard: [], globalChat: [] };
  }
  function copy(value) { return JSON.parse(JSON.stringify(value)); }
  function readSession() { try { return localStorage.getItem(STORAGE_KEY) || ''; } catch (_) { return ''; } }
  function saveSession(value) { try { localStorage.setItem(STORAGE_KEY, value); } catch (_) { /* This browser session can continue in memory. */ } }
  function emit() {
    var snapshot = copy(state), status = Object.assign({}, connection);
    listeners.forEach(function (fn) { try { fn(copy(snapshot), Object.assign({}, status)); } catch (_) { /* One UI listener must not stop others. */ } });
  }
  function setConnection(changes) {
    Object.assign(connection, changes);
    connection.connected = connection.status === 'online';
    emit();
  }
  function serviceError(message, code, status, retryAfterMs) {
    var error = new Error(message);
    error.name = 'KammelnaServiceError'; error.code = code || 'SERVICE_ERROR'; error.status = status || 0;
    error.retryAfterMs = Math.max(0, Number(retryAfterMs) || 0);
    return error;
  }
  function readableError(message, status, retryAfterMs) {
    var known = {
      'Room password is required': ['أدخل كلمة مرور الغرفة.', 'ROOM_PASSWORD_REQUIRED'],
      'Incorrect room password': ['كلمة مرور الغرفة غير صحيحة.', 'ROOM_PASSWORD_INCORRECT'],
      'Room password must have 4–64 characters': ['يجب أن تكون كلمة مرور الغرفة من ٤ إلى ٦٤ حرفاً.', 'INVALID_ROOM_PASSWORD'],
      'Room not found': ['لم يتم العثور على الغرفة.', 'ROOM_NOT_FOUND'],
      'This room is full': ['الغرفة مكتملة.', 'ROOM_FULL'],
      'Seats are locked after a match starts': ['بدأت المباراة، ولا يمكن الانضمام إليها الآن.', 'MATCH_ALREADY_STARTED'],
      'Room settings are locked after a match starts': ['لا يمكن تغيير إعدادات الغرفة بعد بدء المباراة.', 'MATCH_ALREADY_STARTED'],
      'Leave your current room first': ['غادر غرفتك الحالية أولاً.', 'ALREADY_IN_ROOM'],
      'Only the host can start': ['منشئ الغرفة هو من يبدأ المباراة.', 'HOST_REQUIRED'],
      'Only the host can edit': ['منشئ الغرفة هو من يغيّر إعداداتها.', 'HOST_REQUIRED'],
      'Wait for four players or choose Fill with bots': ['انتظر اكتمال اللاعبين الأربعة.', 'NEED_FOUR_PLAYERS'],
      'Wait for your turn': ['انتظر دورك.', 'NOT_YOUR_TURN'],
      'This action belongs to a different match': ['هذه الحركة تخص مباراة سابقة. حدّث الطاولة.', 'STALE_ACTION'],
      'The room changed. Open its chat or invitation again.': ['تغيّرت الجلسة. افتح دردشتها أو دعوتها مجدداً.', 'ROOM_CHANGED'],
      'Please sign in again': ['أعد الاتصال بحساب اللعب.', 'SESSION_REQUIRED'],
      'No available player has that friend code': ['لم يتم العثور على لاعب متاح بهذا الرمز.', 'FRIEND_NOT_FOUND'],
      'You are already friends': ['هذا اللاعب موجود في أصدقائك.', 'ALREADY_FRIENDS'],
      'There is already a pending request': ['يوجد طلب صداقة قيد الانتظار.', 'FRIEND_REQUEST_PENDING'],
      'That is your own code': ['هذا رمز حسابك أنت.', 'OWN_FRIEND_CODE'],
      'Request ID was already used for another operation': ['تعارض الطلب. حاول تنفيذ الإجراء من جديد.', 'REQUEST_ID_REUSED'],
      'The table is busy. Please try again.': ['تُحدّث الطاولة الآن. حاول مرة أخرى.', 'STATE_CONFLICT'],
      'Unity Cloud Save setup is incomplete': ['خدمة اللعب لم تكتمل تهيئتها بعد.', 'SERVER_NOT_READY']
    };
    if (known[message]) return serviceError(known[message][0], known[message][1], status, retryAfterMs);
    if (status === 429) return serviceError('طلبات كثيرة. انتظر قليلاً ثم حاول مجدداً.', 'RATE_LIMITED', status, retryAfterMs || 10000);
    if (status >= 500) return serviceError('خدمة اللعب غير متاحة الآن. سنحاول الاتصال مجدداً.', 'SERVICE_UNAVAILABLE', status, retryAfterMs);
    return serviceError(message || 'تعذّر تنفيذ الطلب.', 'REQUEST_REJECTED', status, retryAfterMs);
  }
  function requestId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
      var bytes = new Uint8Array(16); window.crypto.getRandomValues(bytes);
      return Array.prototype.map.call(bytes, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    }
    return 'request-' + Date.now().toString(36) + '-' + (++requestCounter).toString(36) + '-' + Math.random().toString(36).slice(2, 12);
  }
  async function postJson(url, body, headers) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 15000);
    try {
      var response = await fetch(url, { method: 'POST', mode: 'cors', credentials: 'omit', cache: 'no-store', headers: Object.assign({ 'Content-Type': 'application/json' }, headers), body: JSON.stringify(body), signal: controller.signal });
      var text = await response.text(), data;
      try { data = JSON.parse(text); } catch (_) { data = null; }
      if (response.ok && (!data || typeof data !== 'object')) throw serviceError('ورد رد غير صالح من خدمة اللعب.', 'INVALID_RESPONSE', 502);
      var retry = Number(response.headers.get('Retry-After'));
      return { ok: response.ok, status: response.status, data: data, retryAfterMs: Number.isFinite(retry) && retry > 0 ? retry * 1000 : 0 };
    } catch (error) {
      if (error.name === 'AbortError') throw serviceError('انتهت مهلة الاتصال. تحقّق من الإنترنت ثم حاول مجدداً.', 'TIMEOUT', 408);
      if (error.name === 'KammelnaServiceError') throw error;
      throw serviceError('تعذّر الاتصال بخدمة اللعب. تحقّق من الإنترنت.', 'NETWORK_ERROR', 0);
    } finally { clearTimeout(timer); }
  }
  async function authenticate(force, allowAnonymous) {
    if (!force && auth.idToken && Date.now() + 45000 < auth.expiresAt) return;
    if (authPromise) return authPromise;
    authPromise = (async function () {
      var token = auth.sessionToken || readSession();
      if (!token && !allowAnonymous) throw serviceError('اختر اللعب عبر الإنترنت للاتصال أولاً.', 'SESSION_REQUIRED', 401);
      var result;
      // A temporary authentication gateway failure must not strand a new
      // player before polling can start. Share this bounded retry sequence
      // through authPromise and retain the exact saved identity throughout.
      // Do not repeat anonymous creation after an uncertain network timeout.
      for (var attempt = 0; ; attempt++) {
        result = await postJson(AUTH_URL + (token ? 'session-token' : 'anonymous'), token ? { sessionToken: token } : {}, { ProjectId: PROJECT_ID, UnityEnvironment: ENVIRONMENT });
        if (result.ok) break;
        if (result.status === 401 || result.status === 403) throw serviceError('تعذّر استعادة حساب اللعب. يلزم تسجيل الدخول مجدداً.', 'SESSION_EXPIRED', result.status);
        var error = readableError('', result.status, result.retryAfterMs);
        var retryable = [429, 500, 502, 503, 504].indexOf(result.status) >= 0;
        var wait = Math.max(attempt === 0 ? 1000 : 2500, error.retryAfterMs);
        if (!retryable || attempt >= 2 || wait > 10000) throw error;
        await new Promise(function (resolve) { setTimeout(resolve, wait); });
      }
      var data = result.data;
      if (typeof data.idToken !== 'string' || typeof data.sessionToken !== 'string' || typeof data.userId !== 'string') throw serviceError('ورد رد غير صالح من خدمة الدخول.', 'INVALID_AUTH_RESPONSE', 502);
      if (auth.playerId && auth.playerId !== data.userId) { ready = false; state = emptyState(); lastAppliedTime = 0; }
      auth = { idToken: data.idToken, sessionToken: data.sessionToken, playerId: data.userId, expiresAt: Date.now() + Math.max(1, Number(data.expiresIn) || 3600) * 1000 };
      saveSession(data.sessionToken);
    }());
    try { await authPromise; } finally { authPromise = null; }
  }
  function applyResponse(data) {
    var revision = Number(data.revision), serverTime = Number(data.serverTime);
    if (!Number.isFinite(serverTime) || serverTime <= 0) serverTime = 0;
    if (!Number.isFinite(revision)) throw serviceError('وردت حالة لعب غير صالحة.', 'INVALID_STATE', 502);
    if (revision < state.revision || (revision === state.revision && serverTime < lastAppliedTime)) return;
    var next = Object.assign({}, state, { revision: revision, serverTime: serverTime });
    STATE_FIELDS.forEach(function (key) { if (Object.prototype.hasOwnProperty.call(data, key)) next[key] = data[key]; });
    if (Array.isArray(data.rooms)) next.publicRooms = data.rooms;
    state = next; lastAppliedTime = serverTime;
  }
  async function invoke(route, body, id) {
    await authenticate(false, false);
    var params = { route: route, body: body };
    if (id) params.requestId = id;
    // A request can reach Cloud Code even when its response is lost. Reuse the
    // operation ID for one transport retry so the server returns its receipt
    // instead of applying a successful chat, room, or move operation twice.
    var authRetried = false, transportRetried = false;
    for (var attempt = 0; attempt < 3; attempt++) {
      var usedToken = auth.idToken;
      var response;
      try { response = await postJson(CLOUD_URL, { params: params }, { Authorization: 'Bearer ' + usedToken }); }
      catch (error) {
        if (!transportRetried && (error.code === 'NETWORK_ERROR' || error.code === 'TIMEOUT')) {
          transportRetried = true;
          continue;
        }
        throw error;
      }
      if (response.status === 401 && !authRetried) {
        authRetried = true;
        if (auth.idToken === usedToken) await authenticate(true, false);
        continue;
      }
      if (!response.ok) throw readableError('', response.status, response.retryAfterMs);
      var output = response.data.output;
      if (output === undefined && response.data.result !== undefined) output = response.data.result;
      if (typeof output === 'string') { try { output = JSON.parse(output); } catch (_) { output = null; } }
      if (!output || typeof output !== 'object' || typeof output.ok !== 'boolean') throw serviceError('ورد رد غير صالح من خدمة اللعب.', 'INVALID_RESPONSE', 502);
      if (!output.ok) throw readableError(output.error, Number(output.status) || 400, output.retryAfterMs);
      applyResponse(output); return copy(state);
    }
    throw serviceError('تعذّر تجديد حساب اللعب.', 'SESSION_EXPIRED', 401);
  }
  function noteSuccess() { failures = 0; setConnection({ status: 'online', lastSuccessAt: Date.now(), lastError: null }); }
  function noteFailure(error) {
    var connectivity = !error.status || error.status === 408 || error.status === 429 || error.status >= 500 || error.status === 401;
    if (connectivity) failures = Math.min(6, failures + 1);
    setConnection({ status: connectivity ? 'offline' : 'online', lastError: { code: error.code || 'SERVICE_ERROR', message: error.message, status: error.status || 0, retryAfterMs: error.retryAfterMs || 0 } });
  }
  async function runRequest(route, body, id) {
    connection.busy++; emit();
    try { var result = await invoke(route, body, id); noteSuccess(); return result; }
    catch (error) { noteFailure(error); throw error; }
    finally {
      connection.busy--; emit();
      if (polling && ready && !pollRunning) schedulePoll();
    }
  }
  async function ensureSession(name) {
    if (sessionPromise) return sessionPromise;
    if (ready) return refresh();
    sessionPromise = (async function () {
      setConnection({ status: 'connecting', lastError: null });
      try {
        await authenticate(false, true);
        var displayName = typeof name === 'string' ? name.trim().slice(0, 24) : '';
        if (displayName.length < 2) displayName = 'ضيف';
        var result = await runRequest('/session', { name: displayName }, requestId());
        ready = true;
        if (polling) schedulePoll();
        return result;
      } catch (error) { noteFailure(error); throw error; }
    }());
    try { return await sessionPromise; } finally { sessionPromise = null; }
  }
  function request(route, body) {
    if (!ready) return Promise.reject(serviceError('اختر اللعب عبر الإنترنت للاتصال أولاً.', 'SESSION_REQUIRED', 401));
    if (typeof route !== 'string' || !body && body !== undefined || body && (typeof body !== 'object' || Array.isArray(body))) return Promise.reject(serviceError('طلب غير صالح.', 'INVALID_REQUEST', 400));
    var payload = Object.assign({}, body || {});
    if (route === '/rooms/play' && payload.matchId === undefined && state.room) payload.matchId = state.room.matchId;
    if ((route === '/rooms/chat' || route === '/rooms/invite') && payload.code === undefined && state.room) payload.code = state.room.code;
    return runRequest(route, payload, READ_ROUTES.indexOf(route) < 0 ? requestId() : null);
  }
  function refresh() {
    if (refreshPromise) return refreshPromise;
    refreshPromise = request('/me', {});
    return refreshPromise.finally(function () { refreshPromise = null; });
  }
  function delay() {
    var base = document.visibilityState === 'hidden' ? 30000 : state.room ? 2500 : 10000;
    var backoff = failures ? Math.min(60000, 2000 * Math.pow(2, failures)) : 0;
    var retry = connection.lastError ? connection.lastError.retryAfterMs : 0;
    return Math.max(base, backoff, retry || 0);
  }
  function clearPoll() { if (pollTimer !== null) clearTimeout(pollTimer); pollTimer = null; connection.nextPollAt = 0; }
  function schedulePoll(immediate) {
    clearPoll(); if (!polling || !ready || pollRunning) return;
    var wait = immediate ? 0 : delay(); connection.nextPollAt = Date.now() + wait;
    pollTimer = setTimeout(runPoll, wait);
  }
  async function runPoll() {
    pollTimer = null; connection.nextPollAt = 0;
    if (!polling || !ready || pollRunning) return;
    if (connection.busy) { schedulePoll(); return; }
    pollRunning = true;
    try { await refresh(); } catch (_) { /* Connection state and backoff already contain the error. */ }
    finally { pollRunning = false; schedulePoll(); }
  }
  function startPolling() { polling = true; if (ready) schedulePoll(true); }
  function stopPolling() { polling = false; clearPoll(); emit(); }
  document.addEventListener('visibilitychange', function () { if (polling && ready) schedulePoll(document.visibilityState !== 'hidden'); });

  window.KammelnaServices = Object.freeze({
    ensureSession: ensureSession, request: request, refresh: refresh,
    getState: function () { return copy(state); },
    getConnection: function () { return Object.assign({}, connection, { hasSavedSession: Boolean(readSession()) }); },
    hasSavedSession: function () { return Boolean(readSession()); },
    subscribe: function (fn) {
      if (typeof fn !== 'function') throw new TypeError('A listener function is required');
      listeners.add(fn); fn(copy(state), Object.assign({}, connection));
      return function () { listeners.delete(fn); };
    },
    startPolling: startPolling, stopPolling: stopPolling
  });
}());
