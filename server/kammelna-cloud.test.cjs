'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {createCloudGame,engines,seed,derivePassword,sha256Tail,SHA256_IV,PASSWORD_ITERATIONS}=require('./kammelna-cloud.js').testing;
const clone=x=>JSON.parse(JSON.stringify(x));

function harness(customEngines=engines){
  let value=seed(),lock=1,time=1000000,sequence=0,conflicts=0;
  const store={
    async read(){await Promise.resolve();return {value:clone(value),lock:String(lock)};},
    async write(next,expected){await Promise.resolve();if(expected!==String(lock)){conflicts++;throw Object.assign(new Error('conflict'),{status:409});}value=clone(next);lock++;}
  };
  const run=createCloudGame({store,engines:customEngines,now:()=>time});
  const id=()=>`request-${String(++sequence).padStart(16,'0')}`;
  return {run,store,id,call:(playerId,route,body={},requestId=id())=>run({playerId,route,body,requestId}),
    snapshot:()=>clone(value),advance:ms=>{time+=ms;},conflicts:()=>conflicts,
    replace:next=>{value=clone(next);lock++;}};
}
async function users(h,count=4){
  for(let i=0;i<count;i++)assert.equal((await h.call(`player${i}`,'/session',{name:`لاعب ${i}`})).ok,true);
}
async function room(h,options={},count=4){
  await users(h,count);
  let result=await h.call('player0','/rooms/create',{name:'طاولة الأصدقاء',gameType:'baloot',visibility:'public',...options});
  assert.equal(result.ok,true,JSON.stringify(result));const code=result.room.code;
  for(let i=1;i<count;i++)assert.equal((await h.call(`player${i}`,'/rooms/join',{code,...(options.password?{password:options.password}:{})})).ok,true);
  return code;
}
function assertNoPrivateFields(value){
  if(!value||typeof value!=='object')return;
  for(const [key,item] of Object.entries(value)){
    assert.ok(!['hands','stock','deck','password','hash','salt','receipts','limits','matchPlayers','buyerHadAce'].includes(key),`private key leaked: ${key}`);
    assertNoPrivateFields(item);
  }
}

test('PBKDF2 and SHA256 match independent Node crypto vectors, including UTF-8 and long HMAC keys',()=>{
  for(const s of ['', 'abc', 'البلوت 🃏', 'a'.repeat(1000)])assert.equal(Buffer.from(sha256Tail(SHA256_IV,Buffer.from(s))).toString('hex'),crypto.createHash('sha256').update(s).digest('hex'));
  for(const [password,salt,iterations] of [['password','salt',1],['password','salt',4096],['كلمة-سر-🃏','salt-العربية',1000],['a'.repeat(100),'long-key',10]])
    assert.equal(derivePassword(password,salt,iterations),crypto.pbkdf2Sync(password,salt,iterations,32,'sha256').toString('hex'));
  assert.equal(derivePassword('full-cost-test','unique-salt'),crypto.pbkdf2Sync('full-cost-test','unique-salt',PASSWORD_ITERATIONS,32,'sha256').toString('hex'));
});

test('four authenticated players get distinct private hands and no outsider can change seats after start',async()=>{
  const h=harness();const code=await room(h);
  const start=await h.call('player0','/rooms/start',{bots:false});assert.equal(start.ok,true);assert.equal(start.room.rankingEligible,true);
  const hands=[];
  for(let i=0;i<4;i++){const state=await h.call(`player${i}`,'/me');assertNoPrivateFields(state);assert.equal(state.room.seat,i);assert.equal(state.room.game.hand.length,5);hands.push(...state.room.game.hand);}
  assert.equal(new Set(hands).size,20);
  await h.call('outsider','/session',{name:'زائر'});
  assert.equal((await h.call('outsider','/rooms/join',{code})).status,409);
  assert.equal((await h.call('outsider','/me')).room,null);
  assert.equal((await h.call('player2','/rooms/play',{actionId:start.room.game.actions[0]?.id,matchId:start.room.matchId})).ok,false);
  const left=await h.call('player1','/rooms/leave');assert.equal(left.room,null);
  const state=await h.call('player0','/me');assert.equal(state.room.rankingEligible,false);assert.equal(state.room.players[1].bot,true);
  assert.equal((await h.call('player1','/rooms/join',{code})).status,409);
});

