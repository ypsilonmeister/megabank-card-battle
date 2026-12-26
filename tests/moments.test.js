'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test');
const {describe}=require('../moments');
const s={'shared:severity':6,'shared:credit':5, 'A:score':3,'B:score':5,'C:score':0,'A:resp':0,'B:resp':0,'C:resp':0,'A:contrib':3,'B:contrib':5,'C:contrib':0};
const card={actor:'A',card:'旧行システムの迂回'};
const beat=(changes,cause=card)=>describe(s,{...s,...changes},cause);
test('dual-purpose recovery shows only settled, visible contribution and liability',()=>{
 const m=beat({'shared:severity':3,'A:contrib':5,'A:score':5,'C:resp':1,'C:score':-2});
 assert.equal(m.title,'復旧はA派、責任はC派');assert.deepEqual(m.changes.map(x=>[x.label,x.before,x.after]),[['障害度',6,3],['A派貢献',3,5],['C派責任',0,1]]);
 assert.equal(beat({'shared:severity':3,'A:contrib':5,'A:score':5}),null); // B8 blocked the liability
});
test('a score tie is not a change of sole leader',()=>{
 assert.equal(beat({'A:score':5}),null);
 assert.match(beat({'A:score':6}).detail,/1点リード/);
 assert.match(beat({'A:score':6}).title,/B派からA派へ/);
 assert.match(beat({'B:score':2},{reason:'B派への主担当責任+1'}).detail,/B派への主担当責任\+1/);
});
test('entering danger is a crossing, not a cue on every step in the zone',()=>{
 assert.match(beat({'shared:credit':2}).title,/信用残り2/);
 const low={...s,'shared:credit':2};assert.equal(describe(low,{...low,'shared:credit':1},card),null);
 assert.equal(beat({}),null);
});
test('terminal settlement overrides both scores and danger; distingush operator and winner',()=>{
 const different=beat({'shared:severity':0},{actor:'A',card:'切り戻し',winner:'B'});
 assert.equal(different.title,'復旧はA派、勝利はB派');assert.match(different.detail,/切り戻し/);
 assert.equal(beat({'shared:severity':0,'shared:credit':0},{...card,winner:'all-lose'}).title,'復旧したのに、信用はゼロ');
 assert.match(beat({'shared:severity':10},{actor:null,card:null,winner:'all-lose'}).title,/期限/);
 assert.match(beat({'shared:credit':0},{actor:null,card:null,winner:'all-lose'}).detail,/手番の更新/);
});
