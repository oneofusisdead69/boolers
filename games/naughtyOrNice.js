// Naughty or Nice: Christmas "most likely to…". A prompt goes up ("Most likely to regift a
// present") and everyone secretly votes for someone else. The reveal shows who voted for whom; the
// most-voted goes on the Naughty list and drinks a sip per vote (ties: all of them). Now and then
// it's a Nice round instead ("Most likely to help with the washing up"): the most-voted hand out a
// sip per vote (lib/give.js). After the last round, the Naughty list: everyone's tally, and the
// Naughtiest and Nicest of the night.
//
// Prompts never repeat within a room's night (room.naughtySeen, like Big Tom's room.bigTomSeen),
// and the host can write their own (custom: naughty and nice lists).

const { shuffle, pick } = require('../lib/random');
const { optionValues } = require('../lib/options');
const { isActive } = require('../lib/turns');
const { pickHuman } = require('../lib/bots');
const giving = require('../lib/give');
const { NAUGHTY, NICE, SPICY_NAUGHTY, SPICY_NICE } = require('../lib/naughtyOrNicePrompts');

// ---------- Rounds and prompts ----------

// Which rounds are Nice ones: about one in four ("some") or one in two ("lots"), never the first.
function schedule(rounds, nice) {
  const count = nice === 'none' ? 0 : nice === 'lots' ? Math.floor(rounds / 2) : Math.max(1, Math.round(rounds / 4));
  const kinds = Array(rounds).fill('naughty');
  for (const i of shuffle(Array.from({ length: rounds - 1 }, (_, k) => k + 1)).slice(0, count)) kinds[i] = 'nice';
  return kinds;
}

// The next prompt of a kind: the host's own first now and then (always, once there are no more
// rounds of that kind to fit the rest in), the spicy ones often when they're on, and never one the
// room has had tonight. Once every prompt of a kind has been, they come round again (but not the
// one just asked).
function draw(room, kind) {
  const g = room.game;
  const seen = (room.naughtySeen ||= []);
  const custom = g.custom[kind];
  const spicy = g.nsfw ? (kind === 'nice' ? SPICY_NICE : SPICY_NAUGHTY) : [];
  const pool = [...new Set([...custom, ...spicy, ...(kind === 'nice' ? NICE : NAUGHTY)])];
  let fresh = pool.filter((q) => !seen.includes(q) && !g.asked.includes(q));
  if (!fresh.length) {
    const last = g.asked[g.asked.length - 1];
    seen.splice(0, seen.length, ...seen.filter((q) => !pool.includes(q) || q === last));
    fresh = pool.filter((q) => q !== last && !g.asked.includes(q));
    if (!fresh.length) fresh = pool.filter((q) => q !== last);
    if (!fresh.length) fresh = pool;
  }
  const left = g.kinds.slice(g.round - 1).filter((k) => k === kind).length;
  const mine = fresh.filter((q) => custom.includes(q));
  const hot = fresh.filter((q) => spicy.includes(q));
  let q;
  if (mine.length && (mine.length >= left || Math.random() < 0.6)) q = pick(mine);
  else if (hot.length && Math.random() < 0.6) q = pick(hot);
  else q = pick(fresh);
  seen.push(q);
  g.asked.push(q);
  return q;
}

const here = (room) => room.players.filter((p) => p.connected).map((p) => p.id);
// Who can vote: everyone here, as long as there's someone else to vote for.
const voters = (room) => (here(room).length >= 2 ? here(room) : []);
const allVoted = (room) => {
  const v = voters(room);
  return v.length > 0 && v.every((id) => room.game.votes[id]);
};

function startRound(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.round += 1;
  g.kind = g.kinds[g.round - 1];
  g.prompt = draw(room, g.kind);
  g.votes = {};
  g.result = null;
  g.payout = {};
  g.phase = 'vote';
  // On the clock (not in pass and play, where the phone goes round: ctx.giveMs is 0 there).
  if (g.voteTime && ctx.giveMs) ctx.setTimer(room, g.voteTime * 1000, () => reveal(room, ctx));
}

