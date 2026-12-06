#!/usr/bin/env node
// Explicit live integration check. Creates four temporary guest identities in
// the configured Unity project, then removes their room and friendship. Never
// completes a rated game, submits a score, or writes global community chat.
import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const PROJECT=process.env.KAMMELNA_PROJECT_ID||'fc16d10b-06a2-4f37-8319-3c1bc83a0a2a';
const ENVIRONMENT=process.env.KAMMELNA_ENVIRONMENT||'production';
const SCRIPT=process.env.KAMMELNA_CLOUD_SCRIPT||'KammelnaWeb';
const outIndex=process.argv.indexOf('--out');
const output=resolve(outIndex>=0?process.argv[outIndex+1]:process.env.KAMMELNA_ONLINE_REPORT||'/tmp/kammelna-online-live-report.json');
const AUTH='https://player-auth.services.api.unity.com/v1/authentication/';
const CLOUD=`https://cloud-code.services.api.unity.com/v1/projects/${PROJECT}/scripts/${SCRIPT}`;
const runId=randomUUID().slice(0,8),secrets=new Set(),actors=[];
const report={startedAt:new Date().toISOString(),projectId:PROJECT,environment:ENVIRONMENT,script:SCRIPT,transport:'direct UGS REST, Node fetch',runId,steps:[],cleanup:[],passed:false};
let roomCode=null;