test('password joins enforce missing/wrong/right values, redact secrets, and bind retries to the password',async()=>{
  const h=harness();await users(h,2);
  const secret='Test-room-secret-🔐';
  const requestId=h.id();
  const created=await h.call('player0','/rooms/create',{name:'غرفة خاصة',visibility:'public',password:secret},requestId);
  assert.equal(created.ok,true);assert.equal(created.room.locked,true);assertNoPrivateFields(created);
  const code=created.room.code;
  assert.equal((await h.call('player1','/rooms/join',{code})).status,403);
  assert.equal((await h.call('player1','/rooms/join',{code,password:'incorrect-password'})).status,403);
  assert.equal(h.snapshot().users.player1.limits.join.count,2,'failed joins consume persistent limit');
  const joined=await h.call('player1','/rooms/join',{code,password:secret});assert.equal(joined.ok,true);assertNoPrivateFields(joined);
  const stored=h.snapshot();assert.ok(!JSON.stringify(stored).includes(secret));assert.ok(!JSON.stringify(stored).includes('incorrect-password'));
  assert.equal(stored.rooms[code].password.algorithm,'pbkdf2-sha256');
  assert.equal(stored.rooms[code].password.hash.length,64);
  const duplicate=await h.call('player0','/rooms/create',{name:'غرفة خاصة',visibility:'public',password:secret},requestId);
  assert.equal(duplicate.ok,true);assert.equal(duplicate.replayed,true);
  const changed=await h.call('player0','/rooms/create',{name:'غرفة خاصة',visibility:'public',password:'different-password'},requestId);
  assert.equal(changed.status,409);
});

test('bad join attempts persist through errors and throttle before further password work',async()=>{
  const h=harness();await users(h,2);
  const created=await h.call('player0','/rooms/create',{password:'some-secret',visibility:'private'});
  const code=created.room.code;
  for(let i=0;i<12;i++)assert.equal((await h.call('player1','/rooms/join',{code})).status,403);
  const before=h.snapshot();const denied=await h.call('player1','/rooms/join',{code,password:'some-secret'});
  assert.equal(denied.status,429);assert.ok(denied.retryAfterMs>0);assert.equal(before.users.player1.limits.join.count,12);
  h.advance(60001);assert.equal((await h.call('player1','/rooms/join',{code,password:'some-secret'})).ok,true);
});

test('only host changes lock before start, invites cannot bypass it, and profile updates are atomic',async()=>{
  const h=harness();await users(h,2);
  const other=await h.call('player1','/me');
  assert.equal((await h.call('player0','/friends/request',{handle:other.user.handle})).ok,true);
  assert.equal((await h.call('player1','/friends/respond',{id:'player0',accept:true})).ok,true);
  const created=await h.call('player0','/rooms/create',{visibility:'private',password:'room-pass'}),code=created.room.code;
  assert.equal((await h.call('player0','/rooms/invite',{id:'player1',code})).ok,true);
  const invited=await h.call('player1','/me');assert.equal(invited.invitations.length,1);assertNoPrivateFields(invited);
  assert.equal((await h.call('player1','/rooms/join',{code})).status,403);
  await h.call('player1','/rooms/join',{code,password:'room-pass'});
  assert.equal((await h.call('player1','/rooms/settings',{locked:false})).status,403);
  assert.equal((await h.call('player0','/rooms/settings',{locked:false})).room.locked,false);
  assert.equal((await h.call('player0','/rooms/settings',{locked:true})).ok,false);
  assert.equal((await h.call('player0','/rooms/settings',{password:'new-room-pass',locked:true})).room.locked,true);
  assert.equal((await h.call('player0','/rooms/start',{bots:true})).ok,true);
  assert.equal((await h.call('player0','/rooms/settings',{locked:false})).status,409);
  const prior=h.snapshot().users.player0.name;
  assert.equal((await h.call('player0','/profile',{name:'new-name',wallpaper:'https://bad.invalid'})).ok,false);
  assert.equal(h.snapshot().users.player0.name,prior,'failed request must not persist earlier changes');
  assert.equal((await h.call('player0','/profile',{wallpaper:'abha'})).user.wallpaper,'abha');
});

test('CAS retries simultaneous actions without two moves or duplicate messages',async()=>{
  const h=harness();await room(h);
  const s=await h.call('player0','/rooms/start',{bots:false});
  const body={actionId:s.room.game.actions[0].id,matchId:s.room.matchId};
  const results=await Promise.all([h.call('player0','/rooms/play',body),h.call('player0','/rooms/play',body)]);
  assert.equal(results.filter(x=>x.ok).length,1);
  assert.equal((await h.call('player0','/me')).room.game.version,s.room.game.version+1);
  assert.ok(h.conflicts()>0);
  const requestId=h.id();const repeated=await Promise.all([h.call('player0','/chat/send',{text:'مرة واحدة'},requestId),h.call('player0','/chat/send',{text:'مرة واحدة'},requestId)]);
  assert.ok(repeated.every(x=>x.ok));assert.equal(h.snapshot().chat.length,1);assert.equal(repeated.filter(x=>x.replayed).length,1);
  assert.equal((await h.call('player0','/chat/send',{text:'different'},requestId)).status,409);
});