function reveal(room, ctx) {
  const g = room.game;
  if (g.phase !== 'vote') return;
  ctx.clearTimer(room);
  // Votes for someone who's since left don't count; nor does a vote from someone who's left
  // (they can't see the reveal), but the rest stand.
  const votes = Object.entries(g.votes).filter(([from, to]) => isActive(room, to) && isActive(room, from));
  const counts = {};
  for (const [, to] of votes) counts[to] = (counts[to] || 0) + 1;
  const top = Math.max(0, ...Object.values(counts));
  const winners = top ? Object.keys(counts).filter((id) => counts[id] === top) : [];
  const sips = g.cap ? Math.min(top, g.cap) : top;
  for (const [id, n] of Object.entries(counts)) g.tally[g.kind][id] = (g.tally[g.kind][id] || 0) + n;
  // The votes in the order the reveal reads them out: the winners' last, for the drumroll.
  const order = shuffle(votes).sort((a, b) => winners.includes(a[1]) - winners.includes(b[1]));
  g.result = { kind: g.kind, votes: order, counts, winners, top, sips, timing: timing(order.length), at: Date.now(), settled: false };
  g.history.push({ round: g.round, kind: g.kind, prompt: g.prompt, winners, top, sips });
  g.phase = 'reveal';
  // The drumroll: the votes are read out one by one (the phones and the TV), and only then is the
  // verdict in: nobody's drink buzzes before the reveal gets there.
  ctx.setTimer(room, g.result.timing.verdict * 1000, () => settle(room, ctx));
}

// How the reveal is paced (seconds): the drumroll, then a vote every `step`, then the verdict.
// The screens animate to the same clock (public/games/naughtyOrNice.js).
function timing(n) {
  const drum = 1.4;
  const step = Math.max(0.45, Math.min(0.9, 7 / Math.max(1, n)));
  return { drum, step, verdict: Math.round((drum + n * step + 0.5) * 100) / 100 };
}

// The verdict: the Naughty list drinks, or the Nice list gets its sips to hand out.
function settle(room, ctx) {
  const g = room.game;
  const r = g.result;
  if (g.phase !== 'reveal' || !r || r.settled) return;
  ctx.clearTimer(room);
  r.settled = true;
  const winners = r.winners.filter((id) => isActive(room, id));
  const list = winners.map((id) => ctx.name(room, id)).join(' & ');
  if (r.kind === 'naughty') {
    for (const id of winners) {
      ctx.drink(room, id, r.sips, '🎅 on the Naughty list');
      g.drank[id] = (g.drank[id] || 0) + r.sips;
    }
    if (winners.length) ctx.log(room, `🎅 Naughty list: ${list} (${r.top} vote${r.top === 1 ? '' : 's'})`);
  } else {
    for (const id of winners) g.payout[id] = { total: r.sips, done: false };
    if (winners.length) ctx.log(room, `😇 Nice list: ${list} hand${winners.length === 1 ? 's' : ''} out ${r.sips}`);
    if (owed(room).length) giving.clock(room, ctx, () => autoGive(room, ctx, false));
  }
}

const settled = (g) => g.phase === 'reveal' && g.result?.settled;

// ---------- Nice rounds: handing out ----------

const owed = (room) => Object.entries(room.game.payout || {}).filter(([id, p]) => !p.done && isActive(room, id)).map(([id]) => id);

// A giver's sips going down someone's throat, counted for the Naughty list at the end.
const niceDrink = (room, ctx, fromId) => (to, n, reason) => {
  ctx.drink(room, to, n, reason, fromId);
  room.game.drank[to] = (room.game.drank[to] || 0) + n;
  room.game.handed[fromId] = (room.game.handed[fromId] || 0) + n;
};

function give(room, ctx, id, action) {
  const g = room.game;
  const mine = g.payout[id];
  if (g.phase !== 'reveal' || !mine || mine.done) return;
  if (!giving.give(room, ctx, id, action, mine.total, '😇 from the Nice list', niceDrink(room, ctx, id))) return;
  mine.done = true;
  if (!owed(room).length) ctx.clearTimer(room);
}

// The clock ran out, or the host skipped the wait: whatever's still owed goes out at random.
function autoGive(room, ctx, skipped) {
  const g = room.game;
  if (g.phase !== 'reveal') return;
  for (const id of owed(room)) {
    giving.auto(room, ctx, id, g.payout[id].total, '😇 from the Nice list', { skipped, drink: niceDrink(room, ctx, id) });
    g.payout[id].done = true;
  }
  ctx.clearTimer(room);
}

