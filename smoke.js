'use strict';
/* Smoke test: 3 CPU-driven players run full games on the engine. */
const Engine = require('./engine/engine.js');
const Cpu = require('./engine/cpu.js');
const Cards = require('./cards.js');
const Rules = require('./rules.js');

function playOne(seed) {
  const game = Engine.createGame({
    rules: Rules.buildRules(Cards.buildDeckIds(), Cards.buildEventIds()),
    cardDefs: Cards.buildCards(),
    players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
    seed: seed,
  });
  game.start();
  let steps = 0;
  while (!game.state.over && steps++ < 2000) {
    const player = game.currentPlayer();
    Rules.cpuRefile(game, player);
    let guard = 20;
    while (guard-- > 0 && !game.state.over) {
      const profile = Rules.cpuProfiles[player.id] || Rules.cpuProfiles.B;
      const view = Rules.cpuView(game);
      const pick = Cpu.choosePlay(view, player.id, profile);
      const opts = { targetPlayerId: Rules.pickTarget(game, player.id) };
      if (pick) { game.playCard(player.id, pick.uid, opts); continue; }
      const rec = player.zones.hand.find(function (c) {
        const def = game.cardDefs[c.defId];
        return def.type === 'A' && view.canPlay(player, c).ok;
      });
      if (rec) { game.playCard(player.id, rec.uid, opts); continue; }
      break;
    }
    if (game.state.over) break;
    game.advancePhase();
  }
  return game.state;
}

let finished = 0;
const tally = {};
for (let i = 0; i < 100; i++) {
  const s = playOne(1000 + i);
  if (s.over) { finished++; tally[s.winner] = (tally[s.winner] || 0) + 1; }
}
console.log('finished', finished, '/100  winners', JSON.stringify(tally));

// --- rule checks: targeting and round-based deadlines ---
const assert = require('assert');
function fresh(round) {
  const game = Engine.createGame({
    rules: Rules.buildRules(Cards.buildDeckIds(), Cards.buildEventIds(), { creditInit: 50, severityInit: 60 }),
    cardDefs: Cards.buildCards(),
    players: [{ id: 'A' }, { id: 'B' }, { id: 'C' }],
    seed: 7,
  });
  game.start();
  while (game.state.turn < (round || 1)) game.advancePhase();
  game.setResource(game.playerById('A'), 'energy', 10);
  return game;
}
function play(game, defId, opts) {
  const card = game.giveCard('A', defId, 'hand');
  assert.strictEqual(game.playCard('A', card.uid, opts).ok, true, defId);
}
// number of turn ends until the delayed effect has fired
function turnsUntilFired(game) {
  let n = 0;
  while (game.state.delayed.length && !game.state.over) { game.advancePhase(); n++; }
  return n;
}

['B', 'C'].forEach(function (id) {
  const g = fresh();
  g.setResource(g.playerById('A'), 'reduced', 1);
  const other = id === 'B' ? 'C' : 'B';
  play(g, 'B3', { targetPlayerId: id });
  assert.strictEqual(g.playerById(id).resources.resp, 2, 'B3 hits the chosen rival');
  assert.strictEqual(g.playerById(other).resources.resp, 0);
  play(g, 'B5', { targetPlayerId: id });
  assert.ok(g.playerById(id).states.some(function (s) { return s.id === 'halveRecovery'; }));
});

function hasState(p, id) { return p.states.some(function (s) { return s.id === id; }); }
function untilTurnOf(game, id) {
  do { game.advancePhase(); } while (game.currentPlayer().id !== id);
}

// A2: the relapse waits for the player's own next turn, whatever the seat order
let g = fresh(1);
play(g, 'A2');
let a = g.playerById('A');
g.advancePhase();
assert.ok(hasState(a, 'relapse'), 'not on a rival turn');
untilTurnOf(g, 'A');
assert.ok(!hasState(a, 'relapse'), 'A2 relapses at the next own turn');

