'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../engine/engine'),C=require('../cards'),R=require('../rules'),O=require('../outlook'),fs=require('node:fs'),path=require('node:path');
function fresh(){
 const g=E.createGame({rules:R.buildRules([],[]),cardDefs:C.buildCards(),players:['A','B','C'].map(id=>({id})),seed:11});g.start();
 const p=g.currentPlayer();
 function play(id){g.setResource(p,'energy',10);let c=g.giveCard('A',id,'hand');assert.ok(g.playCard('A',c.uid).ok);}
 const marks=()=>g.state.log.filter(e=>e.type==='continuity').map(e=>e.card);return {g,p,play,marks};
}
test('31 different player cards, each once; no surviving original type removed',()=>{
 let deck=C.buildDeckIds(),defs=C.buildCards();assert.equal(deck.length,31);assert.equal(new Set(deck).size,31);
 assert.deepEqual(deck.slice().sort(),Object.values(defs).filter(d=>d.type!=='D').map(d=>d.id).sort());
 for(const id of ['A9','A10','B12','B13','C7','C8'])assert.ok(fs.statSync(path.join(__dirname,'../assets/cards/'+id+'.svg')).size>0);
});
test('A9 spends the shared fallback even when the recovery becomes zero; no fake cue',()=>{
 for (const [initial,penalty,halved,want] of [[0,0,false,1],[1,0,false,3],[1,1,true,1],[1,1,false,2],[0,1,true,0]]){
  const {g,p,play,marks}=fresh(); g.setResource(p,'provisional',initial);g.setResource(p,'recPenalty',penalty);
  if(halved)p.states.push({id:'halveRecovery'});
  const s=g.state.shared.resources,sev=s.severity;play('A9');assert.equal(sev-s.severity,want);assert.equal(s.provisional,0);
  assert.equal(marks().includes('A9'),!!(initial&&want));
 }
 const {g,p,play,marks}=fresh();g.setResource(p,'provisional',1);g.setResource(p,'recPenalty',1);p.states.push({id:'halveRecovery'},{id:'recoveryMinus'});play('A9');assert.deepEqual(marks(),[]);assert.equal(g.state.shared.resources.provisional,0);
});
test('spending the fallback on final severity 1 is no combo if base recovery alone would suffice',()=>{
 const {g,p,play,marks}=fresh();g.setResource(p,'provisional',1);g.setResource(p,'severity',1);play('A9');
 assert.equal(g.state.shared.resources.provisional,0);assert.equal(g.state.shared.resources.severity,0);assert.deepEqual(marks(),[]);
});
test('A10 emergency window is conditional on credit, actual recovery and not already insured',()=>{
 for(const [cr,pen,floor,existing,expected] of [[4,0,false,0,1],[5,0,false,0,0],[2,1,true,0,0],[4,0,false,1,1]]){
  const {g,p,play,marks}=fresh();g.setResource(p,'credit',cr);g.setResource(p,'provisional',existing);g.setResource(p,'recPenalty',pen);
  if(floor)p.states.push({id:'halveRecovery'});play('A10');assert.equal(g.state.shared.resources.provisional,expected);
  assert.equal(marks().includes('A10'),!!(expected&&!existing));
 }
});
test('a signed handover survives a blank repair; consumes one copy only, before terminal adjudication',()=>{
 const {g,p,play,marks}=fresh();g.setResource(p,'resp',2);g.setResource(p,'recPenalty',1);play('B12');play('A5');assert.equal(p.zones.field.length,1);
 g.setResource(p,'severity',1);g.setResource(p,'recPenalty',0);for(const q of g.opponentsOf(p))g.setResource(q,'inf',4);play('A5');
 assert.equal(p.zones.field.length,0);assert.equal(p.resources.inf,6);assert.equal(p.resources.resp,1);assert.equal(g.state.winner,'A');assert.deepEqual(marks(),['B12']);
});
test('B13 looks at one rival’s real repairs, not sum or own work',()=>{
 for(const [a,b,c,got] of [[5,0,0,1],[0,1,1,1],[0,2,0,2]]){
 const {g,p,play,marks}=fresh();for(const [q,n] of [[p,a],[g.playerById('B'),b],[g.playerById('C'),c]])g.setResource(q,'reduced',n);
 play('B13');assert.equal(p.resources.inf,5+got);assert.equal(marks().includes('B13'),got===2);
 }
});
test('C7 depends on own evidence and C8 pays responsibility, both count as outward; no cap-only celebration',()=>{
 for(const n of [0,1,2,4]){
 const {g,p,play,marks}=fresh();g.setResource(p,'reduced',n);g.setResource(p,'credit',3);play('C7');
 assert.equal(g.state.shared.resources.credit,n>=2?5:4);assert.equal(p.resources.inf,n>=2?6:5);
 assert.equal(marks().includes('C7'),n>=2);assert.ok(p.states.some(s=>s.id==='outward'));
 play('C8');assert.equal(g.state.shared.resources.credit,n>=2?8:7);assert.equal(p.resources.resp,1);
 }
 const {g,p,play,marks}=fresh();g.setResource(p,'reduced',2);g.setResource(p,'credit',99);g.setResource(p,'inf',99);play('C7');assert.deepEqual(marks(),[]);
});
test('outlook predicts both chained bonus and shared fallback consumption, without mutating the board',()=>{
 const {g,p,play}=fresh();play('A3');play('B12');g.setResource(p,'resp',1);let c=g.giveCard('A','A9','hand'),before=JSON.stringify(g.state);
 const a=O.preview(E,R,g,p,c,null);assert.equal(JSON.stringify(g.state),before);
 assert.ok(a.notes.some(x=>x.includes('暫定稼働を解除')));assert.ok(a.notes.some(x=>x.includes('引継ぎ完了')));
 const goals=Object.fromEntries(a.changes.map(x=>[x.label,x.after]));g.playCard('A',c.uid);
 assert.equal(goals['A派得点'],R.scoreOf(p));assert.equal(goals['障害度'],g.state.shared.resources.severity);
});
