'use strict';
/*
 * Balance measurement: seats B and C use their CPU profiles (as in
 * index.html), seat A is driven by a scripted policy.
 *   node sim.js [games]
 */
const path = require('path');
const Engine = require('./engine/engine.js');
const Cpu = require('./engine/cpu.js');

const root = process.env.SIM_ROOT ? path.resolve(process.env.SIM_ROOT) : __dirname;
const Cards = require(path.join(root, 'cards.js'));
const Rules = require(path.join(root, 'rules.js'));

// spec-v0.2 deck composition (24 cards, includes B6/B7/B9)
const SPEC_DECK = ['A1', 'A2', 'A2', 'A3', 'A3', 'A4', 'A5', 'A5', 'A6', 'A7', 'A8',
  'B1', 'B2', 'B2', 'B3', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B8', 'B9', 'B10',
  'C1', 'C2', 'C3', 'C4', 'C5', 'C6'];

const scoreOf = Rules.scoreOf;
function optsFor(game, playerId) {
  return Rules.pickTarget ? { targetPlayerId: Rules.pickTarget(game, playerId) } : {};
}
function playable(game, p) {
  return p.zones.hand.filter(function (c) { return game.canPlay(p, c).ok; });
}

// A simple but deliberate player: recover, protect credit, hit the leader.
function skilledValue(game, p, defId) {
  const s = game.state.shared.resources;
  const rivals = game.opponentsOf(p);
  const bestRival = Math.max.apply(null, rivals.map(scoreOf));
  const creditW = s.credit <= 3 ? 6 : s.credit <= 6 ? 2.5 : 0.5;
  const roundsLeft = Math.max(1, 13 - game.state.turn);
  const urgency = s.severity > 6 ? Math.min(3, s.severity / (roundsLeft * 2)) : 0.3;
  const penalty = s.recPenalty + (p.states.some(function (x) { return x.id === 'recoveryMinus'; }) ? 1 : 0);
  const halved = p.states.some(function (x) { return x.id === 'halveRecovery'; });
  function recovery(amount, fixedContrib, resp, credit) {
    let a = Math.max(0, amount - penalty);
    if (halved) a = Math.floor(a / 2);
    const actual = Math.min(a, s.severity);
    const contrib = fixedContrib != null ? fixedContrib : actual;
    if (credit >= s.credit) return -100;
    if (actual > 0 && actual >= s.severity) {
      return scoreOf(p) + contrib - resp * 2 >= bestRival ? 100 : -100;
    }
    return contrib + actual * urgency - resp * 2 - credit * creditW;
  }
  const outwardNeeded = s.journalist >= 1 && !game.state.players.some(function (q) {
    return q.states.some(function (x) { return x.id === 'outward'; });
  });
  const press = outwardNeeded ? 2 * creditW : 0;
  switch (defId) {
    case 'A1': return 1.5;
    case 'A2': return recovery(3, null, 0, 0) - 0.5;
    case 'A3': return 1 + (s.severity >= 7 && s.severity <= 9 && s.provisional < 1 && roundsLeft <= 3 ? 8 : 0);
    case 'A4': return recovery(4, null, 1, 0);
    case 'A5': return recovery(1, null, 0, 0) - 0.5;
    case 'A6': return recovery(3, 2, 0, 0) + 2;
    case 'A7': return recovery(5, null, 2, 2);
    case 'A8': return recovery(2, 3, 0, 0) + 1;
    case 'B1': return Math.min(4, roundsLeft * 0.6);
    case 'B2': return p.zones.hand.some(function (c) {
      const d = game.cardDefs[c.defId];
      return d.cost && c.defId !== 'B2' && d.cost.amount > p.resources.energy - 1 && d.cost.amount <= p.resources.energy + 1;
    }) ? 9 : 0;
    case 'B3': return 4;
    case 'B4': return (p.resources.resp >= 1 ? 2 : 0) - creditW;
    case 'B5': return 1.5;
    case 'B6': return 0;
    case 'B7': return creditW - 1;
    case 'B8': return Math.min(2, p.resources.resp) * 2;
    case 'B9': return 2;
    case 'B10': return bestRival > scoreOf(p) + 3 ? 2 : -1;
    case 'B11': return 2;
    case 'C1': return 2 * creditW + press - 0.5;
    case 'C2': return creditW + press - 2;
    case 'C3': return creditW + press;
    case 'C4': return 0.5 + press;
    case 'C5': return bestRival >= scoreOf(p) ? 2 : 0.5;
    case 'C6': return s.severity <= 8 ? 2 * creditW : (s.credit <= 2 ? 3 : -3);
  }
  return 0;
}

