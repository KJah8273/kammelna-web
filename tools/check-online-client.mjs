#!/usr/bin/env node
// No-network regression tests for the actual browser authentication/state client.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';

const source=await readFile(new URL('../Assets/WebGLTemplates/Kammelna/Menu/online-client.js',import.meta.url),'utf8');
const response=(status,data,headers={})=>({ok:status<400,status,headers:{get:key=>headers[key]||null},text:async()=>JSON.stringify(data)});
const cloud=data=>response(200,{output:{ok:true,serverTime:100,...data}});
const initial={revision:1,user:{id:'player-A',name:'ضيف'},room:null};

function harness(handler=()=>null,{savedToken=''}={}){
  const calls=[],storage=new Map(),timers=new Map(),events={};let timerId=0,authCount=0;
  if(savedToken)storage.set('kammelna-ugs-session-v1',savedToken);
  const context={window:{crypto:webcrypto},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{visibilityState:'visible',addEventListener:(e,f)=>{events[e]=f;}},AbortController,Uint8Array,Set,Date,JSON,Math,Number,Error,TypeError,Object,Array,Promise,
    setTimeout:(fn,ms)=>{timers.set(++timerId,{fn,ms});return timerId;},clearTimeout:id=>timers.delete(id)};
  context.fetch=async(url,options)=>{
    const call={url,body:JSON.parse(options.body),headers:options.headers,signal:options.signal};calls.push(call);
    const custom=handler(call);if(custom!==null&&custom!==undefined)return custom;
    if(url.includes('/authentication/')){authCount++;return response(200,{userId:'player-A',idToken:`access-${authCount}`,sessionToken:`session-${authCount}`,expiresIn:3600});}
    if(call.body.params.route==='/session')return cloud(initial);
    throw Error('Unhandled mocked route: '+call.body.params.route);
  };
  vm.createContext(context);vm.runInContext(source,context,{filename:'online-client.js'});
  return {api:context.window.KammelnaServices,calls,storage,timers,context,events,
    routes:route=>calls.filter(c=>c.body.params?.route===route),
    scheduled:()=>Array.from(timers.entries()).filter(([,t])=>t.ms!==15000),
    runTimer:async id=>{const timer=timers.get(id);assert.ok(timer);timers.delete(id);await timer.fn();}};
}

test('no implicit authentication; persist only session token; listeners can unsubscribe',async()=>{
  const h=harness();assert.equal(h.calls.length,0);assert.equal(h.api.getState().serverTime,0);h.api.startPolling();assert.equal(h.calls.length,0);
  let seen=0;const off=h.api.subscribe(()=>seen++);assert.equal(seen,1);
  const state=await h.api.ensureSession('ضيف');assert.equal(state.user.id,'player-A');assert.equal(state.serverTime,100);
  assert.equal(h.storage.size,1);assert.equal(h.storage.get('kammelna-ugs-session-v1'),'session-1');
  assert.ok(!JSON.stringify([...h.storage]).includes('access-'));assert.ok(!JSON.stringify(h.api.getState()).includes('session-'));
  assert.equal(h.api.hasSavedSession(),true);const count=seen;off();h.api.stopPolling();assert.equal(seen,count);assert.equal(h.timers.size,0);
});

test('one HTTP 401 refresh retries the exact same mutation request ID',async()=>{
  let attempts=0;
  const h=harness(call=>call.body.params?.route==='/profile'?(attempts++===0?response(401,{}):cloud({revision:2,user:{id:'player-A',name:'خالد'}})):null);
  await h.api.ensureSession('ضيف');await h.api.request('/profile',{name:'خالد'});
  const writes=h.routes('/profile');assert.equal(writes.length,2);
  assert.equal(writes[0].body.params.requestId,writes[1].body.params.requestId);
  assert.equal(writes[0].headers.Authorization,'Bearer access-1');assert.equal(writes[1].headers.Authorization,'Bearer access-2');
  assert.equal(h.storage.get('kammelna-ugs-session-v1'),'session-2');assert.equal(h.api.getState().user.name,'خالد');
  assert.equal(h.calls.filter(c=>c.url.endsWith('/session-token')).length,1);
});

