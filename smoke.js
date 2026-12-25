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
    let guard = 20;
    while (guard-- > 0 && !game.state.over) {
      const profile = Rules.cpuProfiles[player.id] || Rules.cpuProfiles.B;
      const pick = Cpu.choosePlay(game, player.id, profile);
      const opts = { targetPlayerId: Rules.pickTarget(game, player.id) };
      if (pick) { game.playCard(player.id, pick.uid, opts); continue; }
      const rec = player.zones.hand.find(function (c) {
        const def = game.cardDefs[c.defId];
        return def.type === 'A' && game.canPlay(player, c).ok;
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

let g = fresh(1);
play(g, 'A2');
assert.strictEqual(turnsUntilFired(g), 3, 'A2 relapses just before the next own turn');
assert.strictEqual(g.state.turn, 2);

g = fresh(1);
play(g, 'C6');
assert.strictEqual(turnsUntilFired(g), 9, 'C6 allows three rounds');
assert.strictEqual(g.state.turn, 4);

g = fresh(12);
play(g, 'C6');
assert.strictEqual(turnsUntilFired(g), 3, 'a late C6 comes due at the last turn');
assert.ok(g.state.log.some(function (e) { return e.resource === 'credit' && e.from - e.to === 3; }));

console.log('rule checks ok');