const POLICIES = {
  cpu: function (game, p) {
    const pick = Cpu.choosePlay(game, p.id, Rules.cpuProfiles[p.id] || Rules.cpuProfiles.B);
    return pick && pick.uid;
  },
  skilled: function (game, p) {
    let best = null;
    playable(game, p).forEach(function (c) {
      const v = skilledValue(game, p, c.defId);
      if (v > 0 && (!best || v > best.v)) best = { uid: c.uid, v: v };
    });
    return best && best.uid;
  },
  recover: function (game, p) {
    const c = playable(game, p).find(function (x) { return game.cardDefs[x.defId].type === 'A'; });
    return c && c.uid;
  },
  attack: function (game, p) {
    const c = playable(game, p).find(function (x) { return game.cardDefs[x.defId].type !== 'A'; });
    return c && c.uid;
  },
  random: function (game, p, rnd) {
    const list = playable(game, p);
    if (!list.length || rnd() < 0.2) return null;
    return list[Math.floor(rnd() * list.length)].uid;
  },
};

function playOne(seed, policy, tune, deck) {
  const game = Engine.createGame({
    rules: Rules.buildRules(deck || Cards.buildDeckIds(), Cards.buildEventIds(), tune),
    cardDefs: Cards.buildCards(),
    players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
    seed: seed,
  });
  const rnd = Engine.createRng(seed * 7 + 3);
  game.start();
  let steps = 0, leader = null, leadChanges = 0;
  while (!game.state.over && steps++ < 2000) {
    const p = game.currentPlayer();
    let n = 12;
    while (n-- > 0 && !game.state.over) {
      const uid = p.id === 'A' ? POLICIES[policy](game, p, rnd) : POLICIES.cpu(game, p);
      if (!uid) break;
      game.playCard(p.id, uid, optsFor(game, p.id));
    }
    const top = game.state.players.slice().sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
    if (scoreOf(top[0]) > scoreOf(top[1])) {
      if (leader && leader !== top[0].id) leadChanges++;
      leader = top[0].id;
    }
    if (!game.state.over) game.advancePhase();
  }
  const st = game.state;
  const sorted = st.players.map(scoreOf).sort(function (a, b) { return b - a; });
  return {
    winner: st.winner,
    round: Math.min(st.turn, 12),
    recovered: st.winner !== 'all-lose' && st.shared.resources.severity <= 0,
    close: st.winner !== 'all-lose' && sorted[0] - sorted[1] <= 2,
    leadChanges: leadChanges,
  };
}

function measure(policy, games, tune, deck) {
  const r = { A: 0, B: 0, C: 0, lose: 0, recovered: 0, close: 0, round: 0, lead: 0 };
  for (let i = 0; i < games; i++) {
    const g = playOne(5000 + i, policy, tune, deck);
    if (g.winner === 'all-lose') r.lose++; else r[g.winner]++;
    if (g.recovered) r.recovered++;
    if (g.close) r.close++;
    r.round += g.round;
    r.lead += g.leadChanges;
  }
  const pct = function (v) { return Math.round(v / games * 1000) / 10; };
  return {
    A: pct(r.A), B: pct(r.B), C: pct(r.C), allLose: pct(r.lose),
    recovered: pct(r.recovered), close: pct(r.close),
    rounds: Math.round(r.round / games * 10) / 10,
    leadChanges: Math.round(r.lead / games * 100) / 100,
  };
}

module.exports = { measure: measure, playOne: playOne, SPEC_DECK: SPEC_DECK };

if (require.main === module) {
  const games = Number(process.argv[2]) || 2000;
  console.log('games per row:', games, ' (A = policy named on the row; B and C = CPU)');
  const rows = {};
  Object.keys(POLICIES).forEach(function (p) { rows[p] = measure(p, games); });
  console.table(rows);
}