// ---------- The Naughty list ----------

function finish(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  const ids = room.players.map((p) => p.id);
  const n = (kind, id) => g.tally[kind][id] || 0;
  // Most of one tally; a tie goes to whoever has less of the other, and a tie after that is shared.
  const best = (pool, score, other) => {
    const top = Math.max(0, ...pool.map(score));
    const tied = top > 0 ? pool.filter((id) => score(id) === top) : [];
    const low = Math.min(...tied.map(other));
    return tied.filter((id) => other(id) === low);
  };
  const naughtiest = best(ids, (id) => n('naughty', id), (id) => n('nice', id));
  // The Nicest: most Nice votes. With no Nice votes at all, whoever stayed off the Naughty list best
  // (the fewest Naughty votes, among those still here and not the Naughtiest).
  // Nobody takes both titles: the Naughtiest can't also be the Nicest.
  const nicePool = ids.filter((id) => !naughtiest.includes(id));
  let nicest = best(nicePool, (id) => n('nice', id), (id) => n('naughty', id));
  let niceBy = 'votes';
  if (!nicest.length) {
    const pool = ids.filter((id) => isActive(room, id) && !naughtiest.includes(id));
    const low = Math.min(...pool.map((id) => n('naughty', id)));
    nicest = pool.filter((id) => n('naughty', id) === low);
    niceBy = 'fewest';
  }
  const rows = ids.map((id) => ({ id, naughty: n('naughty', id), nice: n('nice', id), drank: g.drank[id] || 0, handed: g.handed[id] || 0 }))
    .sort((a, b) => b.naughty - a.naughty || a.nice - b.nice || b.drank - a.drank);
  g.final = { naughtiest, nicest, niceBy, rows };
  if (naughtiest.length) ctx.log(room, `🎅 Naughtiest of the night: ${naughtiest.map((id) => ctx.name(room, id)).join(' & ')}`);
  if (nicest.length) ctx.log(room, `😇 Nicest of the night: ${nicest.map((id) => ctx.name(room, id)).join(' & ')}`);
  g.phase = 'over';
}

function newGame(room, ctx) {
  const g = room.game;
  Object.assign(g, {
    kinds: schedule(g.rounds, g.nice),
    round: 0,
    asked: [],
    tally: { naughty: {}, nice: {} },
    drank: {},
    handed: {},
    history: [],
    final: null,
  });
  startRound(room, ctx);
}

// ---------- Module ----------

