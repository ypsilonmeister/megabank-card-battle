'use strict';
/*
 * Megabank card pack — data only (spec-v0.2 / cards-v0.2 of the
 * megabank card battle, converted 2026-12-24).
 *
 * Effects that the engine vocabulary cannot express directly
 * (contribution tied to the *actual* severity reduction, field
 * destruction, the chairman change) go through named handlers in
 * rules.js; the cards only reference the handler names.
 */
(function (global) {

function cost(n) { return { resource: 'energy', amount: n }; }

function buildCards() {
  const defs = {
    // --- A: recovery ---
    A1: { id: 'A1', name: '原因究明', type: 'A', cost: cost(2),
      effects: [{ op: 'resource.set', resource: 'negateEvent', amount: 1, target: 'self' }] },
    A2: { id: 'A2', name: '切り戻し', type: 'A', cost: cost(3),
      effects: [
        { op: 'custom', handler: 'recover', amount: 3, scoreHint: 9 },
        // the relapse fires at the start of this player's next turn (rules.js);
        // turn counts cannot express that while the seat order rotates
        { op: 'state.add', state: 'relapse', amount: 1, target: 'self', scoreHint: -1 },
      ] },
    A3: { id: 'A3', name: '暫定対応', type: 'A', cost: cost(2),
      effects: [
        { op: 'resource.set', resource: 'provisional', amount: 1, target: 'self' },
        { op: 'resource.add', resource: 'contrib', amount: 1, target: 'self' },
      ] },
    A4: { id: 'A4', name: 'ベンダーエスカレーション', type: 'A', cost: cost(4),
      playCondition: { resource: 'banA4', op: '==', value: 0, target: 'self' },
      effects: [
        { op: 'custom', handler: 'recover', amount: 4, scoreHint: 12 },
        { op: 'resource.add', resource: 'resp', amount: 1, target: 'self' },
      ] },
    A5: { id: 'A5', name: '手作業で回す', type: 'A', cost: cost(2),
      effects: [
        { op: 'custom', handler: 'recover', amount: 1, scoreHint: 3 },
        { op: 'resource.add', resource: 'energyAdj', amount: -1, target: 'self' },
      ] },
    A6: { id: 'A6', name: '旧行システムの迂回', type: 'A', cost: cost(3),
      effects: [
        { op: 'custom', handler: 'recover', amount: 3, contrib: 2, scoreHint: 8 },
        { op: 'resource.add', resource: 'resp', amount: 1, target: 'opponent' },
      ] },
    A7: { id: 'A7', name: '全面再起動', type: 'A', cost: cost(5),
      effects: [
        { op: 'custom', handler: 'recover', amount: 5, scoreHint: 15 },
        { op: 'resource.add', resource: 'credit', amount: -2, target: 'self' },
        { op: 'resource.add', resource: 'resp', amount: 2, target: 'self' }, // credit link, baked into the card (spec v0.2 §2)
      ] },
    A8: { id: 'A8', name: '恒久対応', type: 'A', cost: cost(4), afterPlay: 'field',
      effects: [{ op: 'custom', handler: 'recover', amount: 2, contrib: 3, scoreHint: 9 }] },

    // --- B: faction ---
    B1: { id: 'B1', name: '旧行の面子', type: 'B', cost: cost(2), afterPlay: 'field', effects: [], scoreHint: 5 },
    B2: { id: 'B2', name: '本部への根回し', type: 'B', cost: cost(1),
      effects: [{ op: 'resource.add', resource: 'energy', amount: 2, target: 'self' }] },
    B3: { id: 'B3', name: '責任の所在', type: 'B', cost: cost(3),
      playCondition: { resource: 'reduced', op: '>=', value: 1, target: 'self' },
      effects: [{ op: 'resource.add', resource: 'resp', amount: 2, target: 'opponent' }] },
    B4: { id: 'B4', name: '当部門の所管外', type: 'B', cost: cost(2),
      effects: [
        // net resp -2 in ONE op: splitting -3 and the +1 credit link into separate
        // clamped adds breaks at low resp (resp 1 -> -3 clamps to 0, then +1 = 1).
        { op: 'resource.add', resource: 'resp', amount: -2, target: 'self' },
        { op: 'resource.add', resource: 'credit', amount: -1, target: 'self' },
      ] },
    B5: { id: 'B5', name: '決裁待ち', type: 'B', cost: cost(2),
      effects: [{ op: 'state.add', state: 'halveRecovery', amount: 1, target: 'opponent', scoreHint: 3 }] },
    B6: { id: 'B6', name: '旧行間の公平性', type: 'B', cost: cost(2),
      effects: [{ op: 'custom', handler: 'destroyFieldEach', scoreHint: 4 }] },
    B7: { id: 'B7', name: '経営層への忖度', type: 'B', cost: cost(1),
      effects: [
        { op: 'resource.add', resource: 'credit', amount: 1, target: 'self' },
        { op: 'state.add', state: 'recoveryMinus', amount: 1, target: 'self' },
      ] },
    B8: { id: 'B8', name: '議事録の修正', type: 'B', cost: cost(1), afterPlay: 'field', scoreHint: 5,
      effects: [{ op: 'custom', handler: 'raiseShield' }] },
    B9: { id: 'B9', name: '全行最適', type: 'B', cost: cost(4),
      effects: [
        { op: 'custom', handler: 'destroyLeaderFactionFields' },
        { op: 'resource.add', resource: 'inf', amount: -2, target: 'leader' },
      ] },
    B10: { id: 'B10', name: '頭取交代', type: 'B', cost: cost(6),
      effects: [{ op: 'custom', handler: 'chairmanChange', scoreHint: 8 }] },
    B11: { id: 'B11', name: '根回し名簿', type: 'B', cost: cost(2), afterPlay: 'field', effects: [], scoreHint: 4 },

    // --- C: external ---
    C1: { id: 'C1', name: '記者会見', type: 'C', cost: cost(3),
      effects: [
        { op: 'resource.add', resource: 'credit', amount: 2, target: 'self' },
        { op: 'resource.add', resource: 'energyAdj', amount: -2, target: 'self' },
        { op: 'state.add', state: 'outward', amount: 1, target: 'self' },
      ] },
    C2: { id: 'C2', name: '金融庁報告', type: 'C', cost: cost(2),
      effects: [
        { op: 'resource.add', resource: 'credit', amount: 1, target: 'self' },
        { op: 'resource.add', resource: 'resp', amount: 1, target: 'self' },
        { op: 'state.add', state: 'outward', amount: 1, target: 'self' },
      ] },
    C3: { id: 'C3', name: '顧客向け告知', type: 'C', cost: cost(1),
      effects: [
        { op: 'resource.add', resource: 'credit', amount: 1, target: 'self' },
        { op: 'state.add', state: 'outward', amount: 1, target: 'self' },
      ] },
    C4: { id: 'C4', name: 'お詫び文の推敲', type: 'C', cost: cost(1), afterPlay: 'field',
      effects: [{ op: 'state.add', state: 'outward', amount: 1, target: 'self' }] },
    C5: { id: 'C5', name: '他行は通常営業', type: 'C', cost: cost(2),
      effects: [{ op: 'resource.add', resource: 'inf', amount: -2, target: 'leader' }] },
    C6: { id: 'C6', name: '復旧見込みの公表', type: 'C', cost: cost(3),
      effects: [
        { op: 'resource.add', resource: 'credit', amount: 2, target: 'self' },
        { op: 'state.add', state: 'outward', amount: 1, target: 'self' },
        { op: 'custom', handler: 'forecast' },
      ] },

    // Continuity desk: the 6 cards are one copy each; keep all legacy types.
    A9: { id:'A9', name:'仮設窓口の引き上げ', type:'A', cost:cost(3),
      effects:[{op:'custom', handler:'recover', amount:1, cashProvisional:true, scoreHint:3}] },
    A10: { id:'A10', name:'応援窓口開設', type:'A', cost:cost(3),
      effects:[{op:'custom', handler:'recover', amount:2, rescueDesk:true, scoreHint:6}] },
    B12: { id:'B12', name:'連名の引継書', type:'B', cost:cost(2), afterPlay:'field', effects:[], scoreHint:3 },
    B13: { id:'B13', name:'成果の相乗り', type:'B', cost:cost(2),
      effects:[{op:'custom', handler:'borrowCredit', scoreHint:2}] },
    C7: { id:'C7', name:'復旧速報', type:'C', cost:cost(2),
      effects:[{op:'custom', handler:'bulletin', scoreHint:2},{op:'state.add',state:'outward',amount:1,target:'self'}] },
    C8: { id:'C8', name:'顔の見える謝罪', type:'C', cost:cost(2),
      effects:[{op:'resource.add',resource:'credit',amount:3,target:'self'},
        {op:'resource.add',resource:'resp',amount:1,target:'self'},
        {op:'state.add',state:'outward',amount:1,target:'self'}] },

    // --- D: environment events (resolved by the disaster hook in rules.js) ---
    D1: { id: 'D1', name: '二次障害', type: 'D', effects: [] },
    D2: { id: 'D2', name: '原因不明', type: 'D', effects: [] },
    D3: { id: 'D3', name: 'SNS拡散', type: 'D', effects: [] },
    D4: { id: 'D4', name: '問い合わせ殺到', type: 'D', effects: [] },
    D5: { id: 'D5', name: 'ベンダー連絡不通', type: 'D', effects: [] },
    D6: { id: 'D6', name: '旧行システムだけ落ちていない', type: 'D', effects: [] },
    D7: { id: 'D7', name: '記者が嗅ぎつける', type: 'D', effects: [] },
    D8: { id: 'D8', name: '金融庁からの照会', type: 'D', effects: [] },
    D9: { id: 'D9', name: '要員の疲弊', type: 'D', effects: [] },
    D10: { id: 'D10', name: 'データ不整合の発覚', type: 'D', effects: [] },
    D11: { id: 'D11', name: '業務改善命令', type: 'D', effects: [] },
  };
  return defs;
}

function buildDeckIds() {
  return [
    'A2', 'A3', 'A5', 'A1', 'A4', 'A6', 'A7', 'A8',
    'B2', 'B3', 'B8', 'B1', 'B10', 'B11', 'B4', 'B5', 'B6', 'B7', 'B9',
    'C1', 'C2', 'C3', 'C4', 'C5', 'C6',
    'A9','A10','B12','B13','C7','C8',
  ];
}

function buildEventIds() {
  return ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11'];
}

const exported = { buildCards: buildCards, buildDeckIds: buildDeckIds, buildEventIds: buildEventIds };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.MegabankCards = exported;

})(typeof window !== 'undefined' ? window : globalThis);