test('chat is authenticated, bounded, rate limited and filtered for blocked players',async()=>{
  const h=harness();await users(h,2);
  assert.equal((await h.call('unknown','/chat/send',{text:'no profile'})).status,401);
  for(let i=0;i<5;i++)assert.equal((await h.call('player1','/chat/send',{text:`رسالة ${i}`})).ok,true);
  assert.equal((await h.call('player1','/chat/send',{text:'too quickly'})).status,429);
  assert.equal((await h.call('player0','/chat')).globalChat.length,5);
  await h.call('player0','/friends/block',{id:'player1'});
  assert.equal((await h.call('player0','/chat')).globalChat.length,0);
  await h.call('player0','/friends/unblock',{id:'player1'});
  for(let i=5;i<45;i++){h.advance(13000);assert.equal((await h.call('player1','/chat/send',{text:`رسالة ${i}`})).ok,true);}
  assert.equal((await h.call('player0','/chat')).globalChat.length,40);
});

test('complete a real Baloot match through four identities; score once and reject previous-match actions',async()=>{
  const h=harness();await room(h);
  let s=await h.call('player0','/rooms/start',{bots:false}),previousAction=null,previousRequest=null;
  const matchId=s.room.matchId;
  for(let turn=0;turn<2500&&s.room.game.winner===-1;turn++){
    const seat=s.room.game.turn;
    s=await h.call(`player${seat}`,'/me');
    const actions=s.room.game.actions;
    const chosen=actions.find(a=>a.kind==='sun')||actions.find(a=>a.kind==='accept')||actions.find(a=>a.kind==='declare')||actions[0];
    assert.ok(chosen,`no legal action at ${s.room.game.phase}`);
    previousAction={actionId:chosen.id,matchId};previousRequest=h.id();
    s=await h.call(`player${seat}`,'/rooms/play',previousAction,previousRequest);
    assert.equal(s.ok,true,JSON.stringify(s));assertNoPrivateFields(s);
    h.advance(1000);
  }
  assert.notEqual(s.room.game.winner,-1,'real engine must finish within action budget');
  const final=h.snapshot(),stats=Object.values(final.users).map(u=>u.stats);
  assert.deepEqual(stats.map(s=>s.games),[1,1,1,1]);assert.equal(stats.reduce((n,s)=>n+s.wins,0),2);assert.equal(stats.reduce((n,s)=>n+s.losses,0),2);
  assert.equal((await h.call('player0','/leaderboard')).leaderboard.length,4);
  for(let i=0;i<8;i++)await h.call(`player${i%4}`,'/me');
  assert.deepEqual(Object.values(h.snapshot().users).map(u=>u.stats),stats);
  const restarted=await h.call('player0','/rooms/start',{bots:false});assert.equal(restarted.ok,true);assert.notEqual(restarted.room.matchId,matchId);
  assert.equal((await h.call('player0','/rooms/play',previousAction)).status,409);
});

test('visible timeout fallback makes the match unranked and cannot fabricate rated wins',async()=>{
  const h=harness();await room(h);
  await h.call('player0','/rooms/start',{bots:false});h.advance(60001);
  const timed=await h.call('player2','/me');assert.equal(timed.ok,true);
  assert.equal(timed.room.rankingEligible,false);assert.equal(timed.room.unrankedReason,'timeout');
  assert.equal(timed.room.autoMoves.length,1);assert.equal(timed.room.autoMoves[0].reason,'timeout');
  assert.equal(timed.room.autoMoves[0].seat,0);assert.ok(Object.values(h.snapshot().users).every(u=>u.stats.games===0));
});

test('delayed room chat and invitation cannot target a different room',async()=>{
  const h=harness();await users(h,2);
  const friend=(await h.call('player1','/me')).user;
  await h.call('player0','/friends/request',{handle:friend.handle});await h.call('player1','/friends/respond',{id:'player0',accept:true});
  const a=(await h.call('player0','/rooms/create',{name:'Room A'})).room.code;
  await h.call('player0','/rooms/leave');
  const b=(await h.call('player0','/rooms/create',{name:'Room B'})).room.code;
  assert.equal((await h.call('player0','/rooms/chat',{text:'private draft for A',code:a})).status,409);
  assert.equal((await h.call('player0','/rooms/chat',{text:'no target'})).status,409);
  assert.equal((await h.call('player0','/rooms/invite',{id:'player1',code:a})).status,409);
  assert.equal(h.snapshot().rooms[b].chat.length,0);assert.equal(h.snapshot().users.player1.invitations.length,0);
  assert.equal((await h.call('player0','/rooms/chat',{text:'message for B',code:b})).ok,true);
  assert.equal((await h.call('player0','/rooms/invite',{id:'player1',code:b})).ok,true);
});