test('a lost mutation response retries once with the same operation and keeps its receipt',async()=>{
  const receipts=new Map();let writes=0;
  const h=harness(call=>{
    if(call.body.params?.route!=='/rooms/chat')return null;
    const p=call.body.params;
    if(!receipts.has(p.requestId)){
      writes++;
      receipts.set(p.requestId,{revision:2,room:{code:'ROOM',chat:[{messageId:p.requestId,text:p.body.text}]}});
      return Promise.reject(new TypeError('response lost after commit'));
    }
    return cloud({...receipts.get(p.requestId),replayed:true});
  });
  await h.api.ensureSession('ضيف');
  const state=await h.api.request('/rooms/chat',{code:'ROOM',text:'مرة واحدة'});
  const attempts=h.routes('/rooms/chat');
  assert.equal(writes,1);assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0].body,attempts[1].body);
  assert.equal(state.room.chat.length,1);assert.equal(h.api.getConnection().status,'online');
});

test('transport recovery and one token refresh share a single mutation ID',async()=>{
  let count=0;
  const h=harness(call=>{
    if(call.body.params?.route!=='/profile')return null;
    count++;
    if(count===1)return Promise.reject(new TypeError('network interrupted'));
    if(count===2)return response(401,{});
    return cloud({revision:2,user:{id:'player-A',name:'خالد'}});
  });
  await h.api.ensureSession('ضيف');await h.api.request('/profile',{name:'خالد'});
  const attempts=h.routes('/profile');assert.equal(attempts.length,3);
  assert.equal(new Set(attempts.map(c=>c.body.params.requestId)).size,1);
  assert.equal(h.calls.filter(c=>c.url.endsWith('/session-token')).length,1);
  assert.equal(h.api.getState().user.name,'خالد');
});

test('persistent transport failure is bounded and never changes the session identity',async()=>{
  const h=harness(call=>call.body.params?.route==='/profile'?Promise.reject(new TypeError('offline')):null);
  await h.api.ensureSession('ضيف');
  await assert.rejects(h.api.request('/profile',{name:'خالد'}),error=>error.code==='NETWORK_ERROR');
  assert.equal(h.routes('/profile').length,2);
  assert.equal(h.api.getConnection().status,'offline');assert.equal(h.api.getConnection().busy,0);
  assert.equal(h.api.getState().user.id,'player-A');
  assert.equal(h.calls.filter(c=>c.url.endsWith('/anonymous')).length,1);
});

test('partial responses merge and a late older response cannot roll back state',async()=>{
  let release;
  const h=harness(call=>{
    switch(call.body.params?.route){
      case '/rooms':return cloud({revision:2,rooms:[{code:'ROOM'}]});
      case '/chat':return cloud({revision:3,globalChat:[{messageId:'message',text:'مرحبا'}]});
      case '/me':return new Promise(resolve=>{release=resolve;});
      case '/profile':return cloud({revision:5,user:{id:'player-A',name:'الجديد'},room:{matchId:'new-match'}});
      case '/leaderboard':return cloud({revision:5,serverTime:101,leaderboard:[{rank:1,name:'فائز',wins:1}]});
      default:return null;
    }
  });
  await h.api.ensureSession('ضيف');await h.api.request('/rooms');await h.api.request('/chat');
  assert.equal(h.api.getState().user.id,'player-A');assert.equal(h.api.getState().publicRooms[0].code,'ROOM');
  const refresh=h.api.refresh();await new Promise(setImmediate);await h.api.request('/profile',{name:'الجديد'});
  release(cloud({revision:4,user:{id:'player-A',name:'قديم'},room:null}));await refresh;await h.api.request('/leaderboard');
  const state=h.api.getState();assert.equal(state.revision,5);assert.equal(state.serverTime,101);assert.equal(state.user.name,'الجديد');assert.equal(state.room.matchId,'new-match');assert.equal(state.globalChat.length,1);assert.equal(state.leaderboard.length,1);
});

test('invalid server clock metadata cannot leak into the client countdown',async()=>{
  let revision=1;
  const h=harness(call=>call.body.params?.route==='/me'?cloud({revision:++revision,serverTime:'Infinity'}):null);
  await h.api.ensureSession('ضيف');await h.api.refresh();
  assert.equal(h.api.getState().serverTime,0);
});

