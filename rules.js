'use strict';
/*
 * Megabank rules pack — spec v0.2 converted to the engine's form
 * (2026-12-24). Declarations + hooks + named handlers only;
 * no engine changes.
 *
 * Conversion notes (gaps found, reported to the engine chat):
 * - The disaster phase must run once per *round*, not once per
 *   player turn. The engine has no round-start phase kind, so the
 *   hook fires it when the current player is players[0] and the
 *   environment deck is drawn manually instead of using the
 *   'environment' phase actor.
 * - "Contribution = actual reduction" needs the delta of a shared
 *   resource change, which declarative effects cannot read back.
 *   Absorbed by the `recover` handler.
 * - cpu.js scores custom effects as 0, so recovery cards look
 *   worthless to the stock CPU. Cards carry a `scoreHint` field
 *   (ignored by the engine) until the CPU learns to read it.
 */
(function (global) {

function scoreOf(p) { return p.resources.contrib + p.resources.inf - p.resources.resp * 2; }
function hasField(game, player, defId) { return player.zones.field.some(function (c) { return c.defId === defId; }); }

function loseCredit(game, n, why) {
  // C4 (field) blocks 1 point, once
  for (const p of game.state.players) {
    const i = p.zones.field.findIndex(function (c) { return c.defId === 'C4'; });
    if (i >= 0 && n > 0) { p.zones.discard.push(p.zones.field.splice(i, 1)[0]); n -= 1; break; }
  }
  if (n > 0) game.addResource(game.state.players[0], 'credit', -n);
}

function resolveEvent(game, defId) {
  const players = game.state.players;
  const first = players[0];
  switch (defId) {
    case 'D1': game.addResource(first, 'severity', 2); break;
    case 'D2': game.setResource(first, 'recPenalty', 1); break;
    case 'D3': loseCredit(game, 2, 'SNS拡散'); break;
    case 'D4': loseCredit(game, 1, '問い合わせ殺到'); players.forEach(function (p) { game.addResource(p, 'energyAdj', -1); }); break;
    case 'D5': game.setResource(first, 'banA4', 1); break;
    case 'D6': {
      const sorted = [...players].sort(function (a, b) { return b.resources.resp - a.resources.resp; });
      if (sorted[0].resources.resp !== sorted[sorted.length - 1].resources.resp) {
        game.addResource(sorted[0], 'resp', 1);
        game.addResource(sorted[sorted.length - 1], 'inf', 2);
      }
      break;
    }
    case 'D7': game.setResource(first, 'journalist', 1); break;
    case 'D8': case 'D11': {
      const holder = players.find(function (p) { return p.zones.hand.some(function (c) { return c.defId === 'C2'; }); });
      if (holder) {
        const i = holder.zones.hand.findIndex(function (c) { return c.defId === 'C2'; });
        holder.zones.discard.push(holder.zones.hand.splice(i, 1)[0]);
        break;
      }
      if (defId === 'D8') players.forEach(function (p) { game.addResource(p, 'resp', 1); });
      else { loseCredit(game, 2, '業務改善命令'); players.forEach(function (p) { game.addResource(p, 'energyAdj', -1); }); }
      break;
    }
    case 'D9': players.forEach(function (p) { game.applyEffect({ op: 'card.discardRandom', amount: 1, target: 'self' }, p); }); break;
    case 'D10': game.addResource(first, 'severity', 1); break;
  }
}

function disasterStep(game) {
  const first = game.state.players[0];
  game.setResource(first, 'recPenalty', 0);
  game.setResource(first, 'banA4', 0);
  game.state.players.forEach(function (p) { game.setResource(p, 'reduced', 0); });
  // growth +2, negated once by any A8 on a field
  let negated = false;
  for (const p of game.state.players) {
    const i = p.zones.field.findIndex(function (c) { return c.defId === 'A8'; });
    if (i >= 0) { p.zones.discard.push(p.zones.field.splice(i, 1)[0]); negated = true; break; }
  }
  if (!negated) game.addResource(first, 'severity', 2);
  // draw an event
  const env = game.state.environment.zones;
  if (!env.deck.length && env.discard.length) { env.deck = env.discard; env.discard = []; }
  const card = env.deck.pop();
  if (!card) return;
  if (game.getResource(first, 'negateEvent') >= 1) {
    game.setResource(first, 'negateEvent', 0);
  } else {
    resolveEvent(game, card.defId);
  }
  env.discard.push(card);
}

function roundEnd(game) {
  const players = game.state.players;
  if (game.getResource(players[0], 'journalist') >= 1) {
    const anyOutward = players.some(function (p) { return p.states.some(function (s) { return s.id === 'outward'; }); });
    if (!anyOutward) loseCredit(game, 2, '記者が嗅ぎつけた');
    game.setResource(players[0], 'journalist', 0);
  }
  players.forEach(function (p) { p.states = p.states.filter(function (s) { return s.id !== 'outward'; }); });
  // rotate the starting player each round (seat-order fairness, spec v0.3)
  players.push(players.shift());
  // the recovery leader takes the blame (主担当への責任集中)
  const lead = [...players].sort(function (a, b) { return b.resources.reduced - a.resources.reduced; })[0];
  if (lead && lead.resources.reduced >= 4) game.addResource(lead, 'resp', 1);
}

function buildRules(deckIds, eventIds) {
  return {
    resources: [
      { id: 'credit', scope: 'shared', initial: 10, min: 0, max: 99 },
      { id: 'severity', scope: 'shared', initial: 20, min: 0, max: 99 },
      { id: 'provisional', scope: 'shared', initial: 0, min: 0, max: 1 },
      { id: 'negateEvent', scope: 'shared', initial: 0, min: 0, max: 1 },
      { id: 'recPenalty', scope: 'shared', initial: 0, min: 0, max: 1 },
      { id: 'banA4', scope: 'shared', initial: 0, min: 0, max: 1 },
      { id: 'journalist', scope: 'shared', initial: 0, min: 0, max: 1 },
      { id: 'resp', scope: 'player', initial: 0, min: 0, max: 99 },
      { id: 'inf', scope: 'player', initial: 5, min: 0, max: 99 },
      { id: 'contrib', scope: 'player', initial: 0, min: 0, max: 99 },
      { id: 'energy', scope: 'player', initial: 0, min: 0, max: 99 },
      { id: 'energyAdj', scope: 'player', initial: 0, min: -99, max: 99 },
      { id: 'reduced', scope: 'player', initial: 0, min: 0, max: 99 },
      { id: 'b8Mark', scope: 'player', initial: -1, min: -1, max: 99 },
    ],
    playerZones: ['deck', 'hand', 'field', 'discard'],
    environmentZones: ['deck', 'discard'],
    environmentDeck: eventIds,
    phases: [{ id: 'main', actor: 'current' }],
    initialHand: 5,
    deck: deckIds,
    reactions: [],
    handlers: {
      recover: function (game, ctx, effect) {
        const p = ctx.actor;
        let amount = effect.amount || 0;
        amount -= game.getResource(p, 'recPenalty');
        if (p.states.some(function (s) { return s.id === 'recoveryMinus'; })) {
          amount -= 1;
          p.states = p.states.filter(function (s) { return s.id !== 'recoveryMinus'; });
        }
        const halve = p.states.findIndex(function (s) { return s.id === 'halveRecovery'; });
        if (halve >= 0) { amount = Math.floor(amount / 2); p.states.splice(halve, 1); }
        if (amount < 0) amount = 0;
        const before = game.getResource(p, 'severity');
        const actual = Math.min(amount, before);
        if (actual > 0) {
          game.addResource(p, 'severity', -actual);
          game.addResource(p, 'reduced', actual);
        }
        const gain = effect.contrib != null ? effect.contrib : actual;
        if (gain > 0) game.addResource(p, 'contrib', gain);
      },
      destroyFieldEach: function (game) {
        game.state.players.forEach(function (p) {
          if (p.zones.field.length) p.zones.discard.push(p.zones.field.shift());
        });
      },
      destroyLeaderFactionFields: function (game, ctx) {
        const opps = game.opponentsOf(ctx.actor);
        if (!opps.length) return;
        const leader = opps.sort(function (a, b) { return scoreOf(b) - scoreOf(a); })[0];
        leader.zones.field = leader.zones.field.filter(function (c) {
          if (c.defId === 'B1' || c.defId === 'B11') { leader.zones.discard.push(c); return false; }
          return true;
        });
      },
      chairmanChange: function (game) {
        game.state.players.forEach(function (p) {
          while (p.zones.field.length) p.zones.discard.push(p.zones.field.shift());
          game.setResource(p, 'inf', 5);
        });
      },
    },
    hooks: {
      onPhaseEnter: function (game, phase) {
        const p = game.currentPlayer();
        if (game.state.currentPlayerIndex === 0) disasterStep(game);
        if (game.state.over) return;
        // B8 shield: negates one responsibility increase since it was fielded
        if (hasField(game, p, 'B8')) {
          if (p.resources.b8Mark < 0) {
            game.setResource(p, 'b8Mark', p.resources.resp);
          } else if (p.resources.resp > p.resources.b8Mark) {
            game.setResource(p, 'resp', p.resources.b8Mark);
            const bi = p.zones.field.findIndex(function (c) { return c.defId === 'B8'; });
            p.zones.discard.push(p.zones.field.splice(bi, 1)[0]);
            game.setResource(p, 'b8Mark', -1);
          }
        } else if (p.resources.b8Mark >= 0) {
          game.setResource(p, 'b8Mark', -1);
        }
        if (hasField(game, p, 'B1')) game.addResource(p, 'inf', 1);
        const cap = Math.min(2 + game.state.turn, 10) + (hasField(game, p, 'B11') ? 1 : 0);
        const energy = Math.max(0, cap + p.resources.energyAdj);
        game.setResource(p, 'energy', energy);
        game.setResource(p, 'energyAdj', 0);
      },
      onTurnEnd: function (game, player) {
        const idx = game.state.players.indexOf(player);
        if (idx === game.state.players.length - 1) roundEnd(game);
        // refill to 5
        const need = 5 - player.zones.hand.length;
        if (need > 0) game.drawCards(player, need);
      },
    },
    winConditions: [
      {
        id: 'megabank-judge',
        check: function (state) {
          if (state.shared.resources.credit <= 0) return { winner: 'all-lose' };
          const ranked = [...state.players].sort(function (a, b) { return scoreOf(b) - scoreOf(a) || a.resources.resp - b.resources.resp; });
          if (state.shared.resources.severity <= 0) return { winner: ranked[0].id };
          if (state.turn > 12) {
            const sev = state.shared.resources.severity;
            if (sev >= 9) return { winner: 'all-lose' };
            if (sev >= 7 && state.shared.resources.provisional < 1) return { winner: 'all-lose' };
            return { winner: ranked[0].id };
          }
          return null;
        },
      },
    ],
  };
}

// CPU personalities as data (engine cpu.js mechanism).
// B: attitude switches with shared credit. C: free-rider.
const cpuProfiles = {
  B: {
    weights: { severity: 1, resp: -3, inf: 2, contrib: 3, credit: 2, energy: 0.5, draw: 1, state: 1 },
    modes: [
      { when: { resource: 'credit', scope: 'shared', op: '<=', value: 3 }, weights: { severity: 6, contrib: 6 } },
      { when: { resource: 'credit', scope: 'shared', op: '<=', value: 6 }, weights: { severity: 3, contrib: 4 } },
    ],
  },
  C: {
    weights: { severity: 0.3, resp: -4, inf: 3, contrib: 0.5, credit: 1, energy: 0.5, draw: 1, state: 1 },
    modes: [
      { when: { resource: 'credit', scope: 'shared', op: '<=', value: 3 }, weights: { severity: 5, contrib: 5 } },
    ],
  },
};

const exported = { buildRules: buildRules, cpuProfiles: cpuProfiles, scoreOf: scoreOf };
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.MegabankRules = exported;

})(typeof window !== 'undefined' ? window : globalThis);
