// KammelnaWeb: audited adaptation of the user-owned KammelnaGame v2 script.
// Recovered from the Unity dashboard on 2026-12-06. See server/README.md.
// Existing reconstructed rules are preserved; original APK rule parity is not claimed.
const structuredClone=x=>JSON.parse(JSON.stringify(x));
const baloot=(()=>{
// Existing server-side non-cryptographic shuffle source; no client-supplied seed.
function randomInt(max){return Math.floor(Math.random()*max);}


const SUITS=['c','d','h','s'], RANKS=['7','8','9','10','j','q','k','a'];
const NORMAL=['7','8','9','j','q','k','10','a'], TRUMP=['7','8','q','k','10','a','9','j'];
const SUIT_NAMES={c:'♣',d:'♦',h:'♥',s:'♠'};
const deck=()=>SUITS.flatMap(s=>RANKS.map(r=>s+r));
const team=s=>s%2, next=s=>(s+1)%4, partner=s=>(s+2)%4;
const rank=c=>c.slice(1), suit=c=>c[0];
const power=(c,trump='')=>(suit(c)===trump?TRUMP:NORMAL).indexOf(rank(c));
function cardPoints(c,trump=''){return (suit(c)===trump?{j:20,9:14,a:11,10:10,k:4,q:3}:{a:11,10:10,k:4,q:3,j:2})[rank(c)]||0;}
function shuffle(){const d=deck();for(let i=d.length-1;i>0;i--){const j=randomInt(i+1);[d[i],d[j]]=[d[j],d[i]];}return d;}
function sort(h){return h.sort((a,b)=>SUITS.indexOf(suit(a))-SUITS.indexOf(suit(b))||NORMAL.indexOf(rank(b))-NORMAL.indexOf(rank(a)));}
function say(g,seat,text,type=''){g.event={seat,text,type,id:g.version};g.log.push(g.event);g.log=g.log.slice(-40);}
function newGame(options={}){const g={version:1,score:[0,0],target:152,winner:-1,dealer:options.dealer??3,handNumber:0,history:[],log:[]};deal(g);return g;}
function deal(g){
  const d=shuffle();g.handNumber++;g.phase='bidding';g.hands=[[],[],[],[]];
  for(const n of [3,2])for(let k=1;k<=4;k++)g.hands[(g.dealer+k)%4].push(...d.splice(0,n));
  g.hands.forEach(sort);g.upcard=d.shift();g.stock=d;g.turn=next(g.dealer);g.bidRound=1;g.bidCount=0;g.contract=null;g.overcall=[];g.bids=[];
  g.trick=[];g.lastTrick=null;g.tricksDone=0;g.raw=[0,0];g.trickCounts=[0,0];g.played=[];g.melds=[[],[],[],[]];g.declared=[false,false,false,false];g.meldWinner=-1;g.balootSeat=-1;g.balootAnnounced=false;g.result=null;
  say(g,-1,'توزيعة '+g.handNumber,'deal');
}
function trickWinner(trick,trump=''){
  if(!trick.length)return -1;let best=trick[0];
  for(const c of trick.slice(1))if((suit(c.card)===suit(best.card)&&power(c.card,trump)>power(best.card,trump))||(suit(c.card)===trump&&suit(best.card)!==trump))best=c;
  return best.seat;
}
function legalCards(g,seat){
  const hand=g.hands[seat],t=g.trick,trump=g.contract?.suit||'';
  if(!t.length){const other=hand.filter(c=>suit(c)!==trump);return g.contract?.closed&&other.length?other:hand.slice();}
  const lead=suit(t[0].card),follow=hand.filter(c=>suit(c)===lead),winning=trickWinner(t,trump),best=t.find(x=>x.seat===winning).card;
  if(follow.length){if(lead===trump&&team(winning)!==team(seat)){const high=follow.filter(c=>power(c,trump)>power(best,trump));if(high.length)return high;}return follow;}
  if(!trump)return hand.slice();
  const trumps=hand.filter(c=>suit(c)===trump);
  if(!trumps.length)return hand.slice();
  if(team(winning)===team(seat)){
    // Third hand cuts over partner, except an ace or a valid Eika announcement.
    if(t.length!==2||rank(t[0].card)==='a'||t[0].eika)return hand.slice();
    return trumps;
  }
  if(suit(best)!==trump)return trumps;
  const high=trumps.filter(c=>power(c,trump)>power(best,trump));return high.length?high:hand.slice();
}
function findMelds(hand,mode){
  const candidates=[];
  for(const s of SUITS){let run=[];const flush=()=>{for(let n=3;n<=Math.min(5,run.length);n++)for(let start=0;start+n<=run.length;start++){const cards=run.slice(start,start+n),v=n===5?100:n===4?50:20;candidates.push({name:n===5?'مية':n===4?'خمسين':'سرا',raw:v,priority:n===5?800:n===4?200:100,high:RANKS.indexOf(rank(cards[cards.length-1])),cards});}run=[];};for(const r of RANKS){if(hand.includes(s+r))run.push(s+r);else flush();}flush();}
  for(const r of ['10','j','q','k','a'])if(SUITS.every(s=>hand.includes(s+r)))candidates.push({name:r==='a'&&mode==='sun'?'أربعمية':'مية',raw:r==='a'&&mode==='sun'?200:100,priority:r==='a'&&mode==='sun'?1000:300+RANKS.indexOf(r)*50,high:RANKS.indexOf(r),cards:SUITS.map(s=>s+r)});
  candidates.sort((a,b)=>b.priority-a.priority||b.high-a.high);
  const chosen=[];for(const m of candidates)if(chosen.length<2&&!chosen.some(x=>x.cards.some(c=>m.cards.includes(c))))chosen.push(m);return chosen;
}
function completePurchase(g){
  g.contract.multiplier=1;g.contract.closed=false;g.contract.doubler=-1;
  g.phase='challenge';g.challengeQueue=[next(g.contract.buyer),(g.contract.buyer+3)%4];g.turn=g.challengeQueue.shift();
  if(g.contract.mode==='sun'&&!(g.score[team(g.turn)]<100&&g.score[team(g.contract.buyer)]>=100))beginPlay(g);
}
function beginPlay(g){
  const c=g.contract;g.hands[c.receiver].push(g.upcard);
  for(let k=1;k<=4;k++){const seat=(g.dealer+k)%4;g.hands[seat].push(...g.stock.splice(0,8-g.hands[seat].length));sort(g.hands[seat]);g.melds[seat]=findMelds(g.hands[seat],c.mode);if(c.suit&&['k','q'].every(r=>g.hands[seat].includes(c.suit+r)))g.balootSeat=seat;}
  g.buyerHadAce=g.hands[c.buyer].some(card=>rank(card)==='a');g.phase='playing';g.turn=next(g.dealer);say(g,c.buyer,c.mode==='sun'?(c.ashkal?'أشكل':'صن'):'حكم '+SUIT_NAMES[c.suit],'contract');
}
function winningMeldTeam(g){
  let best=null;for(let i=1;i<=4;i++){const s=(g.dealer+i)%4;if(!g.declared[s])continue;for(const m of g.melds[s])if(!best||m.priority>best.m.priority||m.priority===best.m.priority&&m.high>best.m.high)best={s,m};}return best?team(best.s):-1;
}
function balootValid(g){return g.balootAnnounced&&!(g.declared[g.balootSeat]&&team(g.balootSeat)===g.meldWinner&&g.melds[g.balootSeat].some(m=>m.raw>=100&&m.cards.includes(g.contract.suit+'k')&&m.cards.includes(g.contract.suit+'q')));}
function roundScore(g){
  const c=g.contract,b=team(c.buyer),d=1-b,sun=c.mode==='sun',total=sun?26:16,mult=c.multiplier,meld=[0,0],bel=[0,0];
  for(let s=0;s<4;s++)if(g.declared[s]&&team(s)===g.meldWinner)meld[team(s)]+=g.melds[s].reduce((n,m)=>n+m.raw,0);
  if(balootValid(g))bel[team(g.balootSeat)]=20;
  const success=g.raw[b]+meld[b]+bel[b]>=g.raw[d]+meld[d]+bel[d];let wins=success?b:d,points=[0,0],reason=success?'نجح الشراء':'خسارة المشتري';
  const sweep=g.trickCounts.indexOf(8),div=sun?5:10;
  if(sweep!==-1){wins=sweep;let value=sun?44:25;if(sun&&c.buyer===next(g.dealer)&&sweep!==b&&g.buyerHadAce)value=88;points[wins]=value+meld[wins]/div*Math.min(mult,4)+bel[wins]/10;reason=value===88?'كبوت مقلوب':'كبوت';}
  else if(mult>1){points[wins]=total*Math.min(mult,4)+(meld[0]+meld[1])/div*Math.min(mult,4)+(bel[0]+bel[1])/10;reason=mult===5?'قهوة':success?'نجح الشراء المدبّل':'خسارة الشراء المدبّل';}
  else if(!success)points[d]=total+(meld[0]+meld[1])/div+(bel[0]+bel[1])/10;
  else {const n=g.raw[d],rem=n%10,rounded=n-rem+(rem>5?10:rem===5&&sun?5:0);points[d]=rounded/div;points[b]=total-points[d];for(let t=0;t<2;t++)points[t]+=meld[t]/div+bel[t]/10;}
  return {points,raw:g.raw.slice(),meld,bel,reason,wins,success,contract:{...c},number:g.handNumber};
}
function finishRound(g){
  g.result=roundScore(g);g.score=g.score.map((x,i)=>x+g.result.points[i]);g.history.push({...g.result,score:g.score.slice()});
  if(g.contract.multiplier===5)g.winner=g.result.wins;
  else if(Math.max(...g.score)>=g.target&&g.score[0]!==g.score[1])g.winner=g.score[0]>g.score[1]?0:1;
  g.phase='roundEnd';g.turn=next(g.dealer);say(g,-1,g.result.reason,'score');
}
function eikaAllowed(g,c){return g.contract?.suit&&suit(c)!==g.contract.suit&&!g.trick.length&&NORMAL.slice(power(c)+1).every(r=>g.played.includes(suit(c)+r));}
function legalActions(g,seat){
  if(g.winner!==-1||seat!==g.turn)return [];
  const out=[],add=(kind,label,extra={})=>out.push({id:g.version+':'+kind+(extra.card?':'+extra.card:extra.suit?':'+extra.suit:''),kind,label,...extra});
  if(g.phase==='roundEnd'){add('next','التوزيعة التالية');return out;}
  if(g.phase==='bidding'){
    add('pass',g.bidRound===1?'بس':'ولا');add('sun','صن');
    if(seat===g.dealer||seat===(g.dealer+3)%4)add('ashkal','أشكل');
    if(!g.contract){for(const s of SUITS)if(g.bidRound===1?s===suit(g.upcard):s!==suit(g.upcard))add('hokm','حكم '+SUIT_NAMES[s],{suit:s});
      if(g.hands[seat].every(c=>['7','8','9'].includes(rank(c))))add('redeal','تكويش');}
    return out;
  }
  if(g.phase==='challenge'){
    add('accept','نلعب');const c=g.contract;
    if(c.multiplier===1){add('double','دبل مقفل');add('doubleOpen','دبل مفتوح');}
    else if(c.mode==='hokm'&&c.multiplier===2)add('triple','ثري');
    else if(c.multiplier===3){add('four','فور مقفل');add('fourOpen','فور مفتوح');}
    else if(c.multiplier===4)add('coffee','قهوة');
    return out;
  }
  if(g.phase==='playing'){
    if(g.tricksDone===0&&!g.declared[seat]&&g.melds[seat].length)add('declare',g.melds[seat].map(m=>m.name).join(' + '));
    for(const card of legalCards(g,seat)){add('card',card,{card});if(eikaAllowed(g,card))add('eika','إيكة',{card});}
  }
  return out;
}
function play(g,seat,actionId){
  const a=legalActions(g,seat).find(x=>x.id===actionId);if(!a)throw new Error('انتهى الدور أو أن الحركة غير مسموحة.');g.version++;
  if(a.kind==='next'){g.dealer=next(g.dealer);deal(g);return;}
  if(g.phase==='bidding'){
    g.bids.push({seat,text:a.label});say(g,seat,a.label,'bid');
    if(a.kind==='redeal'){deal(g);return;}
    if(['sun','ashkal'].includes(a.kind)){g.contract={mode:'sun',suit:'',buyer:seat,receiver:a.kind==='ashkal'?partner(seat):seat,ashkal:a.kind==='ashkal'};completePurchase(g);return;}
    if(a.kind==='hokm'){
      g.contract={mode:'hokm',suit:a.suit,buyer:seat,receiver:seat};
      const order=Array.from({length:4},(_,i)=>(g.dealer+1+i)%4),idx=order.indexOf(seat);
      g.overcall=order.slice(idx+1);if(rank(g.upcard)==='a'&&g.bidRound===1)g.overcall.push(...order.slice(0,idx));
    }
    if(g.contract){if(g.overcall.length)g.turn=g.overcall.shift();else completePurchase(g);return;}
    g.bidCount++;g.turn=next(seat);
    if(g.bidCount===4){g.bidRound=2;g.bidCount=0;}
    if(g.bidRound===2&&g.bidCount===0&&g.bids.length===8){g.dealer=next(g.dealer);deal(g);}
    return;
  }
  if(g.phase==='challenge'){
    const c=g.contract;say(g,seat,a.label,'challenge');
    if(a.kind==='accept'){if(c.multiplier===1&&g.challengeQueue.length)g.turn=g.challengeQueue.shift();else beginPlay(g);return;}
    if(a.kind.startsWith('double')){c.multiplier=2;c.closed=a.kind==='double'&&c.mode==='hokm';c.doubler=seat;g.turn=c.buyer;if(c.mode==='sun')beginPlay(g);}
    if(a.kind==='triple'){c.multiplier=3;c.closed=false;g.turn=c.doubler;}
    if(a.kind.startsWith('four')){c.multiplier=4;c.closed=a.kind==='four';g.turn=c.buyer;}
    if(a.kind==='coffee'){c.multiplier=5;c.closed=false;beginPlay(g);}return;
  }
  if(a.kind==='declare'){g.declared[seat]=true;say(g,seat,a.label,'meld');return;}
  const card=a.card;g.hands[seat].splice(g.hands[seat].indexOf(card),1);g.played.push(card);g.trick.push({seat,card,eika:a.kind==='eika'});say(g,seat,a.kind==='eika'?'إيكة':'',a.kind==='eika'?'eika':'card');
  if(seat===g.balootSeat&&['k','q'].every(r=>!g.hands[seat].includes(g.contract.suit+r))&&!g.balootAnnounced){g.balootAnnounced=true;say(g,seat,'بلوت','baloot');}
  if(g.trick.length===4){
    const winner=trickWinner(g.trick,g.contract.suit);g.tricksDone++;const points=g.trick.reduce((n,x)=>n+cardPoints(x.card,g.contract.suit),0)+(g.tricksDone===8?10:0);g.raw[team(winner)]+=points;g.trickCounts[team(winner)]++;
    g.lastTrick={cards:g.trick.slice(),winner,points,number:g.tricksDone};g.trick=[];g.turn=winner;if(g.tricksDone===1)g.meldWinner=winningMeldTeam(g);if(g.tricksDone===8)finishRound(g);
  }else g.turn=next(seat);
}
function publicGame(g,seat){
  const safeSeat=seat>=0&&seat<4?seat:-1;
  return {version:g.version,phase:g.phase,score:g.score,target:g.target,winner:g.winner,dealer:g.dealer,turn:g.turn,handNumber:g.handNumber,bidRound:g.bidRound,upcard:g.upcard,contract:g.contract,hand:safeSeat<0?[]:g.hands[safeSeat],counts:g.hands.map(h=>h.length),bids:g.bids,trick:g.trick,lastTrick:g.lastTrick,tricksDone:g.tricksDone,trickCounts:g.trickCounts,declared:g.declared,meldWinner:g.meldWinner,melds:g.melds.map((ms,i)=>i===seat||g.tricksDone>=1&&g.declared[i]&&team(i)===g.meldWinner?ms:[]),balootAnnounced:g.balootAnnounced,balootSeat:g.balootAnnounced?g.balootSeat:-1,result:g.result,history:g.history,event:g.event,log:g.log,actions:legalActions(g,safeSeat)};
}
function chooseBotAction(g,seat){
  const actions=legalActions(g,seat);if(!actions.length)return null;const get=k=>actions.find(a=>a.kind===k);
  if(g.phase==='roundEnd')return actions[0];
  if(g.phase==='bidding'){
    const hand=g.hands[seat],sun=hand.reduce((n,c)=>n+cardPoints(c),0);
    if(sun>=32)return get('sun');
    const bids=actions.filter(a=>a.kind==='hokm').map(a=>({a,value:hand.reduce((n,c)=>n+cardPoints(c,a.suit)+(suit(c)===a.suit?4:0),0)})).sort((a,b)=>b.value-a.value);
    if(bids[0]?.value>=(g.bidRound===2?26:32))return bids[0].a;
    return get('pass');
  }
  if(g.phase==='challenge')return get('accept');
  if(get('declare'))return get('declare');
  const cards=actions.filter(a=>a.kind==='card'),trump=g.contract.suit;
  if(!g.trick.length){const ace=cards.find(a=>rank(a.card)==='a'&&suit(a.card)!==trump);if(ace)return actions.find(a=>a.kind==='eika'&&a.card===ace.card)||ace;}
  const winning=trickWinner(g.trick,trump),winners=cards.filter(a=>trickWinner([...g.trick,{seat,card:a.card}],trump)===seat);
  const cost=a=>cardPoints(a.card,trump)*10+power(a.card,trump)+(suit(a.card)===trump?20:0);
  if(g.trick.length===3&&team(winning)===team(seat))return cards.sort((a,b)=>cost(b)-cost(a))[0];
  if(g.trick.length&&team(winning)!==team(seat)&&winners.length)return winners.sort((a,b)=>cost(a)-cost(b))[0];
  return cards.sort((a,b)=>cost(a)-cost(b))[0];
}

return {newGame,play,publicGame,chooseBotAction};})();
const jackaroo=(()=>{
// Existing server-side non-cryptographic shuffle source; no client-supplied seed.
function randomInt(max){return Math.floor(Math.random()*max);}


const TRACK = 76;
const HOME = 4;
const RULESET = 'Kammelna recovered card rules / reconstruction v1';
const clone = x => structuredClone(x);
const mod = (n, d) => ((n % d) + d) % d;
const partner = s => (s + 2) % 4;
const finished = (g, s) => g.pieces[s].every(p => p >= TRACK);
const control = (g, s) => finished(g, s) ? partner(s) : s;
const absolute = (seat, pos) => mod(seat * 19 + pos, TRACK);

function shuffledDeck(rng = randomInt) {
  const cards = Array.from({length:52}, (_, i) => ({id:i, rank:i % 13 + 1, suit:Math.floor(i / 13)}));
  for (let i=cards.length-1; i>0; i--) { const j=rng(i+1); [cards[i],cards[j]]=[cards[j],cards[i]]; }
  return cards;
}
function deal(g, rng) {
  if (g.deck.length === 0) { g.deck=shuffledDeck(rng); g.dealer=(g.dealer+1)%4; g.round++; }
  const count=g.deck.length === 52 ? 5 : 4;
  g.hands=Array.from({length:4},()=>g.deck.splice(0,count));
  g.turn=(g.dealer+1)%4; g.deal++; g.message=`Deal ${g.deal}: ${count} cards each`;
}
function newGame(rng = randomInt) {
  const g={pieces:Array.from({length:4},()=>[-1,-1,-1,-1]),hands:[[],[],[],[]],deck:[],turn:0,dealer:3,round:0,deal:0,version:0,winner:-1,lastCard:null,lastMove:[],message:''};
  deal(g,rng); return g;
}
function occupant(g, cell, exceptSeat=-1, exceptPiece=-1) {
  for(let s=0;s<4;s++) for(let p=0;p<4;p++) {
    const pos=g.pieces[s][p];
    if(s===exceptSeat&&p===exceptPiece) continue;
    if(pos>=0&&pos<TRACK&&absolute(s,pos)===cell) return {seat:s,piece:p,pos};
  }
  return null;
}
function move(g, seat, piece, steps, {spawn=false,sweep=false}={}) {
  const b=clone(g), from=b.pieces[seat][piece];
  if(spawn) {
    if(from!==-1) return null;
    const hit=occupant(b,absolute(seat,0));
    if(hit?.seat===seat || hit?.pos===0) return null;
    if(hit) b.pieces[hit.seat][hit.piece]=-1;
    b.pieces[seat][piece]=0;return b;
  }
  if(from<0 || (steps<0 && from>=TRACK)) return null;
  let pos=from;
  for(let n=0;n<Math.abs(steps);n++) {
    pos+=Math.sign(steps);
    if(pos<0) pos+=TRACK;
    if(pos>=TRACK+HOME) return null;
    if(pos>=TRACK) {
      if(b.pieces[seat].some((v,p)=>p!==piece&&v===pos)) return null;
    } else {
      const hit=occupant(b,absolute(seat,pos),seat,piece);
      if(hit) {
        if(hit.pos===0) return null;
        const lands=n===Math.abs(steps)-1;
        if(hit.seat===seat) return null;
        // A same-colour pair blocks its rear marble. The leading marble may
        // still be captured. Check in the direction of this move.
        const ahead=occupant(b,mod(absolute(seat,pos)+Math.sign(steps),TRACK),seat,piece);
        if(ahead?.seat===hit.seat) return null;
        if(sweep||lands) b.pieces[hit.seat][hit.piece]=-1;
      }
    }
  }
  b.pieces[seat][piece]=pos;return b;
}
function label(g, seat, piece, next) {
  const to=next.pieces[seat][piece];
  return `${['Red','Blue','Black','Green'][seat]} ${piece+1} → ${to===0?'start':to>=TRACK?'home '+(to-TRACK+1):'track '+(to+1)}`;
}
function legalForCard(g, seat, card) {
  if(g.winner!==-1 || g.turn!==seat) return [];
  const own=control(g,seat), actions=[], rank=card.rank;
  const add=(next,parts,desc)=>{if(next) actions.push({cardId:card.id,parts,label:desc,pieces:next.pieces});};
  if(rank===1||rank===13) for(let p=0;p<4;p++) {
    const b=move(g,own,p,0,{spawn:true}); if(b) add(b,[{seat:own,piece:p,steps:0,kind:'spawn'}],`Bring marble ${p+1} out`);
  }
  const red=card.suit===1||card.suit===3;
  if(rank===12&&red) {
    const target=(seat+1)%4;
    for(let index=0;index<g.hands[target].length;index++)
      actions.push({cardId:card.id,parts:[{kind:'burn-chosen',targetSeat:target,index}],label:`Burn next player's hidden card ${index+1}`,pieces:clone(g.pieces)});
    return actions;
  }
  if(rank===11&&!red) {
    for(let p=0;p<4;p++) if(g.pieces[own][p]>0&&g.pieces[own][p]<TRACK)
      for(let s=0;s<4;s++) if(s!==own) for(let q=0;q<4;q++) if(g.pieces[s][q]>0&&g.pieces[s][q]<TRACK) {
        const a=absolute(own,g.pieces[own][p]), z=absolute(s,g.pieces[s][q]);
        if(occupant(g,mod(a+1,TRACK))?.seat===own || occupant(g,mod(z+1,TRACK))?.seat===s) continue;
        const b=clone(g);
        b.pieces[own][p]=mod(z-own*19,TRACK);b.pieces[s][q]=mod(a-s*19,TRACK);
        add(b,[{seat:own,piece:p,kind:'swap',targetSeat:s,targetPiece:q}],`Swap ${p+1} with ${['Red','Blue','Black','Green'][s]} ${q+1}`);
      }
    return actions;
  }
  const steps=rank===1?[1,11]:rank===4?[-4]:[rank];
  const owners=rank===5?[0,1,2,3]:[own];
  for(const s of owners) for(let p=0;p<4;p++) for(const n of steps) {
    if(rank===5 && (g.pieces[s][p]<1||g.pieces[s][p]>=TRACK)) continue;
    const b=move(g,s,p,n,{sweep:rank===13});
    if(b) add(b,[{seat:s,piece:p,steps:n,kind:'move'}],label(g,s,p,b));
  }
  if(rank===7) {
    // This declared ruleset splits a seven across two marbles; the second can be
    // the partner's when the first move finishes all four of the player's marbles.
    const seen=new Set(actions.map(a=>JSON.stringify(a.pieces)));
    for(let first=1;first<7;first++) for(let p=0;p<4;p++) {
      const b=move(g,own,p,first);if(!b) continue;
      const secondOwner=control(b,seat);
      for(let q=0;q<4;q++) {
        if(secondOwner===own&&q===p) continue;
        const c=move(b,secondOwner,q,7-first);if(!c) continue;
        const key=JSON.stringify(c.pieces);if(seen.has(key)) continue;seen.add(key);
        add(c,[{seat:own,piece:p,steps:first,kind:'move'},{seat:secondOwner,piece:q,steps:7-first,kind:'move'}],`Split 7: ${p+1} +${first}, ${secondOwner===own?'':'partner '}${q+1} +${7-first}`);
      }
    }
  }
  if(rank===10) {
    let target=(seat+1)%4;
    if(g.hands[target].length) actions.push({cardId:card.id,parts:[{kind:'burn-next',targetSeat:target}],label:'Burn a random card from the next player',pieces:clone(g.pieces)});
  }
  return actions;
}
function legalActions(g, seat) {
  if(g.turn!==seat || g.winner!==-1) return [];
  const actions=g.hands[seat].flatMap(c=>legalForCard(g,seat,c));
  if(!actions.length) for(const c of g.hands[seat]) actions.push({cardId:c.id,parts:[{kind:'discard'}],label:'No legal move — discard',pieces:clone(g.pieces)});
  return actions.map((a,i)=>({...a,id:`${g.version}:${i}`}));
}
function play(g, seat, actionId, rng=randomInt) {
  if(g.turn!==seat) throw new Error('Wait for your turn');
  const a=legalActions(g,seat).find(x=>x.id===actionId);
  if(!a) throw new Error('That move expired or is not legal');
  const idx=g.hands[seat].findIndex(c=>c.id===a.cardId);
  g.lastCard=g.hands[seat].splice(idx,1)[0];g.pieces=a.pieces;g.lastMove=a.parts;
  for(const part of a.parts) if(part.kind==='burn-next'||part.kind==='burn-chosen') {
    const hand=g.hands[part.targetSeat]; if(hand.length) hand.splice(part.kind==='burn-next'?rng(hand.length):part.index,1);
  }
  g.message=a.label;g.version++;
  for(let s=0;s<2;s++) if(finished(g,s)&&finished(g,partner(s))) {g.winner=s;g.message=`${s===0?'Red & Black':'Blue & Green'} win!`;return;}
  if(g.hands.every(h=>h.length===0)) deal(g,rng);
  else {do{g.turn=(g.turn+1)%4;}while(!g.hands[g.turn].length);}
}
function chooseBotAction(g, seat) {
  const actions=legalActions(g,seat);
  const team=[seat,partner(seat)];
  const score=a=>a.pieces.reduce((total,ps,s)=>total+ps.reduce((sum,p)=>sum+(p<0?-30:p>=TRACK?100+p:p/3),0)*(team.includes(s)?1:-0.6),0);
  return actions.sort((a,b)=>score(b)-score(a))[0];
}
function publicGame(g, seat) {
  return {ruleset:RULESET,pieces:g.pieces.map((positions,seat)=>({seat,positions})),turn:g.turn,version:g.version,winner:g.winner,round:g.round,deal:g.deal,message:g.message,lastCard:g.lastCard,
    hand:seat>=0?g.hands[seat]:[],handCounts:g.hands.map(h=>h.length),
    actions:seat===g.turn?legalActions(g,seat).map(({pieces,...a})=>a):[]};
}

return {newGame,play,publicGame,chooseBotAction};})();
const tarneeb=(()=>{
// Existing server-side non-cryptographic shuffle source; no client-supplied seed.
function randomInt(max){return Math.floor(Math.random()*max);}

const suits=['c','d','h','s'],ranks=['2','3','4','5','6','7','8','9','10','j','q','k','a'];
const suitLabel={c:'♣ الشيريا',d:'♦ الديمن',h:'♥ الهاص',s:'♠ السبيت'};
function newGame(){const g={version:1,dealer:3,score:[0,0],target:31,winner:-1,history:[],handNumber:0,log:[]};deal(g);return g;}
function deal(g){const deck=suits.flatMap(s=>ranks.map(r=>s+r));for(let i=51;i>0;i--){const j=randomInt(i+1);[deck[i],deck[j]]=[deck[j],deck[i]];}Object.assign(g,{hands:[0,1,2,3].map(i=>deck.slice(i*13,i*13+13).sort((a,b)=>suits.indexOf(a[0])-suits.indexOf(b[0])||ranks.indexOf(a.slice(1))-ranks.indexOf(b.slice(1)))),phase:'bidding',turn:(g.dealer+1)%4,bid:6,bidder:-1,passed:[false,false,false,false],bids:[],contract:null,trick:[],lastTrick:null,tricksDone:0,trickCounts:[0,0],result:null});g.handNumber++;event(g,g.turn,'توزيعة جديدة','deal');}
function event(g,seat,text,type){g.event={seat,text,type,id:g.version};g.log.push(text);g.log=g.log.slice(-20);}
function legalCards(g,seat){if(g.phase!=='playing'||g.turn!==seat)return [];const h=g.hands[seat],lead=g.trick[0]?.card[0],follow=h.filter(c=>c[0]===lead);return follow.length?follow:h;}
function legalActions(g,seat){if(g.winner!==-1||g.turn!==seat)return [];let a=[];
 if(g.phase==='bidding'){a=[{kind:'pass',label:'بس'},...Array.from({length:13-g.bid},(_,i)=>({kind:'bid',value:g.bid+1+i,label:String(g.bid+1+i)}))];}
 if(g.phase==='trump')a=suits.map(suit=>({kind:'trump',suit,label:suitLabel[suit]}));
 if(g.phase==='playing')a=legalCards(g,seat).map(card=>({kind:'card',card,label:card}));
 if(g.phase==='roundEnd')a=[{kind:'next',label:'التوزيعة التالية'}];
 return a.map(a=>({...a,id:`${g.version}:${a.kind}:${a.card||a.suit||a.value||''}`}));
}
function scoreHand(bid,tricks,buyer){const points=[0,0],other=1-buyer;let reason;
 if(tricks>=bid){points[buyer]=tricks===13?(bid===13?26:16):tricks;reason=tricks===13?'كبوت!':'نجح الطلب';}
 else {points[buyer]=bid===13?-16:-bid;points[other]=(13-tricks)*(bid===13?2:1);reason='خسر صاحب الطلب';}
 return {points,reason};
}
function endHand(g){const team=g.bidder%2;g.result=scoreHand(g.bid,g.trickCounts[team],team);g.score=g.score.map((n,i)=>n+g.result.points[i]);g.history.push({number:g.handNumber,...g.result});if(g.score.some(n=>n>=g.target))g.winner=g.score[0]>=g.score[1]?0:1;g.phase='roundEnd';g.turn=g.bidder;event(g,g.turn,g.result.reason,'score');}
function play(g,seat,id){const a=legalActions(g,seat).find(a=>a.id===id);if(!a)throw Error('That move expired or is not legal');g.version++;
 if(a.kind==='next'){g.dealer=(g.dealer+1)%4;deal(g);return;}
 if(a.kind==='pass'||a.kind==='bid'){
  if(a.kind==='pass')g.passed[seat]=true;else {g.bid=a.value;g.bidder=seat;}
  g.bids.push({seat,text:a.kind==='pass'?'بس':String(a.value)});event(g,seat,a.kind==='pass'?'بس':String(a.value),'bid');
  if(g.passed.every(Boolean)){g.dealer=(g.dealer+1)%4;deal(g);return;}
  if(g.bidder!==-1&&(g.bid===13||g.passed.filter(Boolean).length===3)){g.phase='trump';g.turn=g.bidder;return;}
  do{g.turn=(g.turn+1)%4;}while(g.passed[g.turn]);return;
 }
 if(a.kind==='trump'){g.contract={mode:'tarneeb',suit:a.suit,buyer:g.bidder,bid:g.bid,multiplier:1};g.phase='playing';g.turn=g.bidder;event(g,seat,'طرنيب '+suitLabel[a.suit],'trump');return;}
 g.hands[seat].splice(g.hands[seat].indexOf(a.card),1);g.trick.push({seat,card:a.card});event(g,seat,a.card,'card');
 if(g.trick.length<4){g.turn=(g.turn+1)%4;return;}
 const lead=g.trick[0].card[0],trump=g.contract.suit;
 const power=c=>(c[0]===trump?200:c[0]===lead?100:0)+ranks.indexOf(c.slice(1));
 const winner=g.trick.reduce((a,b)=>power(a.card)>power(b.card)?a:b).seat;g.tricksDone++;g.trickCounts[winner%2]++;g.lastTrick={cards:g.trick,winner,number:g.tricksDone,points:1};g.trick=[];g.turn=winner;if(g.tricksDone===13)endHand(g);
}
function chooseBotAction(g,seat){const a=legalActions(g,seat);if(g.phase==='bidding'){const h=g.hands[seat],strength=suits.map(s=>h.filter(c=>c[0]===s).length+h.filter(c=>c[0]===s&&['a','k','q'].includes(c.slice(1))).length),want=Math.min(10,Math.max(7,Math.max(...strength)));return a.find(x=>x.kind==='bid'&&x.value===want)||a[0];}if(g.phase==='trump'){const h=g.hands[seat];return a.sort((a,b)=>h.filter(c=>c[0]===b.suit).length-h.filter(c=>c[0]===a.suit).length)[0];}return a[0];}
function publicGame(g,seat){return {version:g.version,phase:g.phase,score:g.score,target:g.target,winner:g.winner,dealer:g.dealer,turn:g.turn,handNumber:g.handNumber,bidRound:1,upcard:null,contract:g.contract,hand:seat>=0?g.hands[seat]:[],counts:g.hands.map(h=>h.length),bids:g.bids,trick:g.trick,lastTrick:g.lastTrick,tricksDone:g.tricksDone,trickCounts:g.trickCounts,melds:[[],[],[],[]],result:g.result,history:g.history,event:g.event,log:g.log,actions:legalActions(g,seat),bid:g.bid,bidder:g.bidder};}

return {newGame,play,publicGame,chooseBotAction};})();
const engines={baloot,jackaroo,tarneeb};
// New data namespace; the previously published KammelnaGame/world stays untouched.
const CUSTOM_ID = 'kammelna-web-v1';
const seed = () => ({schema:2,revision:0,users:{},requests:[],rooms:{},chat:[]});
const WALLPAPERS = ['classic','majlis','bait-shaar','garden','abha'];
// PBKDF2-HMAC-SHA256 without non-whitelisted Node imports. Known-vector tests
// compare this implementation with Node's crypto in the local test runner.
const PASSWORD_ITERATIONS=120000;
const SHA256_IV=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
const SHA256_K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
function sha256Block(state,bytes,offset=0){
  const w=new Int32Array(64),rotr=(x,n)=>(x>>>n)|(x<<(32-n));
  for(let i=0;i<16;i++){const j=offset+i*4;w[i]=(bytes[j]<<24)|(bytes[j+1]<<16)|(bytes[j+2]<<8)|bytes[j+3];}
  for(let i=16;i<64;i++){const a=w[i-15],b=w[i-2];w[i]=(w[i-16]+(rotr(a,7)^rotr(a,18)^(a>>>3))+w[i-7]+(rotr(b,17)^rotr(b,19)^(b>>>10)))|0;}
  let [a,b,c,d,e,f,g,h]=state;
  for(let i=0;i<64;i++){const t1=(h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+SHA256_K[i]+w[i])|0;const t2=((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))|0;h=g;g=f;f=e;e=(d+t1)|0;d=c;c=b;b=a;a=(t1+t2)|0;}
  [a,b,c,d,e,f,g,h].forEach((x,i)=>{state[i]=(state[i]+x)|0;});return state;
}
function sha256Tail(initial,bytes,prefixLength=0){
  const state=initial.slice(),padded=new Uint8Array(Math.ceil((bytes.length+9)/64)*64);
  padded.set(bytes);padded[bytes.length]=128;
  const bitLength=(prefixLength+bytes.length)*8;
  for(let i=0;i<8;i++)padded[padded.length-1-i]=Math.floor(bitLength/Math.pow(256,i))&255;
  for(let i=0;i<padded.length;i+=64)sha256Block(state,padded,i);
  const out=new Uint8Array(32);state.forEach((x,i)=>{out[i*4]=x>>>24;out[i*4+1]=x>>>16;out[i*4+2]=x>>>8;out[i*4+3]=x;});return out;
}
function utf8Bytes(text){
  const encoded=encodeURIComponent(text),out=[];
  for(let i=0;i<encoded.length;i++){if(encoded[i]==='%'){out.push(parseInt(encoded.slice(i+1,i+3),16));i+=2;}else out.push(encoded.charCodeAt(i));}
  return new Uint8Array(out);
}
function hmacSha256(key){
  if(key.length>64)key=sha256Tail(SHA256_IV,key);
  const innerPad=new Uint8Array(64),outerPad=new Uint8Array(64);
  for(let i=0;i<64;i++){innerPad[i]=(key[i]||0)^0x36;outerPad[i]=(key[i]||0)^0x5c;}
  const inner=sha256Block(SHA256_IV.slice(),innerPad),outer=sha256Block(SHA256_IV.slice(),outerPad);
  return bytes=>sha256Tail(outer,sha256Tail(inner,bytes,64),64);
}
function derivePassword(password,salt,iterations=PASSWORD_ITERATIONS){
  const hmac=hmacSha256(utf8Bytes(password)),s=utf8Bytes(salt),block=new Uint8Array(s.length+4);block.set(s);block[block.length-1]=1;
  let u=hmac(block),result=new Uint8Array(u);
  for(let i=1;i<iterations;i++){u=hmac(u);for(let j=0;j<32;j++)result[j]^=u[j];}
  return Array.from(result).map(x=>x.toString(16).padStart(2,'0')).join('');
}
function constantEqual(a,b){let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
const READ_ROUTES = ['/me','/rooms','/health','/leaderboard','/chat'];
const ROUTE_FIELDS = {
  '/session':['name'], '/me':[], '/rooms':[], '/health':[], '/leaderboard':[], '/chat':[],
  '/profile':['name','wallpaper'], '/friends/request':['handle'],
  '/friends/respond':['id','accept'], '/friends/remove':['id'],
  '/friends/block':['id'], '/friends/unblock':['id'],
  '/rooms/create':['name','gameType','visibility','password'], '/rooms/join':['code','password'],
  '/rooms/leave':[], '/rooms/settings':['visibility','password','locked'], '/rooms/invite':['id','code'],
  '/rooms/start':['bots'], '/rooms/play':['actionId','matchId'],
  '/rooms/chat':['text','code'], '/chat/send':['text']
};

function createCloudGame({store,engines:gameEngines=engines,now=Date.now,random=Math.random}) {
  const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const clone=x=>JSON.parse(JSON.stringify(x));
  const clean=(v,max=24)=>typeof v==='string'?v.trim().replace(/[\u0000-\u001f\u007f<>]/g,'').slice(0,max):'';
  const fail=(message,status=400,extra={})=>{throw Object.assign(new Error(message),{status,...extra});};
  const code=()=>Array.from({length:12},()=>Math.floor(random()*36).toString(36)).join('').toUpperCase();
  const blankStats=()=>({games:0,wins:0,losses:0});
  // Passwords must also stay out of idempotency receipts. Their request binding
  // uses a separately salted slow hash, never a cheap digest of the password.
  const fingerprint=(route,body,uid,id)=>JSON.stringify([route,Object.keys(body).sort().map(k=>[k,k==='password'?derivePassword(body[k],'request:'+uid+':'+id):body[k]])]);
  const receiptFor=(u,id)=>u&&u.receipts.find(r=>r.id===id);
  const blocked=(users,a,b)=>(users[a]?.blocked||[]).includes(b)||(users[b]?.blocked||[]).includes(a);
  function passwordRecord(value,time,cryptoCache){
    if(typeof value!=='string'||value.length<4||value.length>64||/[\u0000-\u001f\u007f]/.test(value))fail('Room password must have 4–64 characters');
    if(cryptoCache.created)return cryptoCache.created;
    // Salts need uniqueness, not secrecy. They stay in the private document.
    const salt=code()+code()+time.toString(36);
    try{return cryptoCache.created={algorithm:'pbkdf2-sha256',iterations:PASSWORD_ITERATIONS,salt,hash:derivePassword(value,salt)};}
    catch(e){fail('Invalid room password');}
  }

  // Persist rate counters in the same CAS transaction, including rejected actions.
  // Read polling is subject to UGS's service quota; it does not cause a write per poll.
  function reserveRate(db,uid,route,time) {
    const u=own(db.users,uid)?db.users[uid]:null;
    if(!u||READ_ROUTES.includes(route))return false;
    const rules=[['mutations',60000,90]];
    if(route==='/rooms/chat'||route==='/chat/send')rules.push(['chat',10000,5],['chatMinute',60000,30]);
    if(route.startsWith('/friends/')||route==='/rooms/invite')rules.push(['social',60000,12]);
    if(route==='/rooms/create')rules.push(['create',60000,4]);
    if(route==='/rooms/join')rules.push(['join',60000,12]);
    const next=clone(u.limits||{});
    for(const [key,period,max] of rules){
      const old=next[key];
      const item=!old||time-old.at>=period?{at:time,count:0}:old;
      if(item.count>=max)fail('Please wait before trying again',429,{retryAfterMs:Math.max(1,item.at+period-time)});
      item.count++;next[key]=item;
    }
    u.limits=next;return true;
  }

  function operate(db,uid,route,b,requestId,time,replayed=false,requestSignature='',cryptoCache={}) {
    let changed=false;
    const touch=()=>{changed=true;};
    const users=db.users,rooms=db.rooms;
    const engine=r=>gameEngines[r.gameType];
    const roomOf=id=>Object.values(rooms).find(r=>r.players.some(p=>!p.bot&&p.id===id));
    const pub=u=>({id:u.id,name:u.name,handle:u.handle,online:time-u.lastSeen<60000,wallpaper:u.wallpaper||'classic',stats:{...blankStats(),...u.stats}});
    const summary=r=>({code:r.code,name:r.name,gameType:r.gameType,locked:Boolean(r.password),hostName:r.players.find(p=>p.id===r.hostId)?.name||'',players:r.players.map(p=>({name:p.name,bot:p.bot})),humanCount:r.players.filter(p=>!p.bot).length,status:r.game?(r.game.winner===-1?'playing':'finished'):'waiting',canJoin:!r.game&&r.players.length<4});
    const directory=()=>Object.values(rooms).filter(r=>r.visibility==='public').sort((a,b)=>b.created-a.created).map(summary);
    const leaderboard=()=>Object.values(users).filter(u=>(u.stats?.games||0)>0).sort((a,b)=>(b.stats.wins-a.stats.wins)||(a.stats.losses-b.stats.losses)||a.id.localeCompare(b.id)).slice(0,50).map((u,i)=>({rank:i+1,id:u.id,name:u.name,handle:u.handle,...u.stats}));
    const visibleChat=(u,chat)=>chat.filter(m=>!blocked(users,u.id,m.id));
    const view=u=>{
      const r=roomOf(u.id),seat=r?r.players.findIndex(p=>p.id===u.id):-1;
      return {revision:db.revision,user:pub(u),publicRooms:directory(),leaderboard:leaderboard(),globalChat:visibleChat(u,db.chat),
        friends:u.friends.filter(id=>own(users,id)&&!blocked(users,u.id,id)).map(id=>pub(users[id])),
        requests:db.requests.filter(q=>q.to===u.id&&own(users,q.from)&&!blocked(users,u.id,q.from)).map(q=>({...q,user:pub(users[q.from])})),
        sentRequests:db.requests.filter(q=>q.from===u.id&&own(users,q.to)&&!blocked(users,u.id,q.to)).map(q=>({...q,user:pub(users[q.to])})),
        blocked:u.blocked.filter(id=>own(users,id)).map(id=>({id,name:users[id].name})),
        invitations:u.invitations.filter(i=>own(rooms,i.code)&&!rooms[i.code].game&&rooms[i.code].players.length<4&&!rooms[i.code].players.some(p=>p.id===u.id)&&!blocked(users,u.id,i.fromId)),
        room:r?{code:r.code,name:r.name,gameType:r.gameType,visibility:r.visibility,locked:Boolean(r.password),hostId:r.hostId,status:r.game?(r.game.winner===-1?'playing':'finished'):'waiting',seat,matchId:r.matchId||null,
          players:r.players.map((p,seat)=>({id:p.id,name:p.name,bot:p.bot,seat,online:p.bot||(own(users,p.id)&&time-users[p.id].lastSeen<60000)})),
          game:r.game?engine(r).publicGame(r.game,seat):null,chat:visibleChat(u,r.chat),turnDeadline:r.turnDeadline||0,
          rankingEligible:r.rankingEligible===true,unrankedReason:r.unrankedReason||null,autoMoves:r.autoMoves||[]}:null};
    };
    const deadlines=r=>{r.turnDeadline=time+60000;r.botAt=time+(r.game?.phase==='roundEnd'?7000:1200);};
    const unrank=(r,reason)=>{r.rankingEligible=false;if(!r.unrankedReason)r.unrankedReason=reason;};
    function settle(r){
      if(!r.game||r.game.winner===-1||r.settledMatchId===r.matchId)return;
      // All four original humans must finish without bot/timeout substitutions.
      if(r.rankingEligible&&r.players.length===4&&r.players.every((p,i)=>!p.bot&&p.id===r.matchPlayers[i]&&own(users,p.id))){
        r.players.forEach((p,seat)=>{const s=users[p.id].stats;s.games++;if(seat%2===r.game.winner)s.wins++;else s.losses++;});
      }
      r.settledMatchId=r.matchId;r.finishedAt=time;touch();
    }
    // A finished result is committed with its final legal move, before any cleanup.
    for(const [id,r] of Object.entries(rooms))if(!r.players.some(p=>!p.bot&&own(users,p.id)&&time-users[p.id].lastSeen<3600000)){delete rooms[id];touch();}
    let u=own(users,uid)?users[uid]:null;
    if(route==='/session'&&!u){
      const name=clean(b.name);if(name.length<2)fail('Choose a name with at least two characters');
      if(Object.keys(users).length>=1000)fail('Community capacity reached',503);
      let handle;do{handle='U'+code();}while(Object.values(users).some(x=>x.handle===handle));
      u=users[uid]={id:uid,name,handle,lastSeen:time,wallpaper:'classic',friends:[],blocked:[],invitations:[],receipts:[],limits:{},stats:blankStats()};
      reserveRate(db,uid,route,time);touch();
    }
    if(!u)fail('Please sign in again',401);
    if(time-u.lastSeen>=20000){u.lastSeen=time;touch();}
    const r=roomOf(uid);
    // Polling may wake at most one due server fallback move. Its provenance is public.
    // Do not advance on action submission: that action must validate against saved state.
    if(!replayed&&READ_ROUTES.includes(route)&&r?.game&&r.game.winner===-1){
      const g=r.game,p=r.players[g.turn];
      if(p&&((p.bot&&time>=r.botAt)||time>=r.turnDeadline)){
        const a=engine(r).chooseBotAction(g,g.turn);
        if(a){const seat=g.turn;engine(r).play(g,seat,a.id);unrank(r,p.bot?'bots':'timeout');r.autoMoves.push({seat,at:time,reason:p.bot?'bot':'timeout',actionId:a.id});r.autoMoves=r.autoMoves.slice(-8);deadlines(r);settle(r);touch();}
      }
    }
    if(!replayed)switch(route){
      case '/session':case '/me':case '/rooms':case '/health':case '/leaderboard':case '/chat':break;
      case '/profile':{
        if(b.name!==undefined){const name=clean(b.name);if(name.length<2)fail('Name is too short');u.name=name;if(r)r.players.find(p=>p.id===uid).name=name;}
        if(b.wallpaper!==undefined){if(!WALLPAPERS.includes(b.wallpaper))fail('Unknown wallpaper');u.wallpaper=b.wallpaper;}
        if(b.name===undefined&&b.wallpaper===undefined)fail('Provide a profile change');touch();break;
      }
      case '/friends/request':{
        const target=Object.values(users).find(x=>x.handle===clean(b.handle,50).toUpperCase());
        if(!target||blocked(users,uid,target.id))fail('No available player has that friend code',404);
        if(target.id===uid)fail('That is your own code');if(u.friends.includes(target.id))fail('You are already friends');
        if(u.friends.length>=100||target.friends.length>=100)fail('Friend list is full');
        if(db.requests.some(q=>(q.from===uid&&q.to===target.id)||(q.to===uid&&q.from===target.id)))fail('There is already a pending request');
        if(db.requests.filter(q=>q.from===uid||q.to===target.id).length>=100)fail('Too many pending requests');
        db.requests.push({from:uid,to:target.id,at:time});touch();break;
      }
      case '/friends/respond':{
        const q=db.requests.find(x=>x.from===b.id&&x.to===uid);
        if(!q||!own(users,b.id)||blocked(users,uid,b.id))fail('Request not found',404);
        if(typeof b.accept!=='boolean')fail('Specify whether to accept the request');
        if(b.accept){if(u.friends.length>=100||users[b.id].friends.length>=100)fail('Friend list is full');u.friends=[...new Set([...u.friends,b.id])];users[b.id].friends=[...new Set([...users[b.id].friends,uid])];}
        db.requests=db.requests.filter(x=>x!==q);touch();break;
      }
      case '/friends/remove':
        u.friends=u.friends.filter(id=>id!==b.id);if(own(users,b.id))users[b.id].friends=users[b.id].friends.filter(id=>id!==uid);touch();break;
      case '/friends/block':
        if(b.id===uid||!own(users,b.id))fail('Player not found',404);
        if(u.blocked.length>=100&&!u.blocked.includes(b.id))fail('Block list is full');
        u.blocked=[...new Set([...u.blocked,b.id])];u.friends=u.friends.filter(id=>id!==b.id);users[b.id].friends=users[b.id].friends.filter(id=>id!==uid);
        db.requests=db.requests.filter(q=>!((q.from===uid&&q.to===b.id)||(q.from===b.id&&q.to===uid)));touch();break;
      case '/friends/unblock':u.blocked=u.blocked.filter(id=>id!==b.id);touch();break;
      case '/rooms/create':{
        if(r)fail('Leave your current room first');if(Object.keys(rooms).length>=100)fail('All tables are occupied',503);
        const gameType=b.gameType||'baloot',visibility=b.visibility||'private';
        if(!own(gameEngines,gameType))fail('Unknown game');if(!['public','private'].includes(visibility))fail('Invalid room visibility');
        let id;do{id=code();}while(own(rooms,id));
        const password=b.password===undefined?null:passwordRecord(b.password,time,cryptoCache);
        rooms[id]={code:id,name:clean(b.name,40)||'جلسة '+u.name,gameType,visibility,password,hostId:uid,players:[{id:uid,name:u.name,bot:false}],chat:[],game:null,created:time,autoMoves:[]};touch();break;
      }
      case '/rooms/join':{
        const id=clean(b.code,50).toUpperCase(),target=own(rooms,id)?rooms[id]:null;
        if(!target)fail('Room not found',404);if(r?.code===id)break;if(r)fail('Leave your current room first');
        if(target.game)fail('Seats are locked after a match starts',409);
        if(target.players.length>=4)fail('This room is full');
        if(target.players.some(p=>blocked(users,uid,p.id)))fail('This room is unavailable',403);
        if(target.password){
          if(typeof b.password!=='string'||b.password.length<4||b.password.length>64)fail('Room password is required',403);
          let hash;try{if(cryptoCache.joinSalt!==target.password.salt){cryptoCache.joinSalt=target.password.salt;cryptoCache.joinHash=derivePassword(b.password,target.password.salt,target.password.iterations);}hash=cryptoCache.joinHash;}catch(e){fail('Incorrect room password',403);}
          if(!constantEqual(hash,target.password.hash))fail('Incorrect room password',403);
        }
        target.players.push({id:uid,name:u.name,bot:false});touch();break;
      }
      case '/rooms/leave':
        if(r){
          if(r.game&&r.game.winner===-1){const p=r.players.find(p=>p.id===uid);p.id='bot-'+code();p.name+=' (bot)';p.bot=true;unrank(r,'player-left');}
          else r.players=r.players.filter(p=>p.id!==uid);
          if(!r.players.some(p=>!p.bot))delete rooms[r.code];else if(r.hostId===uid)r.hostId=r.players.find(p=>!p.bot).id;touch();
        }break;
      case '/rooms/settings':
        if(!r)fail('Join a room first');if(r.hostId!==uid)fail('Only the host can edit',403);
        if(r.game)fail('Room settings are locked after a match starts',409);
        if(b.visibility!==undefined){if(!['private','public'].includes(b.visibility))fail('Invalid room visibility');r.visibility=b.visibility;}
        if(b.locked!==undefined&&typeof b.locked!=='boolean')fail('Invalid room lock setting');
        if(b.locked===false){if(b.password!==undefined)fail('Do not supply a password when unlocking');r.password=null;}
        else if(b.password!==undefined)r.password=passwordRecord(b.password,time,cryptoCache);
        else if(b.locked===true&&!r.password)fail('Choose a room password');
        if(!Object.keys(b).length)fail('Provide a room setting');touch();break;
      case '/rooms/invite':{
        if(!r)fail('Join a room first');if(!u.friends.includes(b.id)||!own(users,b.id)||blocked(users,uid,b.id))fail('Add this player as a friend first');
        if(b.code!==r.code)fail('The room changed. Open its chat or invitation again.',409);
        if(r.game||r.players.length>=4)fail('This room is not open');
        const f=users[b.id];f.invitations=f.invitations.filter(i=>i.code!==r.code&&own(rooms,i.code)).slice(-19);
        f.invitations.push({code:r.code,from:u.name,fromId:uid,roomName:r.name});touch();break;
      }
      case '/rooms/start':
        if(!r)fail('Join a room first');if(r.hostId!==uid)fail('Only the host can start',403);
        if(r.game&&r.game.winner===-1)fail('Match is already in progress');
        if(b.bots!==undefined&&typeof b.bots!=='boolean')fail('Bots must be explicitly enabled');
        // Remove previous fallback bots when preparing a new four-human match.
        r.players=r.players.filter(p=>!p.bot);
        if(r.players.length<4&&b.bots!==true)fail('Wait for four players or choose Fill with bots');
        while(r.players.length<4)r.players.push({id:'bot-'+code(),name:['سالم','نواف','فهد','سعد'][r.players.length],bot:true});
        r.matchId=code();r.matchPlayers=r.players.map(p=>p.id);r.rankingEligible=r.players.every(p=>!p.bot);
        r.unrankedReason=r.rankingEligible?null:'bots';r.autoMoves=[];r.game=engine(r).newGame();deadlines(r);touch();break;
      case '/rooms/play':{
        if(!r?.game)fail('The match has not started');if(b.matchId!==r.matchId)fail('This action belongs to a different match',409);
        const seat=r.players.findIndex(p=>p.id===uid);
        if(r.game.turn!==seat)fail('Wait for your turn',409);
        // A late human action cannot earn ranked results after its deadline.
        if(time>=r.turnDeadline)unrank(r,'timeout');
        engine(r).play(r.game,seat,b.actionId);deadlines(r);settle(r);touch();break;
      }
      case '/rooms/chat':case '/chat/send':{
        if(route==='/rooms/chat'&&!r)fail('Join a room first');const text=clean(b.text,200);if(!text)fail('Message is empty');
        if(route==='/rooms/chat'&&b.code!==r.code)fail('The room changed. Open its chat or invitation again.',409);
        const chat=route==='/rooms/chat'?r.chat:db.chat;
        chat.push({messageId:requestId,id:uid,name:u.name,text,at:time});while(chat.length>40)chat.shift();touch();break;
      }
      default:fail('Unknown endpoint',404);
    }
    if(!READ_ROUTES.includes(route)&&!replayed){
      u.receipts.push({id:requestId,signature:requestSignature,at:time});u.receipts=u.receipts.filter(x=>time-x.at<3600000).slice(-24);touch();
    }
    if(changed)db.revision++;
    if(route==='/rooms')return {changed,data:{rooms:directory(),revision:db.revision}};
    if(route==='/leaderboard')return {changed,data:{leaderboard:leaderboard(),revision:db.revision}};
    if(route==='/chat')return {changed,data:{globalChat:visibleChat(u,db.chat),revision:db.revision}};
    if(route==='/health')return {changed,data:{revision:db.revision,storage:'unity-cloud-save-private',protocolVersion:1}};
    return {changed,data:view(u)};
  }

  return async function execute({playerId,route,body={},requestId}){
    if(!/^[a-zA-Z0-9_-]{1,64}$/.test(playerId||''))return {ok:false,status:401,error:'Unity sign-in required'};
    if(typeof route!=='string'||!own(ROUTE_FIELDS,route)||!body||typeof body!=='object'||Array.isArray(body))return {ok:false,status:400,error:'Invalid request'};
    if(JSON.stringify(body).length>4096||Object.keys(body).some(k=>!ROUTE_FIELDS[route].includes(k)||!['string','boolean'].includes(typeof body[k])))return {ok:false,status:400,error:'Invalid request fields'};
    if(body.password!==undefined&&(typeof body.password!=='string'||body.password.length<4||body.password.length>64))return {ok:false,status:400,error:'Room password must have 4–64 characters'};
    if(!READ_ROUTES.includes(route)&&!/^[a-zA-Z0-9_-]{16,80}$/.test(requestId||''))return {ok:false,status:400,error:'Request ID required'};
    const time=now(),cryptoCache={};let requestSignature;
    const signature=()=>{if(requestSignature===undefined)requestSignature=fingerprint(route,body,playerId,requestId);return requestSignature;};
    for(let attempt=0;attempt<5;attempt++){
      const saved=await store.read();
      if(!saved?.value||!saved.lock)return {ok:false,status:503,error:'Unity Cloud Save setup is incomplete'};
      if(saved.value.schema!==2)return {ok:false,status:503,error:'Unsupported cloud data version'};
      let db=clone(saved.value),result,rateChanged=false;
      const u=own(db.users,playerId)?db.users[playerId]:null;
      const receipt=receiptFor(u,requestId);
      if(receipt&&receipt.signature!==signature())return {ok:false,status:409,error:'Request ID was already used for another operation'};
      try{if(!receipt)rateChanged=reserveRate(db,playerId,route,time);}
      catch(e){return {ok:false,status:e.status||400,error:e.message,retryAfterMs:e.retryAfterMs};}
      const rateOnly=rateChanged?clone(db):null;
      try{result=operate(db,playerId,route,body,requestId,time,Boolean(receipt),signature(),cryptoCache);result.data={ok:true,protocolVersion:1,serverTime:time,pollAfterMs:2000,replayed:Boolean(receipt),...result.data};}
      catch(e){
        // No partial room/friend/score changes survive a failed operation.
        if(!rateChanged)return {ok:false,status:e.status||400,error:e.message};
        db=rateOnly;result={changed:false,data:{ok:false,status:e.status||400,error:e.message}};
      }
      if(!result.changed&&!rateChanged)return result.data;
      // Conservative UTF-8 bound below the 5 MiB per-custom-ID limit.
      if(JSON.stringify(db).length*3>4400000)return {ok:false,status:503,error:'Community storage capacity reached'};
      try{await store.write(db,saved.lock);return result.data;}
      catch(e){if(e.status!==409)throw e;}
    }
    return {ok:false,status:409,error:'The table is busy. Please try again.',retryAfterMs:300};
  };
}

// The SDK is required only by the deployed adapter, allowing local CAS tests.
module.exports=async ({params={},context,logger})=>{
  const {DataApi}=require('@unity-services/cloud-save-1.4');
  const api=new DataApi(context),project=context.projectId;
  const options={headers:{Authorization:'Bearer '+context.serviceToken}};
  const store={
    async read(){
      const response=await api.getPrivateCustomItems(project,CUSTOM_ID,['world'],undefined,options);
      const item=response.data.results?.find(i=>i.key==='world');
      return item?{value:item.value,lock:item.writeLock}:null;
    },
    async write(value,lock){
      try{await api.setPrivateCustomItem(project,CUSTOM_ID,{key:'world',value,writeLock:lock},options);}
      catch(e){throw Object.assign(new Error('Cloud Save write failed'),{status:e.response?.status});}
    }
  };
  try{return await createCloudGame({store})({playerId:context.playerId,route:params.route,body:params.body||{},requestId:params.requestId});}
  catch(e){logger.error('KammelnaWeb Cloud Save request failed',{status:e.status||e.response?.status||0});return {ok:false,status:503,error:'Unity cloud service is temporarily unavailable'};}
};
module.exports.params={route:{type:'String',required:true},body:{type:'JSON',required:false},requestId:{type:'String',required:false}};
module.exports.testing={createCloudGame,engines,seed,CUSTOM_ID,derivePassword,sha256Tail,SHA256_IV,PASSWORD_ITERATIONS};