test('concurrent refreshes share one request, and polling responds to visibility without overlap',async()=>{
  let release,hold=true;
  const h=harness(call=>call.body.params?.route==='/me'?(hold?new Promise(resolve=>{release=resolve;}):cloud({revision:2,room:{matchId:'match'}})):null);
  await h.api.ensureSession('ضيف');const one=h.api.refresh(),two=h.api.refresh();await new Promise(setImmediate);
  assert.equal(h.routes('/me').length,1);release(cloud({revision:2,room:{matchId:'match'}}));await Promise.all([one,two]);
  hold=false;h.api.startPolling();assert.equal(h.scheduled().length,1);assert.equal(h.scheduled()[0][1].ms,0);
  await h.runTimer(h.scheduled()[0][0]);assert.equal(h.scheduled().length,1);assert.equal(h.scheduled()[0][1].ms,2500);
  h.context.document.visibilityState='hidden';h.events.visibilitychange();assert.equal(h.scheduled()[0][1].ms,30000);
  h.context.document.visibilityState='visible';h.events.visibilitychange();assert.equal(h.scheduled()[0][1].ms,0);
  h.api.stopPolling();assert.equal(h.timers.size,0);
});

test('play includes match ID, password rejection is actionable, and server rate limit backs off',async()=>{
  const h=harness(call=>{
    const route=call.body.params?.route;
    if(route==='/session')return cloud({...initial,room:{matchId:'match-A'}});
    if(route==='/rooms/play')return cloud({revision:2,room:{matchId:'match-A'}});
    if(route==='/rooms/join')return response(200,{output:{ok:false,status:403,error:'Incorrect room password'}});
    if(route==='/me')return response(200,{output:{ok:false,status:429,error:'Please wait',retryAfterMs:50000}});
    return null;
  });
  await h.api.ensureSession('ضيف');await h.api.request('/rooms/play',{actionId:'1:pass'});
  assert.equal(h.routes('/rooms/play')[0].body.params.body.matchId,'match-A');
  await assert.rejects(h.api.request('/rooms/join',{code:'ROOM',password:'wrong'}),error=>error.code==='ROOM_PASSWORD_INCORRECT'&&error.status===403);
  assert.equal(h.routes('/rooms/join').length,1,'a rejected operation is not a transport failure');
  h.api.startPolling();await h.runTimer(h.scheduled()[0][0]);assert.equal(h.api.getConnection().lastError.code,'RATE_LIMITED');assert.ok(h.scheduled()[0][1].ms>=50000);
  h.api.stopPolling();
});

test('two timed-out attempts keep identity and retained state while reporting offline',async()=>{
  const h=harness(call=>call.body.params?.route==='/me'?new Promise((resolve,reject)=>call.signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'})))):null);
  await h.api.ensureSession('ضيف');const result=h.api.refresh();await new Promise(setImmediate);
  for(let attempt=0;attempt<2;attempt++){
    const timeout=Array.from(h.timers.entries()).find(([,t])=>t.ms===15000);assert.ok(timeout);await h.runTimer(timeout[0]);
    await Promise.resolve();await Promise.resolve();
  }
  await assert.rejects(result,error=>error.code==='TIMEOUT'&&error.status===408);
  assert.equal(h.routes('/me').length,2);
  assert.equal(h.api.getState().user.id,'player-A');assert.equal(h.api.getConnection().status,'offline');assert.equal(h.api.getConnection().busy,0);
  assert.equal(h.calls.filter(c=>c.url.endsWith('/anonymous')).length,1);
});

test('invalid saved identity never silently creates a replacement anonymous account',async()=>{
  const h=harness(call=>call.url.endsWith('/session-token')?response(401,{}):null,{savedToken:'existing-session'});
  await assert.rejects(h.api.ensureSession('ضيف'),error=>error.code==='SESSION_EXPIRED');
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].body.sessionToken,'existing-session');
  assert.equal(h.storage.get('kammelna-ugs-session-v1'),'existing-session');assert.equal(h.api.getState().user,null);
});