module.exports = {
  id: 'naughtyOrNice',
  name: 'Naughty or Nice',
  description: 'Christmas "most likely to": vote in secret, the Naughty list drinks',
  rules: [
    'Vote in secret for who fits the prompt best (not yourself).',
    'Naughty round: most votes drinks a sip per vote. Ties all drink.',
    'Nice round 😇: most votes hands out a sip per vote.',
    'At the end: the Naughty list, and the Naughtiest and Nicest of the night.',
  ],
  minPlayers: 3,
  order: 1.5,
  menu: 'bool',
  holiday: 'christmas', // on the Holiday Playlist (lib/trip.js)
  options: [
    { id: 'rounds', label: 'Rounds', default: 10, choices: [5, 10, 15].map((n) => ({ value: n, label: `${n}` })) },
    { id: 'nice', label: 'Nice rounds 😇', default: 'some', choices: [{ value: 'none', label: 'None' }, { value: 'some', label: 'Now and then' }, { value: 'lots', label: 'Lots' }] },
    { id: 'cap', label: 'Most sips at once', default: 0, choices: [{ value: 0, label: 'No cap' }, { value: 3, label: '3' }, { value: 5, label: '5' }] },
    { id: 'prompts', label: 'Prompts', default: 'normal', choices: [{ value: 'normal', label: 'Festive' }, { value: 'nsfw', label: '🥴 We are already drunk' }] },
    { id: 'voteTime', label: 'Time to vote', default: 45, choices: [{ value: 30, label: '30s' }, { value: 45, label: '45s' }, { value: 60, label: '60s' }, { value: 0, label: 'No limit' }] },
  ],
  custom: [
    { id: 'naughty', kind: 'list', label: 'Your Naughty prompts', hint: 'One per line, e.g. "Most likely to eat all the pigs in blankets". The most-voted drinks.', maxItems: 100, maxLen: 120 },
    { id: 'nice', kind: 'list', label: 'Your Nice prompts 😇', hint: 'One per line, e.g. "Most likely to do the washing up". The most-voted hands out sips.', maxItems: 100, maxLen: 120 },
  ],

  start(room, ctx, options = {}) {
    const o = optionValues(module.exports.options, options);
    const custom = options.custom || {};
    Object.assign(room.game, {
      rounds: o.rounds,
      nice: o.nice,
      cap: o.cap,
      nsfw: o.prompts === 'nsfw',
      voteTime: o.voteTime,
      custom: { naughty: custom.naughty || [], nice: custom.nice || [] },
    });
    newGame(room, ctx);
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    if (action.type === 'vote' && g.phase === 'vote') {
      const to = action.targetId;
      if (to === me || !isActive(room, to) || !voters(room).includes(me)) return;
      g.votes[me] = to;
      if (allVoted(room)) reveal(room, ctx);
    } else if (action.type === 'revealNow' && g.phase === 'vote' && host) {
      reveal(room, ctx);
    } else if (action.type === 'give') {
      give(room, ctx, me, action);
    } else if (action.type === 'skipGive' && settled(g) && host) {
      autoGive(room, ctx, true);
    } else if (action.type === 'next' && settled(g) && host && !owed(room).length) {
      if (g.round < g.rounds) startRound(room, ctx);
      else finish(room, ctx);
    } else if (action.type === 'playAgain' && g.phase === 'over' && host) {
      newGame(room, ctx);
    }
  },

  // Bots vote at random-ish: anyone but themselves, the better ones leaning towards whoever the
  // room's already been putting on that list (a running joke). Nice-list bots hand out at random.
  bot(room, me, ctx, skill) {
    const g = room.game;
    if (g.phase === 'vote' && !g.votes[me.id] && voters(room).includes(me.id)) {
      const others = here(room).filter((id) => id !== me.id);
      if (!others.length) return null;
      const weights = others.map((id) => 1 + skill * (g.tally[g.kind][id] || 0));
      let r = Math.random() * weights.reduce((a, b) => a + b, 0);
      const targetId = others.find((_, i) => (r -= weights[i]) < 0) || others[others.length - 1];
      return { type: 'vote', targetId };
    }
    if (settled(g)) {
      const mine = g.payout[me.id];
      if (mine && !mine.done) {
        const alloc = {};
        for (let i = 0; i < mine.total; i++) {
          const to = pickHuman(room, me.id);
          if (!to) return null;
          alloc[to] = (alloc[to] || 0) + 1;
        }
        return { type: 'give', alloc: JSON.stringify(alloc) };
      }
      if (room.hostId === me.id && !owed(room).length) return { type: 'next' };
    }
    return null;
  },

  // Everyone here yet to vote; once the verdict's in, on a Nice round whoever's still handing out;
  // then the host.
  waitingOn(room) {
    const g = room.game;
    if (g.phase === 'vote') return voters(room).filter((id) => !g.votes[id]);
    // (Nobody while the drumroll plays: it's on the clock.)
    if (g.phase === 'reveal') return !settled(g) ? [] : owed(room).length ? owed(room) : [room.hostId];
    return [];
  },

  // Nobody who's left holds anything up.
  check(room, ctx) {
    const g = room.game;
    if (g.phase === 'vote' && allVoted(room)) reveal(room, ctx);
    else if (g.phase === 'reveal' && Object.keys(g.payout).length && !owed(room).length) ctx.clearTimer(room);
  },

  view(room, player) {
    const g = room.game;
    const me = player.id;
    const shown = g.phase === 'reveal' || g.phase === 'over';
    return {
      round: g.round,
      rounds: g.rounds,
      kind: g.kind,
      prompt: g.prompt,
      nsfw: g.nsfw,
      cap: g.cap,
      voted: Object.keys(g.votes).filter((id) => isActive(room, id)),
      myVote: g.votes[me] || null,
      canVote: g.phase === 'vote' && voters(room).includes(me),
      // Who voted for whom, only once it's revealed.
      result: shown ? g.result : null,
      payout: g.payout,
      tally: g.tally,
      drank: g.drank,
      handed: g.handed,
      history: g.history,
      final: g.phase === 'over' ? g.final : null,
    };
  },

  __draw: draw, // (for the tests)
};