// B8: the first responsibility increase after fielding is cancelled
g = fresh(1);
a = g.playerById('A');
play(g, 'B8');
g.advancePhase();
const rival = g.currentPlayer();
g.setResource(rival, 'reduced', 1);
g.setResource(rival, 'energy', 10);
const attack = g.giveCard(rival.id, 'B3', 'hand');
assert.strictEqual(g.playCard(rival.id, attack.uid, { targetPlayerId: 'A' }).ok, true);
g.advancePhase();
assert.strictEqual(a.resources.resp, 0, 'B8 cancels the attack');
assert.ok(!a.zones.field.some(function (c) { return c.defId === 'B8'; }), 'B8 is used up');

// CPU targets whoever recovered most this round
g = fresh(1);
g.setResource(g.playerById('C'), 'reduced', 3);
g.setResource(g.playerById('B'), 'contrib', 50);
assert.strictEqual(Rules.pickTarget(g, 'A'), 'C');

g = fresh(1);
play(g, 'C6');
assert.strictEqual(turnsUntilFired(g), 9, 'C6 allows three rounds');
assert.strictEqual(g.state.turn, 4);

g = fresh(12);
play(g, 'C6');
assert.strictEqual(turnsUntilFired(g), 3, 'a late C6 comes due at the last turn');
assert.ok(g.state.log.some(function (e) { return e.resource === 'credit' && e.from - e.to === 3; }));

// B4 at resp 1 must end at resp 0 (net -2), not bounce back to 1 via clamp order
{
  const g = fresh();
  g.setResource(g.playerById('A'), 'resp', 1);
  const creditBefore = g.state.shared.resources.credit;
  play(g, 'B4');
  assert.strictEqual(g.playerById('A').resources.resp, 0, 'B4 net -2 from resp 1');
  assert.strictEqual(g.state.shared.resources.credit, creditBefore - 1, 'B4 credit -1');
}
// B4: net responsibility -2 with the credit link, never turning into an increase at the floor
[[0, 0], [1, 0], [2, 0], [5, 3]].forEach(function (c) {
  const g4 = fresh(1);
  const p4 = g4.playerById('A');
  g4.setResource(p4, 'resp', c[0]);
  play(g4, 'B4');
  assert.strictEqual(p4.resources.resp, c[1], 'B4 from resp ' + c[0]);
});

// CPU never plays a card that loses the game for everyone on the spot.
// Endgame seen at seed 1346: last round, C leads and holds 全面再起動.
[1, 2].forEach(function (credit) {
  const g = fresh(12);
  const cpu = g.currentPlayer();
  cpu.zones.hand.length = 0;
  g.giveCard(cpu.id, 'A7', 'hand');
  g.setResource(cpu, 'energy', 10);
  g.setResource(cpu, 'contrib', 30);
  g.setResource(cpu, 'credit', credit);
  g.setResource(cpu, 'severity', 1);
  assert.strictEqual(Cpu.choosePlay(g, cpu.id, Rules.cpuProfiles.C).defId, 'A7', 'the unfiltered CPU would pick it');
  assert.strictEqual(Cpu.choosePlay(Rules.cpuView(g), cpu.id, Rules.cpuProfiles.C), null, 'A7 at credit ' + credit);
  g.giveCard(cpu.id, 'C3', 'hand');
  assert.strictEqual(Cpu.choosePlay(Rules.cpuView(g), cpu.id, Rules.cpuProfiles.B).defId, 'C3', 'the next best card is still played');
  g.setResource(cpu, 'credit', 3);
  assert.ok(Rules.cpuView(g).canPlay(cpu, cpu.zones.hand[0]).ok, 'A7 stays playable with credit to spare');
});

// wipesEveryone agrees with the engine for every playable card at low credit
[1, 2].forEach(function (credit) {
  const cards = Cards.buildCards();
  Array.from(new Set(Cards.buildDeckIds())).forEach(function (defId) {
    const g = fresh(1);
    const p = g.playerById('A');
    g.setResource(p, 'credit', credit);
    g.setResource(p, 'reduced', 1); // unlocks B3
    const card = g.giveCard('A', defId, 'hand');
    const predicted = Rules.wipesEveryone(g, cards[defId]);
    assert.strictEqual(g.playCard('A', card.uid, { targetPlayerId: 'B' }).ok, true, defId);
    assert.strictEqual(g.state.winner === 'all-lose', predicted, defId + ' at credit ' + credit);
  });
});

console.log('rule checks ok');