test('an explicit authentication gateway failure recovers once for concurrent session callers',async()=>{
  let attempts=0;
  const h=harness(call=>call.url.endsWith('/anonymous')&&attempts++===0?response(502,{}):null);
  const one=h.api.ensureSession('ضيف'),two=h.api.ensureSession('ضيف');
  await new Promise(setImmediate);
  assert.equal(h.calls.length,1);assert.equal(h.api.getConnection().status,'connecting');
  assert.equal(h.scheduled().length,1);assert.equal(h.scheduled()[0][1].ms,1000);
  assert.equal(h.storage.size,0,'a failed response must not invent or save an identity');
  await h.runTimer(h.scheduled()[0][0]);
  const states=await Promise.all([one,two]);
  assert.equal(states[0].user.id,'player-A');assert.equal(states[1].user.id,'player-A');
  assert.equal(h.calls.filter(c=>c.url.endsWith('/anonymous')).length,2);
  assert.equal(h.routes('/session').length,1);assert.equal(h.storage.get('kammelna-ugs-session-v1'),'session-1');
  assert.equal(h.api.getConnection().status,'online');assert.equal(h.api.getConnection().lastError,null);
  assert.equal(h.timers.size,0);
});

test('persistent authentication gateway failures stop after three attempts and preserve the saved identity',async()=>{
  const h=harness(call=>call.url.endsWith('/session-token')?response(503,{}):null,{savedToken:'existing-session'});
  const result=h.api.ensureSession('ضيف');
  const rejected=assert.rejects(result,error=>error.code==='SERVICE_UNAVAILABLE'&&error.status===503);
  for(const wait of [1000,2500]){
    await new Promise(setImmediate);assert.equal(h.scheduled().length,1);assert.equal(h.scheduled()[0][1].ms,wait);
    await h.runTimer(h.scheduled()[0][0]);
  }
  await rejected;
  assert.equal(h.calls.length,3);assert.ok(h.calls.every(c=>c.url.endsWith('/session-token')&&c.body.sessionToken==='existing-session'));
  assert.equal(h.storage.get('kammelna-ugs-session-v1'),'existing-session');assert.equal(h.api.getState().user,null);
  assert.equal(h.api.getConnection().status,'offline');assert.equal(h.timers.size,0);
});

test('authentication rate limiting respects Retry-After before reusing the saved session',async()=>{
  let attempts=0;
  const h=harness(call=>call.url.endsWith('/session-token')&&attempts++===0?response(429,{}, {'Retry-After':'4'}):null,{savedToken:'existing-session'});
  const result=h.api.ensureSession('ضيف');await new Promise(setImmediate);
  assert.equal(h.calls.length,1);assert.equal(h.scheduled()[0][1].ms,4000);
  await h.runTimer(h.scheduled()[0][0]);await result;
  const authCalls=h.calls.filter(c=>c.url.includes('/authentication/'));
  assert.equal(authCalls.length,2);assert.ok(authCalls.every(c=>c.url.endsWith('/session-token')&&c.body.sessionToken==='existing-session'));
  assert.equal(h.api.getConnection().status,'online');assert.equal(h.timers.size,0);
});

test('a long authentication Retry-After is reported without an early retry',async()=>{
  const h=harness(call=>call.url.endsWith('/anonymous')?response(429,{}, {'Retry-After':'45'}):null);
  await assert.rejects(h.api.ensureSession('ضيف'),error=>error.code==='RATE_LIMITED'&&error.retryAfterMs===45000);
  assert.equal(h.calls.length,1);assert.equal(h.timers.size,0);assert.equal(h.storage.size,0);
});

test('an uncertain anonymous network failure is not retried as another guest creation',async()=>{
  const h=harness(call=>call.url.endsWith('/anonymous')?Promise.reject(new TypeError('response lost')):null);
  await assert.rejects(h.api.ensureSession('ضيف'),error=>error.code==='NETWORK_ERROR');
  assert.equal(h.calls.length,1);assert.equal(h.storage.size,0);assert.equal(h.timers.size,0);
  assert.equal(h.api.getState().user,null);assert.equal(h.api.getConnection().status,'offline');
});
