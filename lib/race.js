// What the races with riders share: the jockey's speed rule (softBoost: Horse Race and Sleigh
// Race), and for Horse Race's betting, taking a racer as its rider and the bots' bets. Betting and
// paying out are lib/betting.js.

const betting = require('./betting');
const { pick } = require('./random');

// A rider's speed multiplier after a boost `d` (negative: a slowdown). There's no top speed, but
// past ×`soft` each boost is worth less and less: it halves for every further ×`halving`, so ×3
// takes dozens of perfect taps and ×4 hardly ever happens. Never below `min`.
function softBoost(mult, d, { soft = 2, halving = 0.25, min = 0.4 } = {}) {
  if (d > 0 && mult > soft) d *= 0.5 ** ((mult - soft) / halving);
  return Math.max(min, Math.round((mult + d) * 1e6) / 1e6);
}

// Who's riding (or has backed) each racer.
const riderOf = (g, id) => Object.keys(g.bets).find((p) => g.bets[p].pick === id) || null;

// A phone's bet. In jockey mode each racer takes one rider, and taking a racer (no sips said) is a
// bet on it, the least there is, already placed; a bet you'd made before keeps its size. Raise it
// like any bet.
function placeBet(g, me, choice, sips, ids) {
  const taken = g.jockey && Object.entries(g.bets).some(([id, b]) => id !== me && b.pick === choice);
  sips ??= g.jockey ? g.bets[me]?.sips || 1 : undefined;
  return !taken && betting.bet(g, me, choice, sips, ids);
}

// Every racer has its rider: nobody else can bet.
const full = (g, ids) => g.jockey && Object.keys(g.bets).length >= ids.length;

// A bot in the betting phase: back a racer at random (nothing says which will win; in jockey mode
// one nobody rides), and as the host, start once everyone who can bet has. `key` is what the bet
// action calls the racer ('horse', 'sleigh').
function botBet(room, me, ctx, skill, ids, key) {
  const g = room.game;
  if (!g.bets[me.id]) {
    const free = ids.filter((id) => !g.jockey || !riderOf(g, id));
    if (!free.length) return null;
    return { type: 'bet', [key]: pick(free), sips: betting.botSips(g.maxBet, skill) };
  }
  const waiting = ctx.connectedPlayers(room).some((p) => !g.bets[p.id]);
  if (room.hostId === me.id && (full(g, ids) || !waiting)) return { type: 'startRace' };
  return null;
}

module.exports = { softBoost, riderOf, placeBet, full, botBet };
