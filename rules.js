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

// Balance numbers in one place. index.html reads them for the rule display,
// sim.js overrides them to compare variants.
const CONFIG = { creditInit: 10, severityInit: 20, growth: 2, rounds: 12, forecastRounds: 3 };

function scoreOf(p) { return p.resources.contrib + p.resources.inf - p.resources.resp * 2; }
function hasField(game, player, defId) { return player.zones.field.some(function (c) { return c.defId === defId; }); }

function loseCredit(game, n, why) {
  // C4 (field) blocks 1 point, once
  for (const p of game.state.players) {
    const i = p.zones.field.findIndex(function (c) { return c.defId === 'C4'; });
    if (i >= 0 && n > 0) {
      p.zones.discard.push(p.zones.field.splice(i, 1)[0]); n -= 1;
      game.state.log.push({ turn: game.state.turn, type: 'note', note: 'C4', player: p.id }); // for the battle log
      break;
    }
  }
  if (n > 0) game.addResource(game.state.players[0], 'credit', -n);
}

// Log-only marker: the resource changes that follow have this cause.
// The UI uses it to explain them in the battle log; the engine ignores it.
function mark(game, cause, playerId) {
  game.state.log.push({ turn: game.state.turn, type: 'cause', cause: cause, player: playerId || null });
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

// Cards with a target:'opponent' effect let the player pick who to hit.
function needsTarget(def) {
  return !!def && (def.effects || []).some(function (e) { return e.target === 'opponent'; });
}

// CPU choice: whoever recovered most this round (spec v0.3 足引っ張り);
// ties and quiet rounds fall back to the score leader, then less resp, then rng.
function pickTarget(game, actorId) {
  const opps = game.opponentsOf(game.playerById(actorId));
  if (!opps.length) return null;
  const rank = function (p) { return p.resources.reduced * 10000 + scoreOf(p) * 100 - p.resources.resp; };
  const best = Math.max.apply(null, opps.map(rank));
  const tied = opps.filter(function (p) { return rank(p) === best; });
  return tied[Math.floor(game.rng() * tied.length)].id;
}

// True when playing this card right now leaves the shared credit at 0, which
// loses the game for everyone (the judge checks credit before recovery, so even
// a finishing recovery does not save it).
function wipesEveryone(game, def) {
  const change = (def.effects || []).reduce(function (sum, e) {
    return e.op === 'resource.add' && e.resource === 'credit' ? sum + e.amount : sum;
  }, 0);
  return change < 0 && game.state.shared.resources.credit + change <= 0;
}

// True when this recovery would end the incident right now and hand the win to
// a rival. While credit and rounds allow, a CPU faction does not finish the job
// for someone else (at low credit or near the deadline it still does).
function finishesForRival(game, p, instance) {
  const def = game.cardDefs[instance.defId];
  if (!def || !(def.effects || []).some(function (e) { return e.handler === 'recover'; })) return false;
  if (game.state.shared.resources.credit <= 3 || game.state.turn >= game.rules.config.rounds - 1) return false;
  const outlook = typeof module !== 'undefined' && module.exports ? require('./outlook.js') : global.MegabankOutlook;
  const engine = typeof module !== 'undefined' && module.exports ? require('./engine/engine.js') : global.CardBattleEngine;
  if (!outlook || !engine) return false;
  const rivals = game.opponentsOf(p).slice().sort(function (a, b) { return scoreOf(b) - scoreOf(a); });
  const target = needsTarget(def) && rivals.length ? rivals[0].id : undefined;
  const winner = outlook.preview(engine, { buildRules: buildRules, scoreOf: scoreOf }, game, p, instance, target).winner;
  return !!winner && winner !== 'all-lose' && winner !== p.id;
}

// The game as the CPU should see it: cards that would wipe everyone are not
// playable. Humans still can play them; only CPU choices go through this view.
function stamp(game, p, card, title, detail) {
  game.state.log.push({type:'continuity', turn:game.state.turn, player:p.id, card, title, detail});
}
function rivalHasProof(game,p) { return game.opponentsOf(p).some(q=>q.resources.reduced>=2); }
function cpuView(game) {
  const p=game.currentPlayer(), s=game.state.shared.resources;
  // Modify the scoring view, not real definitions, using public prerequisites.
  const defs=Object.create(game.cardDefs);
  for (const [id,bonus] of [['A9',s.provisional ? 6 : 0],['A10',s.credit<=4&&!s.provisional ? 3 : 0],
       ['B13',rivalHasProof(game,p) ? 4 : -2],['C7',p.resources.reduced>=2 ? 5 : 0],
       ['C8',s.credit<=4 ? 6 : -5],['B12',hasField(game,p,'B12') ? -2 : 0]]) {
    if(defs[id]) defs[id]=Object.assign({},defs[id],{scoreHint:(defs[id].scoreHint||0)+bonus});
  }
  return Object.assign({}, game, {cardDefs:defs,
    canPlay: function (player, instance) {
      const def = game.cardDefs[instance.defId];
      if (def && wipesEveryone(game, def)) return { ok: false, reason: 'would lose for everyone' };
      const usable = game.canPlay(player, instance);
      if (usable.ok && finishesForRival(game, player, instance)) return { ok: false, reason: 'would hand the win to a rival' };
      return usable;
    },
  });
}

// B8: cancels the first responsibility increase after it was fielded.
// b8Mark is the level to restore; it follows responsibility downwards.
// A full hand is not refilled by end-turn drawing. Refile one document at
// the opening of a turn: discard first, pay one speech point, then draw blind.
function canRefile(game, p) {
  return !!p && game.state.turn > 0 && !game.state.over && game.currentPlayer() === p &&
    p.zones.hand.length === 5 && p.zones.deck.length > 0 && p.resources.energy >= 1 &&
    !p.resources.refiled && game.state.activity[p.id].played === 0;
}
function refile(game, id, uid) {
  const p = game.playerById(id);
  if (!canRefile(game, p)) return false;
  const i = p.zones.hand.findIndex(c => c.uid === uid);
  if (i < 0) return false;
  p.zones.discard.push(p.zones.hand.splice(i, 1)[0]);
  game.setResource(p, 'refiled', 1);
  game.addResource(p, 'energy', -1);
  game.drawCards(p, 1);
  game.state.log.push({type: 'refile', player: id, turn: game.state.turn});
  return true;
}
function cpuRefile(game, p) {
  if (!canRefile(game, p)) return false;
  // No peek at the next card. Keep recovery cards; cycle a gated B3 only
  // when no recovery in hand can unlock it, or cycle an entirely blocked hand.
  const hand = p.zones.hand;
  if (hand.some(c => game.cardDefs[c.defId].effects.some(e => e.handler === 'recover'))) return false;
  const chosen = hand.find(c => c.defId === 'B3' && p.resources.reduced < 1) ||
    (hand.every(c => !cpuView(game).canPlay(p,c).ok) ? hand[0] : null);
  return chosen ? refile(game,p.id,chosen.uid) : false;
}

function settleShields(game) {
  game.state.players.forEach(function (p) {
    const i = p.zones.field.findIndex(function (c) { return c.defId === 'B8'; });
    const level = p.resources.b8Mark;
    if (i < 0) { if (level >= 0) game.setResource(p, 'b8Mark', -1); return; }
    if (level < 0 || p.resources.resp < level) { game.setResource(p, 'b8Mark', p.resources.resp); return; }
    if (p.resources.resp > level) {
      mark(game, 'B8', p.id);
      game.setResource(p, 'resp', level);
      p.zones.discard.push(p.zones.field.splice(i, 1)[0]);
      game.setResource(p, 'b8Mark', -1);
    }
  });
}

function disasterStep(game, cfg) {
  const first = game.state.players[0];
  game.setResource(first, 'recPenalty', 0);
  game.setResource(first, 'banA4', 0);
  game.state.players.forEach(function (p) { game.setResource(p, 'reduced', 0); });
  // per-round growth, negated once by any A8 on a field
  let negated = false;
  for (const p of game.state.players) {
    const i = p.zones.field.findIndex(function (c) { return c.defId === 'A8'; });
    if (i >= 0) { p.zones.discard.push(p.zones.field.splice(i, 1)[0]); negated = true; break; }
  }
  if (!negated) { mark(game, 'growth'); game.addResource(first, 'severity', cfg.growth); }
  // draw an event
  const env = game.state.environment.zones;
  if (!env.deck.length && env.discard.length) { env.deck = env.discard; env.discard = []; }
  const card = env.deck.pop();
  if (!card) return;
  if (game.getResource(first, 'negateEvent') >= 1) {
    game.setResource(first, 'negateEvent', 0);
  } else {
    mark(game, 'event');
    resolveEvent(game, card.defId);
  }
  env.discard.push(card);
}

function roundEnd(game) {
  const players = game.state.players;
  if (game.getResource(players[0], 'journalist') >= 1) {
    const anyOutward = players.some(function (p) { return p.states.some(function (s) { return s.id === 'outward'; }); });
    if (!anyOutward) { mark(game, 'journalist'); loseCredit(game, 2, '記者が嗅ぎつけた'); }
    game.setResource(players[0], 'journalist', 0);
  }
  players.forEach(function (p) { p.states = p.states.filter(function (s) { return s.id !== 'outward'; }); });
  // rotate the starting player each round (seat-order fairness, spec v0.3)
  players.push(players.shift());
  // the recovery leader takes the blame (主担当への責任集中)
  const lead = [...players].sort(function (a, b) { return b.resources.reduced - a.resources.reduced; })[0];
  if (lead && lead.resources.reduced >= 4) { mark(game, 'lead', lead.id); game.addResource(lead, 'resp', 1); }
}

function buildRules(deckIds, eventIds, tune) {
  const cfg = Object.assign({}, CONFIG, tune || {});
  return {
    config: cfg,
    resources: [
      { id: 'credit', scope: 'shared', initial: cfg.creditInit, min: 0, max: 99 },
      { id: 'severity', scope: 'shared', initial: cfg.severityInit, min: 0, max: 99 },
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
      { id: 'refiled', scope: 'player', initial: 0, min: 0, max: 1 },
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
      borrowCredit(game,ctx) {
        const p=ctx.actor, proof=rivalHasProof(game,p), before=p.resources.inf;
        game.addResource(p,'inf',proof ? 2 : 1);
        if(proof && p.resources.inf-before>1) stamp(game,p,'B13','功績に相乗り','他派が今Rに2以上復旧。自派の影響力＋2。');
      },
      bulletin(game,ctx) {
        const p=ctx.actor, proof=p.resources.reduced>=2, credit=game.getResource(p,'credit'), inf=p.resources.inf;
        game.addResource(p,'credit',proof ? 2 : 1);
        if(proof) {
          game.addResource(p,'inf',1);
          if(game.getResource(p,'credit')-credit>1 || p.resources.inf>inf)
            stamp(game,p,'C7','速報の裏が取れた','自派の実復旧が根拠。信用＋'+(game.getResource(p,'credit')-credit)+'、影響力＋'+(p.resources.inf-inf)+'。');
        }
      },
      raiseShield: function (game, ctx) {
        game.setResource(ctx.actor, 'b8Mark', ctx.actor.resources.resp);
      },
      recover: function (game, ctx, effect) {
        const p = ctx.actor;
        settleShields(game); // the game may end on this recovery
        const cash=effect.cashProvisional && game.getResource(p,'provisional')>0;
        // Do not announce a combo if the unpaid base would reach the same floor.
        const baseBeforeHalving=(effect.amount||0)-game.getResource(p,'recPenalty')-
          (p.states.some(s=>s.id==='recoveryMinus')?1:0);
        const baseActual=Math.min(game.getResource(p,'severity'),Math.max(0,
          p.states.some(s=>s.id==='halveRecovery') ? Math.floor(baseBeforeHalving/2) : baseBeforeHalving));
        let amount = (effect.amount || 0) + (cash ? 2 : 0);
        if(cash) game.setResource(p,'provisional',0);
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
          if(cash && actual>baseActual) stamp(game,p,'A9','仮設から本復旧へ','暫定稼働を解除し、障害を実際に'+actual+'復旧。');
          if(effect.rescueDesk && game.getResource(p,'credit')<=4 && !game.getResource(p,'provisional')) {
            game.setResource(p,'provisional',1);
            stamp(game,p,'A10','窓口を再開','信用4以下で実復旧。暫定稼働を確保。');
          }
          const i=p.zones.field.findIndex(c=>c.defId==='B12');
          if(i>=0) {
            const resp=p.resources.resp,inf=p.resources.inf;
            p.zones.discard.push(p.zones.field.splice(i,1)[0]);
            game.addResource(p,'resp',-1); game.addResource(p,'inf',1);
            if(p.resources.resp!==resp||p.resources.inf!==inf)
              stamp(game,p,'B12','引継ぎ完了','実復旧で連名印を使用。責任 '+resp+'→'+p.resources.resp+'、影響力 '+inf+'→'+p.resources.inf+'。');
          }
        }
        const gain = effect.contrib != null ? effect.contrib : actual;
        if (gain > 0) game.addResource(p, 'contrib', gain);
      },
      // C6: the deadline is counted in rounds (the engine counts player turns).
      // It never slips past the last turn of the game, so a late forecast
      // still has to be kept.
      forecast: function (game, ctx) {
        const n = game.state.players.length;
        const roundsLeft = cfg.rounds - game.state.turn + 1;
        const turns = Math.min(cfg.forecastRounds, roundsLeft) * n - game.state.currentPlayerIndex;
        game.applyEffect({ op: 'effect.delay', turns: turns, effects: [
          { op: 'custom', handler: 'markForecast' },
          { op: 'flow.branch',
            if: { resource: 'severity', op: '>', value: 0, target: 'self' },
            then: [{ op: 'resource.add', resource: 'credit', amount: -3, target: 'self' }] },
        ] }, ctx.actor);
      },
      markForecast: function (game, ctx) { mark(game, 'forecast', ctx.actor.id); },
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
        game.setResource(p, 'refiled', 0);
        if (game.state.currentPlayerIndex === 0) disasterStep(game, cfg);
        if (game.state.over) return;
        settleShields(game);
        const relapse = p.states.find(function (x) { return x.id === 'relapse'; });
        if (relapse) {
          p.states = p.states.filter(function (x) { return x.id !== 'relapse'; });
          mark(game, 'relapse', p.id);
          game.addResource(p, 'severity', relapse.magnitude || 1);
        }
        if (hasField(game, p, 'B1')) { mark(game, 'B1', p.id); game.addResource(p, 'inf', 1); }
        const cap = Math.min(2 + game.state.turn, 10) + (hasField(game, p, 'B11') ? 1 : 0);
        const energy = Math.max(0, cap + p.resources.energyAdj);
        game.setResource(p, 'energy', energy);
        game.setResource(p, 'energyAdj', 0);
      },
      onTurnEnd: function (game, player) {
        settleShields(game);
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
          if (state.turn > cfg.rounds) {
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

const exported = {
  buildRules: buildRules, cpuProfiles: cpuProfiles, scoreOf: scoreOf,
  canRefile, refile, cpuRefile,
  CONFIG: CONFIG, needsTarget: needsTarget, pickTarget: pickTarget,
  wipesEveryone: wipesEveryone, cpuView: cpuView,
};
if (typeof module !== 'undefined' && module.exports) module.exports = exported;
global.MegabankRules = exported;

})(typeof window !== 'undefined' ? window : globalThis);
