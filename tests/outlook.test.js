'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Engine=require('../engine/engine'),Cards=require('../cards'),Rules=require('../rules'),Outlook=require('../outlook');
function fresh(seed=1){
 const g=Engine.createGame({rules:Rules.buildRules(Cards.buildDeckIds(),Cards.buildEventIds()),cardDefs:Cards.buildCards(),players:['A','B','C'].map(id=>({id})),seed});
 g.start();return g;
}
test('refiling trades exactly one owned card for one blind draw and one energy, once even with five left',()=>{
 const g=fresh(),p=g.currentPlayer(),h=p.zones.hand,uid=h[0].uid,drawn=p.zones.deck.at(-1),before=p.resources.energy;
 assert.equal(Rules.refile(g,'B',g.playerById('B').zones.hand[0].uid),false);
 assert.equal(Rules.refile(g,'A','missing'),false);assert.equal(p.resources.energy,before);
 assert.equal(Rules.refile(g,'A',uid),true);
 assert.equal(h.length,5);assert.equal(h.at(-1),drawn);assert.equal(p.resources.energy,before-1);
 assert.equal(p.zones.discard.at(-1).uid,uid);assert.equal(Rules.refile(g,'A',h[0].uid),false);
 while(g.currentPlayer().id==='A')g.advancePhase();
 while(g.currentPlayer().id!=='A')g.advancePhase();
 assert.equal(Rules.canRefile(g,p),true);
});
test('played, no energy, nonfull, empty deck or finished game cannot exchange',()=>{
 for(const condition of ['energy','size','deck','played','over']){
  const g=fresh(),p=g.currentPlayer(),uid=p.zones.hand[0].uid;
  if(condition==='energy')g.setResource(p,'energy',0);
  if(condition==='size')p.zones.hand.pop();if(condition==='deck')p.zones.deck=[];
  if(condition==='played')g.state.activity[p.id].played=1;if(condition==='over')g.state.over=true;
  const before=JSON.stringify(g.state);assert.equal(Rules.refile(g,p.id,uid),false);assert.equal(JSON.stringify(g.state),before);
 }
});
test('stuck CPU never inspects outcome before choosing and pays same cost',()=>{
 const g=fresh(),p=g.currentPlayer();p.zones.hand=[];
 ['B3','B3','B10','B5','B6'].forEach(d=>g.giveCard(p.id,d,'hand'));
 const e=p.resources.energy;
 assert.equal(Rules.cpuRefile(g,p),true);assert.equal(p.resources.energy,e-1);
 assert.equal(p.zones.discard.at(-1).defId,'B3');assert.equal(Rules.cpuRefile(g,p),false);
});
test('previews match real resolution for every player card and both targets on public boards; no live state or RNG mutation',()=>{
 const all=Object.values(Cards.buildCards()).filter(x=>x.type!=='D');
 for(const def of all) for(const target of Rules.needsTarget(def)?['B','C']:[null])for(const seed of [42,99]){
  const g=fresh(seed),p=g.currentPlayer();
  g.setResource(p,'energy',10);g.setResource(p,'reduced',2);g.setResource(p,'banA4',0);
  g.setResource(p,'recPenalty',1);g.setResource(p,'severity',seed===42?4:20);g.setResource(p,'credit',seed===42?2:9);
  p.states.push({id:'halveRecovery'});g.setResource(g.playerById('C'),'inf',9);
  g.setResource(g.playerById('B'),'resp',3);
  const c=g.giveCard(p.id,def.id,'hand'); const prev=JSON.stringify(g.state);
  const pred=Outlook.preview(Engine,Rules,g,p,c,target);
  assert.equal(JSON.stringify(g.state),prev);
  const vals=()=>Object.fromEntries([['障害度',g.state.shared.resources.severity],['信用',g.state.shared.resources.credit],
    ...g.state.players.flatMap(x=>[[x.id+'派責任',x.resources.resp],[x.id+'派得点',Rules.scoreOf(x)]])]);
  const before=vals();assert.equal(g.playCard(p.id,c.uid,{targetPlayerId:target}).ok,true);const after=vals();
  assert.equal(pred.energyAfter,p.resources.energy,def.name);
  const want=Object.keys(before).filter(k=>before[k]!==after[k]).map(k=>({label:k,before:before[k],after:after[k]}));
  assert.deepEqual(pred.changes,want,def.name);
 }
});
test('preview reads neither hidden hands nor decks',()=>{
 const g=fresh(),p=g.currentPlayer(),c=g.giveCard('A','A6','hand');g.setResource(p,'energy',6);
 for(const x of g.state.players) for(const zone of (x===p?['deck']:['deck','hand']))Object.defineProperty(x.zones,zone,{get(){throw Error('hidden zone');}});
 assert.ok(Outlook.preview(Engine,Rules,g,p,c,'B').changes.length);
});
test('a CPU faction does not finish the incident for a rival while credit and rounds allow',()=>{
 const setup=(credit,contrib)=>{const g=fresh(),p=g.currentPlayer();p.zones.hand=[];g.giveCard(p.id,'A2','hand');
  g.setResource(p,'energy',10);g.setResource(p,'severity',1);g.setResource(p,'credit',credit);g.setResource(p,'contrib',contrib);
  g.setResource(g.playerById('B'),'contrib',20);return [g,p,p.zones.hand[0]];};
 let [g,p,c]=setup(10,0);
 assert.equal(g.canPlay(p,c).ok,true,'the rule itself still allows it');
 assert.equal(Rules.cpuView(g).canPlay(p,c).ok,false,'B would win, so hold');
 [g,p,c]=setup(3,0);assert.equal(Rules.cpuView(g).canPlay(p,c).ok,true,'credit is low: end it anyway');
 [g,p,c]=setup(10,40);assert.equal(Rules.cpuView(g).canPlay(p,c).ok,true,'finishing its own win');
 [g,p,c]=setup(10,0);g.state.turn=11;assert.equal(Rules.cpuView(g).canPlay(p,c).ok,true,'deadline is close');
});
