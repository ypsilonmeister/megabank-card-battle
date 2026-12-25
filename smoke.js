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
      if (pick) { game.playCard(player.id, pick.uid); continue; }
      const rec = player.zones.hand.find(function (c) {
        const def = game.cardDefs[c.defId];
        return def.type === 'A' && game.canPlay(player, c).ok;
      });
      if (rec) { game.playCard(player.id, rec.uid); continue; }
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