function redact(value){let text=typeof value==='string'?value:JSON.stringify(value);for(const secret of secrets)if(secret)text=text.split(secret).join('[redacted]');return text.replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted-token]');}
async function http(url,{method='POST',body,headers={}}={}){
  const response=await fetch(url,{method,headers:{...(body===undefined?{}:{'Content-Type':'application/json'}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  const text=await response.text();let data;try{data=JSON.parse(text);}catch{data={};}
  return {status:response.status,ok:response.ok,data,headers:response.headers};
}
async function authenticate(actor){
  const response=await http(AUTH+(actor.sessionToken?'session-token':'anonymous'),{body:actor.sessionToken?{sessionToken:actor.sessionToken}:{},headers:{ProjectId:PROJECT,UnityEnvironment:ENVIRONMENT}});
  assert.equal(response.status,200,'Unity Authentication must succeed');
  const data=response.data;assert.equal(typeof data.idToken,'string');assert.equal(typeof data.sessionToken,'string');assert.equal(typeof data.userId,'string');
  secrets.add(data.idToken);secrets.add(data.sessionToken);
  if(actor.id)assert.equal(data.userId,actor.id,'token refresh must preserve identity');
  Object.assign(actor,{id:data.userId,idToken:data.idToken,sessionToken:data.sessionToken});
}
async function call(actor,route,body={},requestId=randomUUID()){
  const read=['/me','/rooms','/health','/leaderboard','/chat'].includes(route);
  const params={route,body,...(read?{}:{requestId})};
  for(let attempt=0;attempt<2;attempt++){
    const response=await http(CLOUD,{body:{params},headers:{Authorization:`Bearer ${actor.idToken}`}});
    if(response.status===401&&attempt===0){await authenticate(actor);continue;}
    assert.equal(response.status,200,`Cloud Code HTTP error on ${route}: ${response.status}`);
    let result=response.data.output;
    if(typeof result==='string')result=JSON.parse(result);
    assert.ok(result&&typeof result.ok==='boolean',`invalid Cloud Code output on ${route}`);
    return result;
  }
  throw Error('Authentication retry did not complete');
}
async function ok(actor,route,body={},requestId){
  const result=await call(actor,route,body,requestId);
  assert.equal(result.ok,true,`${route}: ${result.status||''} ${result.error||''}`);return result;
}
async function step(name,fn){
  const start=Date.now();
  try{const details=await fn();report.steps.push({name,passed:true,milliseconds:Date.now()-start,...details});console.log(`PASS ${name}`);}
  catch(error){report.steps.push({name,passed:false,milliseconds:Date.now()-start,error:redact(error.message)});throw error;}
}
function privateFieldsAbsent(value){
  if(!value||typeof value!=='object')return;
  for(const [key,item] of Object.entries(value)){assert.ok(!['hands','stock','deck','password','hash','salt','receipts','limits','matchPlayers'].includes(key),`private field leaked: ${key}`);privateFieldsAbsent(item);}
}

try{
  await step('browser CORS preflights',async()=>{
    for(const [url,headers] of [[AUTH+'anonymous','content-type,projectid,unityenvironment'],[CLOUD,'authorization,content-type']]){
      const response=await http(url,{method:'OPTIONS',headers:{Origin:'https://kjah8273.github.io','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':headers}});
      assert.ok([200,204].includes(response.status));
      assert.ok(['*','https://kjah8273.github.io'].includes(response.headers.get('access-control-allow-origin')));
      const allowed=(response.headers.get('access-control-allow-headers')||'').toLowerCase();for(const header of headers.split(','))assert.ok(allowed==='*'||allowed.includes(header),`CORS must allow ${header}`);
    }
  });
  await step('four distinct authenticated guests',async()=>{
    for(let i=0;i<4;i++){const actor={};actors.push(actor);await authenticate(actor);const result=await ok(actor,'/session',{name:`فحص ${runId} ${i+1}`});actor.handle=result.user.handle;assert.equal(result.user.id,actor.id);privateFieldsAbsent(result);}
    assert.equal(new Set(actors.map(a=>a.id)).size,4);report.playerIds=actors.map(a=>a.id);
    return {identities:4};
  });
  await step('private world rejects direct player access',async()=>{
    const response=await http(`https://cloud-save.services.api.unity.com/v1/data/projects/${PROJECT}/custom/kammelna-web-v1/private/items?keys=world`,{method:'GET',headers:{Authorization:`Bearer ${actors[0].idToken}`}});
    assert.ok([401,403].includes(response.status),`private world must reject player tokens; got ${response.status}`);
    return {httpStatus:response.status};
  });
  await step('shared friend request and acceptance',async()=>{
    await ok(actors[0],'/friends/request',{handle:actors[1].handle});
    const incoming=await ok(actors[1],'/me');assert.ok(incoming.requests.some(q=>q.from===actors[0].id));
    await ok(actors[1],'/friends/respond',{id:actors[0].id,accept:true});
    const [a,b]=await Promise.all([ok(actors[0],'/me'),ok(actors[1],'/me')]);
    assert.ok(a.friends.some(f=>f.id===actors[1].id));assert.ok(b.friends.some(f=>f.id===actors[0].id));
  });
  await step('named private password room and protected invitation',async()=>{
    const password='test-'+randomBytes(12).toString('hex');secrets.add(password);
    const created=await ok(actors[0],'/rooms/create',{name:`فحص خاص ${runId}`,visibility:'private',gameType:'baloot',password});
    roomCode=created.room.code;report.roomCode=roomCode;assert.equal(created.room.locked,true);privateFieldsAbsent(created);
    await ok(actors[0],'/rooms/invite',{id:actors[1].id,code:roomCode});
    const invited=await ok(actors[1],'/me');assert.ok(invited.invitations.some(i=>i.code===roomCode));
    const directory=await ok(actors[1],'/rooms');assert.ok(!directory.rooms.some(r=>r.code===roomCode));
    assert.equal((await call(actors[1],'/rooms/join',{code:roomCode})).status,403);
    assert.equal((await call(actors[1],'/rooms/join',{code:roomCode,password:'wrong-password'})).status,403);
    for(let i=1;i<4;i++){const joined=await ok(actors[i],'/rooms/join',{code:roomCode,password});assert.equal(joined.room.seat,i);privateFieldsAbsent(joined);}
    const room=await ok(actors[0],'/me');assert.equal(room.room.players.length,4);assert.ok(room.room.players.every(p=>!p.bot));
    return {humanPlayers:4,missingPasswordRejected:true,wrongPasswordRejected:true};
  });
  await step('shared room chat, replay safety, and global chat read',async()=>{
    const text=`فحص اتصال ${runId}`,requestId=randomUUID();
    // Force one real HTTP authentication rejection, then refresh and retry the
    // same mutation ID; no real token is written to disk or stdout.
    actors[2].idToken='deliberately-invalid-integration-test-token';
    await ok(actors[2],'/rooms/chat',{text,code:roomCode},requestId);
    const replay=await ok(actors[2],'/rooms/chat',{text,code:roomCode},requestId);assert.equal(replay.replayed,true);
    const other=await ok(actors[3],'/me');assert.equal(other.room.chat.filter(m=>m.messageId===requestId).length,1);assert.equal(other.room.chat.find(m=>m.messageId===requestId).id,actors[2].id);
    const global=await ok(actors[0],'/chat');assert.ok(Array.isArray(global.globalChat));privateFieldsAbsent(global);
    return {roomMessageDeliveredOnce:true,authRefreshPreservedIdentity:true,globalChatRead:true};
  });
  await step('four-player deal and one authoritative trick',async()=>{
    assert.equal((await call(actors[1],'/rooms/start',{bots:false})).status,403);
    const started=await ok(actors[0],'/rooms/start',{bots:false});assert.equal(started.room.rankingEligible,true);
    const views=await Promise.all(actors.map(a=>ok(a,'/me')));
    const hands=views.flatMap((v,i)=>{privateFieldsAbsent(v);assert.equal(v.room.seat,i);assert.equal(v.room.game.hand.length,5);return v.room.game.hand;});assert.equal(new Set(hands).size,20);
    let current=views[started.room.game.turn];const buyer=current.room.game.actions.find(a=>a.kind==='sun');assert.ok(buyer);
    current=await ok(actors[current.room.seat],'/rooms/play',{matchId:current.room.matchId,actionId:buyer.id});
    assert.equal(current.room.game.phase,'playing');assert.deepEqual(current.room.game.counts,[8,8,8,8]);
    for(let i=0;i<4;i++){
      const seat=current.room.game.turn,view=await ok(actors[seat],'/me');
      const action=view.room.game.actions.find(a=>a.kind==='card');assert.ok(action);assert.ok(view.room.game.hand.includes(action.card));
      const other=(seat+1)%4;
      if(i===0)assert.equal((await call(actors[other],'/rooms/play',{matchId:view.room.matchId,actionId:action.id})).status,409);
      current=await ok(actors[seat],'/rooms/play',{matchId:view.room.matchId,actionId:action.id});privateFieldsAbsent(current);
    }
    const synced=await Promise.all(actors.map(a=>ok(a,'/me')));
    assert.equal(new Set(synced.map(v=>v.room.game.version)).size,1);
    assert.equal(new Set(synced.map(v=>v.room.game.turn)).size,1);
    assert.equal(current.room.game.lastTrick.cards.length,4);assert.deepEqual(current.room.game.counts,[7,7,7,7]);
    assert.equal(current.room.game.winner,-1);
    return {version:current.room.game.version,completedTricks:current.room.game.tricksDone,ownHandSize:7,allFourViewsAgree:true};
  });
  await step('session refresh reconnects to the same private hand',async()=>{
    const before=await ok(actors[0],'/me');await authenticate(actors[0]);const after=await ok(actors[0],'/me');
    assert.equal(after.room.matchId,before.room.matchId);assert.deepEqual(after.room.game.hand,before.room.game.hand);assert.equal(after.user.id,before.user.id);
  });
  await step('incomplete test match does not create ranking results',async()=>{
    const board=await ok(actors[0],'/leaderboard');assert.ok(board.leaderboard.every(row=>!actors.some(a=>a.id===row.id)));
    for(const actor of actors){const state=await ok(actor,'/me');assert.equal(state.user.stats.games,0);assert.equal(state.user.stats.wins,0);}
  });
  report.passed=true;
}catch(error){report.error=redact(error.message);console.error(redact(error.message));process.exitCode=1;}
finally{
  if(actors.length>=2&&actors[0].id&&actors[1].id){
    try{await ok(actors[0],'/friends/remove',{id:actors[1].id});report.cleanup.push({action:'remove test friendship',passed:true});}
    catch(error){report.cleanup.push({action:'remove test friendship',passed:false,error:redact(error.message)});}
  }
  for(const actor of actors){
    if(!actor.id)continue;
    try{await ok(actor,'/rooms/leave');report.cleanup.push({action:'leave test room',playerId:actor.id,passed:true});}
    catch(error){report.cleanup.push({action:'leave test room',playerId:actor.id,passed:false,error:redact(error.message)});}
  }
  if(report.cleanup.some(x=>!x.passed)){report.passed=false;process.exitCode=1;}
  report.finishedAt=new Date().toISOString();report.notes=['Four guest profiles remain with zero ranked games; auth tokens stayed in process memory.','Only room chat was written; global community chat was read without adding messages.','The room is deleted when its final human participant leaves.','This tests the live REST backend, not rendering in the Unity client.'];
  await mkdir(dirname(output),{recursive:true});await writeFile(output,redact(JSON.stringify(report,null,2))+'\n',{mode:0o600});
  console.log(JSON.stringify({passed:report.passed,steps:report.steps.length,output},null,2));
}
