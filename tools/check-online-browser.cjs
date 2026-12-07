#!/usr/bin/env node
'use strict';
// Explicit live browser integration check. Uses isolated temporary contexts,
// installed Chrome, and the real Unity backend. No browser download, existing
// profile, tracing/storage-state export, sandbox disabling, or billing changes.
// Run only after compiling the new online-capable WASM and publishing KammelnaWeb.
// Requires ONLINE_LIVE_TEST=1; keep this as an explicit post-build/manual gate.
// Every execution creates four temporary guest identities whose profiles remain.
// CHROME_BIN, PLAYWRIGHT_MODULE, WEBGL_ROOT, ONLINE_TEST_OUTPUT are configurable.
// ONLINE_NATIVE_CLIENTS=2 (default) or 4: the remaining clients are lightweight
// browser pages running the same real service client, without another Unity VM.

const assert=require('node:assert/strict');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const http=require('node:http');
const path=require('node:path');
const crypto=require('node:crypto');
const repo=path.resolve(__dirname,'..');
const buildRoot=path.resolve(process.env.WEBGL_ROOT||process.argv[2]||path.join(repo,'Builds/WebGL'));
const outputDir=path.resolve(process.env.ONLINE_TEST_OUTPUT||process.argv[3]||path.join(repo,'BuildReports/online-browser'));
const chrome=process.env.CHROME_BIN||'/usr/bin/google-chrome';
const nativeCount=Number(process.env.ONLINE_NATIVE_CLIENTS||2);
assert.ok(nativeCount===2||nativeCount===4,'ONLINE_NATIVE_CLIENTS must be 2 or 4');
const runId=crypto.randomBytes(4).toString('hex'),password='browser-'+crypto.randomBytes(12).toString('hex');
const pages=[],contexts=[],secrets=[password];let browser,server,baseUrl;
const report={startedAt:new Date().toISOString(),runId,scope:'Mocked DOM workflows plus real UGS state in four isolated browser identities, with native Unity acknowledgements and card actions in at least two clients. No complete match or device-specific Safari claim.',passed:false,nativeClients:nativeCount,serviceClients:4,chromiumSandbox:true,browserDownloaded:false,softwareRendererFallbackUsed:false,steps:[],screenshots:[],console:[],pageErrors:[],httpErrors:[],failedRequests:[],cleanup:[]};
const fatalUnity=/SendMessage: object .+(?:not found!|does not have receiver)|Failed to execute SendMessage|memory access out of bounds|RuntimeError:|\b(?:[A-Za-z_][\w]*\.)*\w*Exception(?=\s*:|\s*$)/i;
function redact(value){let text=typeof value==='string'?value:JSON.stringify(value);for(const secret of secrets)text=text.split(secret).join('[redacted]');return text.replace(/eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,'[redacted-token]');}
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function step(name,fn){const started=Date.now();try{const details=await fn();report.steps.push({name,passed:true,milliseconds:Date.now()-started,...details});console.log('PASS '+name);}catch(error){report.steps.push({name,passed:false,milliseconds:Date.now()-started,error:redact(error.message)});throw error;}}
function observe(page,label){
  page.on('console',m=>report.console.push({client:label,type:m.type(),text:redact(m.text())}));
  page.on('pageerror',e=>report.pageErrors.push({client:label,message:redact(e.message)}));
  page.on('response',r=>{if(r.status()>=400)report.httpErrors.push({client:label,status:r.status(),url:r.url()});});
  page.on('requestfailed',r=>report.failedRequests.push({client:label,url:r.url(),failure:r.failure()?.errorText||''}));
}
async function startServer(){
  assert.ok(fs.existsSync(path.join(buildRoot,'index.html')),'Built index.html is missing');
  const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.wasm':'application/wasm','.data':'application/octet-stream','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.ttf':'font/ttf','.otf':'font/otf','.ogg':'audio/ogg','.wav':'audio/wav'};
  server=http.createServer(async(req,res)=>{
    try{
      if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}
      const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if(pathname==='/favicon.ico'){res.writeHead(204);res.end();return;}
      if(['/__probe','/__service','/__ui'].includes(pathname)){
        const scripts=pathname==='/__service'?'<script src="/Menu/online-client.js"></script>':pathname==='/__ui'?'<link rel="stylesheet" href="/Menu/menu.css"><link rel="stylesheet" href="/Menu/online.css"><div id="kammelna-lobby"></div><script src="/Menu/online.js"></script><script>KammelnaOnline.connect(window.__uiBridge)</script>':'';
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Isolated online test</title>'+scripts);return;
      }
      const file=path.resolve(buildRoot,'.'+(pathname==='/'?'/index.html':pathname));
      if(!file.startsWith(buildRoot+path.sep)){res.writeHead(403);res.end();return;}
      const stat=await fsp.stat(file);if(!stat.isFile()){res.writeHead(404);res.end();return;}
      let ext=path.extname(file),encoding;
      if(ext==='.gz'||ext==='.br'){encoding=ext==='.gz'?'gzip':'br';ext=path.extname(file.slice(0,-path.extname(file).length));}
      res.writeHead(200,{'Content-Type':mime[ext]||'application/octet-stream','Content-Length':stat.size,'Cache-Control':'no-store',...(encoding?{'Content-Encoding':encoding}:{})});
      if(req.method==='HEAD')res.end();else fs.createReadStream(file).on('error',()=>res.destroy()).pipe(res);
    }catch(error){res.writeHead(error.code==='ENOENT'?404:500);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});baseUrl=`http://127.0.0.1:${server.address().port}/`;
}
async function launch(){
  assert.ok(fs.existsSync(chrome),'Use installed Chrome through CHROME_BIN');
  const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright-core');
  for(const explicit of [false,true]){
    if(explicit&&!/^(1|true)$/i.test(process.env.CI||''))throw Error('Explicit SwiftShader fallback is restricted to this isolated CI run');
    const args=['--use-gl=angle','--use-angle=swiftshader','--enable-webgl','--disable-background-timer-throttling','--disable-renderer-backgrounding'];
    if(explicit)args.push('--enable-unsafe-swiftshader');
    browser=await chromium.launch({executablePath:chrome,headless:true,chromiumSandbox:true,args});
    const context=await browser.newContext(),probe=await context.newPage();await probe.goto(baseUrl+'__probe');
    const graphics=await probe.evaluate(()=>{const canvas=document.createElement('canvas'),gl=canvas.getContext('webgl2');if(!gl)return null;const ext=gl.getExtension('WEBGL_debug_renderer_info');const result={version:gl.getParameter(gl.VERSION),renderer:gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)};const lose=gl.getExtension('WEBGL_lose_context');if(lose)lose.loseContext();return result;});
    await context.close();if(graphics){report.graphics=graphics;report.browserVersion=browser.version();report.softwareRendererFallbackUsed=explicit;return;}
    await browser.close();browser=null;
  }
  throw Error('WebGL2 is unavailable in installed Chrome');
}
async function screenshot(page,name){
  const file=name+'.png',buffer=await page.screenshot({path:path.join(outputDir,file),animations:'disabled'});report.screenshots.push({file,bytes:buffer.length,sha256:hash(buffer)});
}
function assertRuntime(){
  assert.deepEqual(report.pageErrors,[],'Browser JavaScript exception');
  assert.deepEqual(report.console.filter(x=>fatalUnity.test(x.text)),[],'Native runtime/SendMessage error');
  assert.deepEqual(report.httpErrors,[],'An asset or real service returned an unexpected HTTP error');
  assert.deepEqual(report.failedRequests.filter(x=>!/ERR_ABORTED/.test(x.failure)),[],'Unexpected failed browser request');
}
async function installNativeRecorder(page){
  await page.evaluate(()=>{
    window.__onlineSmoke={acks:[],rejected:[],actions:[],commands:[]};
    const online=window.KammelnaOnline;
    for(const [method,key] of [['onStateApplied','acks'],['onViewRejected','rejected'],['onAction','actions']]){
      const original=online[method];if(typeof original!=='function')throw Error('Missing online callback '+method);
      online[method]=function(value){window.__onlineSmoke[key].push(value);return original.apply(this,arguments);};
    }
    const original=window.kammelnaUnity.SendMessage;
    window.kammelnaUnity.SendMessage=function(target,method,arg){window.__onlineSmoke.commands.push({target,method});return original.apply(this,arguments);};
  });
}
async function view(page){return page.evaluate(()=>window.KammelnaServices.getState());}
async function refresh(page){return page.evaluate(()=>window.KammelnaServices.refresh());}
async function request(page,route,body={}){return page.evaluate(({route,body})=>window.KammelnaServices.request(route,body),{route,body});}
async function waitAck(page,version){
  await page.bringToFront();
  await page.waitForFunction(version=>window.__onlineSmoke.acks.some(a=>a.version===version),version,{timeout:20000});
  assert.deepEqual(await page.evaluate(()=>window.__onlineSmoke.rejected),[],'Native renderer rejected a server view');
  await page.waitForFunction(()=>window.KammelnaBridge.getView()==='online'&&document.getElementById('kammelna-lobby').hidden);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function waitActionFinished(page){
  await page.waitForFunction(()=>window.__onlineSmoke.commands.filter(command=>command.method==='OnlineActionFinished').length>=window.__onlineSmoke.actions.length,null,{timeout:20000});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
}
async function clickCard(page){
  const state=await view(page),game=state.room.game,action=game.actions.find(a=>a.kind==='card');assert.ok(action,'Own seat has no legal card');
  const index=game.hand.indexOf(action.card),n=game.hand.length,spacing=n<2?0:Math.min(116,798/(n-1)),x=-spacing*(n-1)*0.5+spacing*index;
  const bounds=await page.locator('#unity-canvas').boundingBox();assert.ok(bounds);const scale=Math.min(bounds.width/1080,bounds.height/1920);
  const left=bounds.x+(bounds.width-1080*scale)/2,top=bounds.y+(bounds.height-1920*scale)/2;
  await page.bringToFront();await page.mouse.click(left+(540+x)*scale,top+1654*scale);
  await page.waitForFunction(id=>window.__onlineSmoke.actions.includes(id),action.id,{timeout:10000});
  await page.waitForFunction(version=>window.KammelnaServices.getState().room?.game?.version>version,game.version,{timeout:20000});
  const next=await view(page);await waitAck(page,next.room.game.version);await waitActionFinished(page);return next;
}

async function mockedUi(){
  const context=await browser.newContext({viewport:{width:709,height:1536},locale:'ar'}),page=await context.newPage();observe(page,'ui-mock');
  try{
    await page.addInitScript(()=>{
      const clone=x=>JSON.parse(JSON.stringify(x));
      const fixture=window.__uiFixture={ensureCalls:0,calls:[],rejectRoute:null,attack:false,state:{revision:0,user:null,room:null,publicRooms:[],friends:[],requests:[],sentRequests:[],invitations:[],blocked:[],leaderboard:[],globalChat:[]},connection:{status:'idle',connected:false},listeners:[]};
      fixture.emit=()=>fixture.listeners.forEach(fn=>fn(clone(fixture.state),clone(fixture.connection)));
      window.KammelnaServices={hasSavedSession:()=>false,getState:()=>clone(fixture.state),getConnection:()=>clone(fixture.connection),startPolling:()=>{},stopPolling:()=>{},subscribe:fn=>{fixture.listeners.push(fn);fn(clone(fixture.state),clone(fixture.connection));return()=>{};},ensureSession:async()=>{fixture.ensureCalls++;fixture.state.user={id:'ui-player',name:'ضيف الفحص',handle:'UI-FRIEND',stats:{games:0,wins:0},wallpaper:'classic'};fixture.connection={status:'online',connected:true};fixture.emit();return clone(fixture.state);},request:async(route,body)=>{fixture.calls.push({route,body:clone(body)});if(fixture.rejectRoute===route){const e=Error('فشل اختبار الطلب');e.code=route==='/rooms/join'?'ROOM_PASSWORD_INCORRECT':'REQUEST_REJECTED';fixture.rejectRoute=null;throw e;}if(route==='/profile')fixture.state.user.name=body.name;fixture.state.revision++;fixture.emit();return clone(fixture.state);}};
      window.KammelnaLobby={getPlayerName:()=>fixture.state.user?.name||'ضيف الفحص',getWallpaper:()=>({id:'classic'}),setWallpaper:()=>{},setProfile:()=>{},setConnectionStatus:()=>{},show:()=>{},hide:()=>{}};
      window.KammelnaNativeCapabilities={online:true,wallpaper:true,stateAck:true};
      window.__uiBridge={isReady:()=>true,sendNative:async()=>true,presentOnlineRoom:async()=>true,showOnlineHome:async()=>true,startOfflineGame:async()=>true,onStateApplied:()=>{},onViewRejected:()=>{}};
    });
    await page.goto(baseUrl+'__ui');await page.waitForFunction(()=>!!window.KammelnaOnline);
    assert.equal(await page.evaluate(()=>window.__uiFixture.ensureCalls),0,'Fresh UI connect must not authenticate');
    await page.evaluate(()=>window.KammelnaOnline.getLobbyCallbacks().onCreateRoom());
    const form=page.locator('.ko-create-form');await form.locator('[name=roomName]').fill('غرفة فحص');await form.locator('[name=visibility]').selectOption('private');
    assert.equal(await form.locator('[name=password]').evaluate(el=>el.required),true);assert.equal(await form.locator('[name=locked]').isChecked(),true);
    await form.locator('[name=password]').fill('abc');await form.locator('[type=submit]').click();assert.equal(await page.evaluate(()=>window.__uiFixture.calls.length),0);
    await form.locator('[name=password]').fill('ui-only-room-key');await page.evaluate(()=>{window.__uiFixture.rejectRoute='/rooms/create';});await form.locator('[type=submit]').click();await page.getByText('فشل اختبار الطلب',{exact:true}).waitFor();
    assert.equal(await form.locator('[name=roomName]').inputValue(),'غرفة فحص');assert.equal(await form.locator('[name=password]').inputValue(),'ui-only-room-key');
    await page.evaluate(()=>window.KammelnaOnline.getLobbyCallbacks().onRooms());await page.getByRole('button',{name:'الدخول برمز',exact:true}).click();
    await page.locator('[name=roomCode]').fill('ROOMONE');await page.locator('[name=roomPassword]').fill('wrong-key');await page.evaluate(()=>{window.__uiFixture.rejectRoute='/rooms/join';});await page.getByRole('button',{name:'الانضمام إلى الجلسة',exact:true}).click();await page.getByText('فشل اختبار الطلب',{exact:true}).waitFor();
    assert.equal(await page.locator('[name=roomCode]').inputValue(),'ROOMONE');assert.equal(await page.locator('[name=roomPassword]').inputValue(),'wrong-key');
    await page.evaluate(()=>window.KammelnaOnline.getLobbyCallbacks().onProfileChange({name:'الاسم الجديد'}));assert.equal(await page.evaluate(()=>window.__uiFixture.state.user.name),'الاسم الجديد');
    await page.evaluate(()=>window.KammelnaOnline.getLobbyCallbacks().onChat());const draft=page.locator('.ko-chat-input');await draft.fill('مسودة تبقى');await draft.focus();
    await page.evaluate(()=>{window.__uiFixture.state.globalChat=[{messageId:'remote-message',id:'remote',name:'<img src=x onerror="window.__uiFixture.attack=true">',text:'<script>window.__uiFixture.attack=true</script>',at:Date.now()}];window.__uiFixture.emit();});
    assert.equal(await draft.inputValue(),'مسودة تبقى');assert.equal(await draft.evaluate(el=>document.activeElement===el),true);
    assert.ok((await page.locator('.ko-messages').innerText()).includes('<script>'));assert.equal(await page.locator('.ko-messages script,.ko-messages img').count(),0);assert.equal(await page.evaluate(()=>window.__uiFixture.attack),false);
    await screenshot(page,'00-mocked-chat-draft');return {checks:['no fresh automatic auth','private password required','create failure preserves fields','join failure preserves fields','profile callback','chat focus and draft preserved','remote strings rendered as text']};
  }finally{await context.close();}
}

async function main(){
  await fsp.mkdir(outputDir,{recursive:true});
  try{
    assert.ok(/^(1|true)$/i.test(process.env.ONLINE_LIVE_TEST||''),'Set ONLINE_LIVE_TEST=1 for this explicit live-service check; it creates four guest profiles.');
    await startServer();await step('installed Chrome provides sandboxed WebGL2',launch);
    await step('online HTML workflows preserve input and render remote text safely',mockedUi);
    await step('new native capability and real service client load in isolated contexts',async()=>{
      for(let i=0;i<4;i++){
        const context=await browser.newContext({viewport:{width:709,height:1536},deviceScaleFactor:1,locale:'ar',hasTouch:true,reducedMotion:'reduce'});contexts.push(context);const page=await context.newPage();pages.push(page);observe(page,'player-'+i);page.setDefaultTimeout(20000);
        // Keep this gate explicitly on the unchanged native presentation. The
        // default browser table has a separate interaction/engine test suite.
        await page.goto(baseUrl+(i<nativeCount?'?table=native':'__service'),{waitUntil:'domcontentloaded'});
        if(i<nativeCount){
          await page.waitForFunction(()=>['ready','error'].includes(window.kammelnaStatus?.phase),null,{timeout:180000});
          assert.equal(await page.evaluate(()=>window.kammelnaStatus.phase),'ready');
          await page.waitForFunction(()=>window.KammelnaNativeCapabilities?.online&&window.KammelnaNativeCapabilities?.stateAck,null,{timeout:20000});
          const capabilities=await page.evaluate(()=>window.KammelnaNativeCapabilities||{});assert.equal(capabilities.online,true,'Compile the new online-capable WASM before running this gate');assert.equal(capabilities.stateAck,true,'Native state acknowledgement is required');
          await page.waitForFunction(()=>window.KammelnaBridge?.isReady());await installNativeRecorder(page);
        }else await page.waitForFunction(()=>!!window.KammelnaServices);
        assert.equal(await page.evaluate(()=>window.KammelnaServices.getState().user),null,'Fresh browser context must not auto-create a guest');
      }
      assertRuntime();return {nativeClients:nativeCount,isolatedContexts:4};
    });
    await step('four browser guests create and join their private room',async()=>{
      for(let i=0;i<4;i++)await pages[i].evaluate(name=>window.KammelnaServices.ensureSession(name),`فحص متصفح ${runId} ${i+1}`);
      const created=await request(pages[0],'/rooms/create',{name:`غرفة فحص ${runId}`,gameType:'baloot',visibility:'private',password});report.roomCode=created.room.code;
      for(let i=1;i<4;i++)await request(pages[i],'/rooms/join',{code:created.room.code,password});
      const states=await Promise.all(pages.map(refresh));assert.equal(new Set(states.map(s=>s.user.id)).size,4);report.playerIds=states.map(s=>s.user.id);
      for(let i=0;i<nativeCount;i++){
        await pages[i].evaluate(()=>window.KammelnaOnline.getLobbyCallbacks().onCreateRoom());
        await pages[i].getByRole('heading',{name:'غرفتك',exact:true}).waitFor();await pages[i].evaluate(()=>window.KammelnaServices.stopPolling());
      }
      return {humanSeats:states[0].room.players.filter(p=>!p.bot).length};
    });
    await step('actual room start opens distinct private hands in native Unity',async()=>{
      await pages[0].getByRole('button',{name:'ابدأ بأربعة لاعبين',exact:true}).click();
      await pages[0].waitForFunction(()=>!!window.KammelnaServices.getState().room?.game);await waitAck(pages[0],1);
      for(let i=1;i<nativeCount;i++){await refresh(pages[i]);await waitAck(pages[i],1);}
      const states=await Promise.all(pages.map(refresh));const cards=states.flatMap(s=>s.room.game.hand);assert.equal(cards.length,20);assert.equal(new Set(cards).size,20);
      report.initialHands=states.map(s=>({seat:s.room.seat,hand:s.room.game.hand}));
      for(let i=0;i<nativeCount;i++){await pages[i].evaluate(()=>window.KammelnaServices.stopPolling());await screenshot(pages[i],`01-player-${i}-five-cards`);}
      assertRuntime();return {version:1,distinctPrivateCards:20};
    });
    await step('native bid button and two real card clicks reach the server',async()=>{
      const start=await view(pages[0]),sun=start.room.game.actions.find(a=>a.kind==='sun');assert.ok(sun);
      await pages[0].evaluate(id=>window.kammelnaUnity.SendMessage('Action '+id,'Press'),sun.id);
      await pages[0].waitForFunction(id=>window.__onlineSmoke.actions.includes(id),sun.id);await waitAck(pages[0],2);
      await waitActionFinished(pages[0]);
      await refresh(pages[1]);await waitAck(pages[1],2);
      assert.equal((await view(pages[0])).room.game.phase,'playing');
      for(let i=0;i<2;i++){await screenshot(pages[i],`02-player-${i}-eight-cards`);}
      let state=await clickCard(pages[0]);assert.equal(state.room.game.version,3);
      await refresh(pages[1]);await waitAck(pages[1],3);state=await clickCard(pages[1]);assert.equal(state.room.game.version,4);
      return {nativeBid: true,nativeCardClicks:2,version:4};
    });
    await step('all four live clients agree after a complete trick',async()=>{
      for(let i=2;i<4;i++){const current=await refresh(pages[i]);const action=current.room.game.actions.find(a=>a.kind==='card');assert.ok(action);await request(pages[i],'/rooms/play',{actionId:action.id,matchId:current.room.matchId});}
      const states=await Promise.all(pages.map(refresh));assert.equal(new Set(states.map(s=>s.room.game.version)).size,1);assert.equal(states[0].room.game.version,6);assert.equal(states[0].room.game.lastTrick.cards.length,4);
      for(let i=0;i<nativeCount;i++){await waitAck(pages[i],6);await screenshot(pages[i],`03-player-${i}-trick-complete`);}
      report.finalHands=states.map(s=>({seat:s.room.seat,hand:s.room.game.hand}));assert.ok(states.every(s=>s.user.stats.games===0));
      assertRuntime();return {version:6,completedTricks:1,handCounts:states[0].room.game.counts,rankedGamesAdded:0};
    });
    report.passed=true;
  }catch(error){report.error=redact(error.stack||error.message);console.error(redact(error.message));process.exitCode=1;}
  finally{
    for(let i=0;i<pages.length;i++){
      try{
        const page=pages[i];if(page.isClosed())continue;
        const hasUser=await page.evaluate(()=>{window.KammelnaServices?.stopPolling();return !!window.KammelnaServices?.getState().user;});
        if(hasUser){await request(page,'/rooms/leave');report.cleanup.push({client:i,leftRoom:true});}
        if(i<nativeCount)report['nativeClient'+i]=await page.evaluate(()=>window.__onlineSmoke||{});
      }catch(error){report.cleanup.push({client:i,leftRoom:false,error:redact(error.message)});report.passed=false;process.exitCode=1;}
    }
    if(browser)await browser.close();if(server)await new Promise(resolve=>server.close(resolve));
    report.finishedAt=new Date().toISOString();report.notes=['Fresh test guest profiles remain with zero completed games. Their session tokens were never exported.','The last human leaving removes the temporary room. No global chat or ranked result was written.','Native acknowledgement comes from compiled C# through the jslib callback, not a fabricated JavaScript acknowledgement.','The mock HTML scenario is separate from the live Unity/backend scenarios.'];
    await fsp.writeFile(path.join(outputDir,'report.json'),redact(JSON.stringify(report,null,2))+'\n');
    console.log(JSON.stringify({passed:report.passed,outputDir,steps:report.steps.length},null,2));
  }
}
main().catch(error=>{console.error(redact(error.message));process.exitCode=1;});
