// Gingerbread Judge: a Christmas bake-off. Each round everyone ices the same blank gingerbread
// person on their phone (public/games/gingerbreadJudge.js: the pad, with an icing palette, thin and
// thick piping, and sweets to stamp on) to a theme ("Santa after a tough night"), against the clock.
// Whatever's on a pad goes in by itself as the clock runs out, as in Big Tom's final.
//
// Then the judging: every cookie on one baking tray, no names, and everyone votes for their
// favourite (never their own). Fewest votes drink (a tie for fewest: all of them); the most-voted
// cookie's baker hands out the same number of sips (lib/give.js). Then who baked which, with their
// votes as stars. After the rounds, the Bake-off champion (most votes in all), and everyone's best
// cookie.
//
// A cookie is the icing only: a see-through PNG laid over the same blank cookie everywhere it's
// shown, so it stays small (lib/drawing.js checks it, and serves it to phones once the judging's on).
//
// Pass and play: one phone, so each baker decorates in turn, with the clock to themselves, and then
// everyone votes in turn (no clock on the vote: the phone's going round).

const { shuffle, pick } = require('../lib/random');
const { optionValues } = require('../lib/options');
const { isActive } = require('../lib/turns');
const { pickHuman } = require('../lib/bots');
const giving = require('../lib/give');
const drawing = require('../lib/drawing');

const VOTE_MS = 45 * 1000;
const DRAW_GRACE = 3000; // how long the host's "Judge now" waits for cookies still on their pads

// Built-in themes: never the same one twice in a room in a night (room.gingerbreadSeen).
const THEMES = [
  'Your boss at the office party',
  'Santa after a tough night',
  'An elf on strike',
  'The in-law who brought nothing',
  'Yourself at 3am on Boxing Day',
  'A reindeer who’s had one too many',
  'The uncle explaining crypto at dinner',
  'Mrs Claus, finally on holiday',
  'Whoever ate all the good chocolates',
  'A snowman in a heatwave',
  'A reindeer’s police mugshot',
  'The neighbour with far too many lights',
  'Someone who’s opened the wrong present',
  'A Christmas grump on a first date',
  'Grandma after the third sherry',
  'A Secret Santa who clearly didn’t try',
  'A sprout, plotting revenge',
  'Your ex at the Christmas party',
  'The worst cracker joke, as a person',
  'A shopping-centre Santa at closing time',
  'The angel on the tree, sick of the view',
  'A snowman’s midlife crisis',
  'The guardian of the last mince pie',
  'A carol singer who only knows the first line',
  'Someone in the jumper Nan knitted',
  'The dog that ate the turkey',
  'A gingerbread man who has seen things',
  'An elf on their first day at the workshop',
  'Santa’s accountant in January',
  'The Christmas pudding that caught fire',
  'Dad assembling a toy with no instructions',
  'A reindeer’s dating profile picture',
  'The cousin who won Monopoly and won’t shut up',
  'The tree on 6 January, begging to go out',
  'Someone who’s had too much eggnog',
  'Santa, stuck in the chimney',
  'The office party DJ in tinsel',
  'A New Year’s resolution by 2 January',
  'The wise man who brought a gift receipt',
  'A snow angel gone horribly wrong',
  'The one who cries at the Christmas adverts',
  'Santa’s lawyer, fighting the naughty list',
  'The last one at the party, missing a shoe',
  'A turkey on the run',
  'The kid who just found out about Santa',
  'A nativity donkey on its tea break',
  'Your liver on 27 December',
  'The reindeer whose glowing nose stopped working',
  'The relative who “doesn’t do presents”',
  'Santa’s sleigh after a fender bender',
];

// Icing colours, as the pad has them (the bots' PNG palette: index 0 is see-through).
const ICING = { white: [253, 251, 244], red: [224, 48, 58], green: [47, 158, 79], pink: [255, 143, 192], blue: [74, 163, 255], yellow: [255, 210, 63], brown: [90, 50, 32] };

// Pass and play runs its room as LOCAL (play/local.html): one phone, so the decorating takes turns.
const onePhone = (room) => room.code === 'LOCAL';
const here = (room, ctx) => ctx.connectedPlayers(room).map((p) => p.id);

// ---------- Themes ----------

// The round's theme: the host's own first (they wrote them for tonight), then the built-in ones,
// skipping any the room has had tonight. Once every one has been, the night starts over (but never
// with the last one again).
function nextTheme(room) {
  const g = room.game;
  const seen = (room.gingerbreadSeen ||= []);
  let fresh = g.deck.filter((t) => !seen.includes(t));
  if (!fresh.length) {
    const last = seen[seen.length - 1];
    seen.splice(0, seen.length, ...seen.filter((t) => !g.deck.includes(t)), last);
    fresh = g.deck.filter((t) => !seen.includes(t));
  }
  const theme = fresh[0] || pick(g.deck);
  seen.push(theme);
  return theme;
}

// ---------- Decorating ----------

// Who's still to send a cookie this round (in seat order: in pass and play the first is up).
const bakers = (room, ctx) => here(room, ctx).filter((id) => !room.game.drawings[id] && !room.game.blank.includes(id));

function startRound(room, ctx) {
  const g = room.game;
  g.round += 1;
  g.phase = 'decorate';
  g.theme = nextTheme(room);
  g.drawings = {};
  g.blank = []; // (pass and play) bakers whose clock ran out with nothing sent
  g.order = [];
  g.votes = {};
  g.result = null;
  g.give = {};
  ctx.setTimer(room, g.time * 1000, () => decorateTimeUp(room, ctx));
}

function decorateTimeUp(room, ctx) {
  const g = room.game;
  if (g.phase !== 'decorate') return;
  if (onePhone(room)) {
    // Their pad sends itself as the clock runs out; if it didn't (nothing on it), no cookie.
    const up = bakers(room, ctx)[0];
    if (up) g.blank.push(up);
    return bakedOne(room, ctx);
  }
  startJudging(room, ctx);
}

// A cookie's in (or a baker's out of time): judging once everyone's done; in pass and play the
// next baker gets the clock to themselves.
function bakedOne(room, ctx) {
  const g = room.game;
  if (!bakers(room, ctx).length) return startJudging(room, ctx);
  if (onePhone(room)) ctx.setTimer(room, g.time * 1000, () => decorateTimeUp(room, ctx));
}

// ---------- Judging ----------

// Who votes: everyone here with a cookie on the tray that isn't theirs.
const voters = (room, ctx) => here(room, ctx).filter((id) => room.game.order.some((c) => c !== id));

function startJudging(room, ctx) {
  const g = room.game;
  if (g.phase !== 'decorate') return;
  ctx.clearTimer(room);
  // On the tray in a random order, no names, until the reveal.
  g.order = shuffle(Object.keys(g.drawings));
  g.drawingKey = drawing.newKey();
  g.votes = {};
  g.phase = 'judge';
  if (g.order.length < 2 || !voters(room, ctx).length) return reveal(room, ctx);
  if (!onePhone(room)) ctx.setTimer(room, VOTE_MS, () => reveal(room, ctx));
}

function reveal(room, ctx) {
  const g = room.game;
  if (g.phase !== 'judge') return;
  ctx.clearTimer(room);
  const counts = Object.fromEntries(g.order.map((id) => [id, 0]));
  for (const [voter, target] of Object.entries(g.votes)) if (target in counts && target !== voter) counts[target] += 1;
  const values = Object.values(counts);
  const top = Math.max(0, ...values);
  const bottom = Math.min(...values);
  // One cookie (or none) is no contest. Otherwise fewest votes drink (all of them on a tie for
  // fewest; everyone, if it's all square, and then nobody's won); most votes hand out the same.
  const contest = g.order.length >= 2;
  const tied = contest && top === bottom;
  const losers = contest ? g.order.filter((id) => counts[id] === bottom) : [];
  const winners = contest && !tied ? g.order.filter((id) => counts[id] === top) : [];
  const blank = here(room, ctx).filter((id) => !g.drawings[id]);
  for (const id of losers) ctx.drink(room, id, g.sips, tied ? 'all square on the tray' : 'fewest votes for their cookie');
  for (const id of blank) ctx.drink(room, id, g.sips, 'no cookie');
  for (const [id, n] of Object.entries(counts)) {
    g.points[id] = (g.points[id] || 0) + n;
    // Each baker's best cookie, for the champion's screen.
    if (!g.best[id] || n > g.best[id].votes) g.best[id] = { votes: n, round: g.round, theme: g.theme, image: g.drawings[id] };
  }
  g.result = { counts, losers, winners, blank, tied };
  if (winners.length) {
    ctx.log(room, `🍪 ${winners.map((id) => ctx.name(room, id)).join(' & ')} baked the best cookie`);
    ctx.highlight(room, 'gingerbreadBest', winners[0], top, `${ctx.name(room, winners[0])}’s cookie got ${top} vote${top === 1 ? '' : 's'} at Gingerbread Judge`);
  }
  // The winners hand out their sips, on the clock (none in pass and play).
  g.give = Object.fromEntries(winners.filter((id) => isActive(room, id)).map((id) => [id, true]));
  g.phase = 'reveal';
  giveClock(room, ctx);
}

// ---------- Handing out ----------

const giveReason = 'baked the best cookie';
const owing = (room) => Object.keys(room.game.give || {}).filter((id) => isActive(room, id));

function giveClock(room, ctx) {
  const g = room.game;
  if (!owing(room).length) return;
  const round = g.round;
  giving.clock(room, ctx, () => g.phase === 'reveal' && g.round === round && autoGive(room, ctx));
}

// Time's up (or the host won't wait): what's still owed goes out at random.
function autoGive(room, ctx, skipped = false) {
  const g = room.game;
  ctx.clearTimer(room);
  for (const id of owing(room)) giving.auto(room, ctx, id, g.sips, giveReason, { skipped });
  g.give = {};
}

// ---------- The end ----------

function finish(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.phase = 'over';
  const ids = Object.keys(g.best);
  const top = Math.max(0, ...ids.map((id) => g.points[id] || 0));
  g.champions = top > 0 ? ids.filter((id) => (g.points[id] || 0) === top) : [];
  g.winnerId = g.champions.length === 1 ? g.champions[0] : null;
  // Everyone's best cookie, the champion's first.
  g.bestOrder = ids.sort((a, b) => (g.points[b] || 0) - (g.points[a] || 0) || g.best[b].votes - g.best[a].votes);
  g.bestKey = drawing.newKey();
  if (g.champions.length) ctx.log(room, `👑 ${g.champions.map((id) => ctx.name(room, id)).join(' & ')}: Bake-off champion${g.champions.length > 1 ? 's' : ''}`);
}

// ---------- A bot's cookie: icing on a see-through PNG, made by hand ----------

const SIZE = 200; // pixels (the pad's 400, halved)
const PALETTE = [[0, 0, 0], ...Object.values(ICING)];
const INK = Object.fromEntries(Object.keys(ICING).map((k, i) => [k, i + 1]));

function botCookie(skill) {
  const px = new Uint8Array(SIZE * SIZE);
  const wob = (1 - skill) * 10; // how shaky its piping hand is (in the pad's 400 units)
  const j = () => (Math.random() - 0.5) * wob;
  // Everything in the pad's units (0 to 400), halved onto the PNG.
  const disc = (x, y, r, c) => {
    const [cx, cy, rr] = [x / 2, y / 2, Math.max(0.6, r / 2)];
    for (let yy = Math.floor(cy - rr); yy <= Math.ceil(cy + rr); yy++) {
      for (let xx = Math.floor(cx - rr); xx <= Math.ceil(cx + rr); xx++) {
        if (xx >= 0 && yy >= 0 && xx < SIZE && yy < SIZE && (xx - cx) ** 2 + (yy - cy) ** 2 <= rr * rr) px[yy * SIZE + xx] = c;
      }
    }
  };
  const line = (x0, y0, x1, y1, w, c) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2) + 1;
    for (let i = 0; i <= n; i++) disc(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, w / 2, c);
  };
  const path = (pts, w, c) => pts.slice(1).forEach((p, i) => line(pts[i][0], pts[i][1], p[0], p[1], w, c));
  const zigzag = (x, y, dx, dy, len, c) => {
    // Icing squiggle across a wrist or ankle: (dx, dy) runs along it.
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const t = k / 6 - 0.5;
      const off = (k % 2 ? 7 : -7);
      pts.push([x + dx * t * len - dy * off + j(), y + dy * t * len + dx * off + j()]);
    }
    path(pts, 5, c);
  };
  const colours = ['red', 'green', 'pink', 'blue', 'yellow'];
  const neat = Math.random() < 0.35 + skill * 0.6;

  // The face: eyes, a smile (or not).
  const eye = Math.random() < 0.5 ? INK.brown : INK.white;
  disc(181 + j(), 92 + j(), 6, eye);
  disc(219 + j(), 92 + j(), 6, eye);
  const smile = [];
  const frown = Math.random() < 0.2;
  for (let a = 20; a <= 160; a += 20) smile.push([200 + 22 * Math.cos((a * Math.PI) / 180) + j(), (frown ? 128 : 104) + (frown ? -1 : 1) * 16 * Math.sin((a * Math.PI) / 180) + j()]);
  path(smile, 5, INK.white);
  // Gumdrop buttons down the front.
  for (const y of [170, 202, 234]) disc(200 + j(), y + j(), 10, INK[pick(colours)]);
  // Icing cuffs on the wrists and ankles.
  if (neat) {
    zigzag(118, 222, 0.37, 0.93, 40, INK.white);
    zigzag(282, 222, -0.37, 0.93, 40, INK.white);
    zigzag(160, 318, 0.85, 0.53, 44, INK.white);
    zigzag(240, 318, -0.85, 0.53, 44, INK.white);
  }
  // Something to say it's for the theme: a hat, a bow tie, glasses, a moustache, a scarf.
  const extras = shuffle(['hat', 'bow', 'glasses', 'tache', 'scarf']).slice(0, 1 + (Math.random() < skill ? 1 : 0));
  for (const e of extras) {
    if (e === 'hat') {
      for (let y = 30; y < 62; y += 3) line(200 - (y - 30) * 1.1, y, 200 + (y - 30) * 1.1, y, 4, INK.red);
      line(160, 62, 240, 62, 9, INK.white);
      disc(200, 28, 8, INK.white);
    } else if (e === 'bow') {
      path([[200, 150], [180, 140], [180, 162], [200, 150], [220, 140], [220, 162], [200, 150]], 6, INK.red);
    } else if (e === 'glasses') {
      for (const x of [181, 219]) for (let a = 0; a < 360; a += 15) disc(x + 13 * Math.cos((a * Math.PI) / 180), 92 + 13 * Math.sin((a * Math.PI) / 180), 2.5, INK.brown);
      line(194, 92, 206, 92, 4, INK.brown);
    } else if (e === 'tache') {
      path([[178, 112], [190, 106], [200, 110], [210, 106], [222, 112]], 7, INK.brown);
    } else if (e === 'scarf') {
      line(162, 148, 238, 148, 10, INK.green);
      line(222, 150, 230, 185, 10, INK.green);
    }
  }
  // A shaky baker adds a scribble or two.
  if (!neat || Math.random() > skill) {
    for (let s = 0; s < 1 + Math.floor(Math.random() * 2); s++) {
      let [x, y] = [140 + Math.random() * 120, 120 + Math.random() * 160];
      const c = INK[pick([...colours, 'white'])];
      for (let k = 0; k < 4; k++) {
        const [nx, ny] = [x + (Math.random() - 0.5) * 60, y + (Math.random() - 0.5) * 60];
        line(x, y, nx, ny, 5, c);
        [x, y] = [nx, ny];
      }
    }
  }
  const rows = Array.from({ length: SIZE }, (_, y) => px.subarray(y * SIZE, (y + 1) * SIZE));
  return drawing.png({ width: SIZE, height: SIZE, bitDepth: 8, colorType: 3, rows, palette: PALETTE, alpha: [0] });
}

// ---------- Module ----------

module.exports = {
  id: 'gingerbreadJudge',
  name: 'Gingerbread Judge',
  description: 'Ice a gingerbread person to the theme; the worst-voted cookie drinks',
  rules: [
    'Everyone ices the same gingerbread person to the round’s theme, against the clock.',
    'Vote for your favourite cookie (not your own).',
    'Fewest votes drink; the best cookie hands out the same.',
    'Most votes after the last round: Bake-off champion.',
  ],
  minPlayers: 3,
  order: 1.2, // next to Big Tom
  options: [
    { id: 'rounds', label: 'Rounds', default: 3, choices: [3, 5].map((n) => ({ value: n, label: `${n}` })) },
    { id: 'time', label: 'Time to decorate', default: 90, choices: [{ value: 60, label: '60s' }, { value: 90, label: '90s' }, { value: 120, label: '2 min' }] },
    { id: 'sips', label: 'Sips', default: 3, choices: [2, 3, 5].map((n) => ({ value: n, label: `${n}` })) },
  ],
  custom: [
    { id: 'themes', kind: 'list', label: 'Your themes', hint: 'One per line, e.g. “Our host after the karaoke”. Yours come up first.', maxItems: 100, maxLen: 90 },
  ],

  start(room, ctx, options = {}) {
    const o = optionValues(module.exports.options, options);
    const own = shuffle(options.custom?.themes || []);
    Object.assign(room.game, {
      rounds: o.rounds,
      time: o.time,
      sips: o.sips,
      // The host's themes first, then the built-in ones.
      deck: [...own, ...shuffle(THEMES).filter((t) => !own.includes(t))],
      round: 0,
      points: {},
      best: {},
    });
    startRound(room, ctx);
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;

    if (action.type === 'cookie' && g.phase === 'decorate') {
      if (g.drawings[me] || g.blank.includes(me) || !drawing.isImage(action.image)) return;
      g.drawings[me] = action.image;
      bakedOne(room, ctx);
    } else if (action.type === 'vote' && g.phase === 'judge') {
      const target = g.order[Number(action.i)];
      if (!target || target === me || !voters(room, ctx).includes(me)) return;
      g.votes[me] = target; // (changeable until the last vote's in)
      if (voters(room, ctx).every((id) => g.votes[id])) reveal(room, ctx);
    } else if (action.type === 'give' && g.phase === 'reveal' && g.give[me]) {
      if (!giving.give(room, ctx, me, action, g.sips, giveReason)) return;
      delete g.give[me];
      if (!owing(room).length) ctx.clearTimer(room);
    } else if (action.type === 'skipGive' && g.phase === 'reveal' && host) {
      autoGive(room, ctx, true);
    } else if (action.type === 'moveOn' && host) {
      if (g.phase === 'decorate' && !onePhone(room)) {
        // Anyone still icing gets a last couple of seconds: their pad sends what's on it as the
        // clock runs out, so no cookie is lost.
        if (!bakers(room, ctx).length) startJudging(room, ctx);
        else if (!(room.deadline && room.deadline - Date.now() <= DRAW_GRACE)) ctx.setTimer(room, DRAW_GRACE, () => startJudging(room, ctx));
      } else if (g.phase === 'judge') reveal(room, ctx);
    } else if (action.type === 'next' && g.phase === 'reveal' && host) {
      if (owing(room).length) autoGive(room, ctx, true);
      if (g.round < g.rounds) startRound(room, ctx);
      else finish(room, ctx);
    }
  },

  bot(room, me, ctx, skill) {
    const g = room.game;
    if (g.phase === 'decorate' && bakers(room, ctx).includes(me.id)) {
      // In pass and play only the baker who's up decorates.
      if (onePhone(room) && bakers(room, ctx)[0] !== me.id) return null;
      return { type: 'cookie', image: botCookie(skill), delay: 6000 + Math.random() * 8000 };
    }
    if (g.phase === 'judge' && !g.votes[me.id] && voters(room, ctx).includes(me.id)) {
      // A picture can't be judged from here: any cookie but its own.
      const others = g.order.map((id, i) => ({ id, i })).filter(({ id }) => id !== me.id);
      return { type: 'vote', i: pick(others).i, delay: 2500 + Math.random() * 4000 };
    }
    if (g.phase === 'reveal' && g.give[me.id] && isActive(room, me.id)) {
      const targetId = pickHuman(room, me.id);
      return targetId ? { type: 'give', targetId } : null;
    }
    if (g.phase === 'reveal' && room.hostId === me.id && !owing(room).length) return { type: 'next' };
    return null;
  },

  // Everyone still icing, or still to vote; the winners handing out; then the host, to move on.
  waitingOn(room) {
    const g = room.game;
    const ids = room.players.filter((p) => p.connected).map((p) => p.id);
    switch (g.phase) {
      case 'decorate': return ids.filter((id) => !g.drawings[id] && !g.blank.includes(id));
      case 'judge': return ids.filter((id) => g.order.some((c) => c !== id) && !g.votes[id]);
      case 'reveal': {
        const givers = owing(room);
        return givers.length ? givers : [room.hostId];
      }
      default: return [];
    }
  },

  // Nobody who has left holds anything up.
  check(room, ctx) {
    const g = room.game;
    if (g.phase === 'decorate' && here(room, ctx).length && !bakers(room, ctx).length) startJudging(room, ctx);
    else if (g.phase === 'judge' && voters(room, ctx).every((id) => g.votes[id])) reveal(room, ctx);
    else if (g.phase === 'reveal') {
      for (const id of Object.keys(g.give)) if (!isActive(room, id)) delete g.give[id];
      if (!owing(room).length && room.timer) ctx.clearTimer(room);
      else if (owing(room).length && !room.timer) giveClock(room, ctx); // (lost in a restart)
    }
  },

  // The cookie at `i` on the tray (judging and the reveal), or a baker's best (at the end), for
  // server.js /drawing/…; `key` is this tray's.
  drawing(room, key, i) {
    const g = room.game;
    if ((g.phase === 'judge' || g.phase === 'reveal') && key === g.drawingKey) return g.drawings[g.order[Number(i)]] || null;
    if (g.phase === 'over' && key === g.bestKey) return g.best[g.bestOrder[Number(i)]]?.image || null;
    return null;
  },

  view(room, player, ctx) {
    const g = room.game;
    const me = player.id;
    const shown = g.phase === 'judge' || g.phase === 'reveal';
    const revealed = g.phase === 'reveal';
    const r = g.result;
    return {
      round: g.round,
      rounds: g.rounds,
      time: g.time,
      sips: g.sips,
      theme: g.theme,
      points: g.points,
      onePhone: onePhone(room),
      // Decorating: who's sent theirs (or ran out of time), and whether I have.
      done: g.phase === 'decorate' ? here(room, ctx).filter((id) => g.drawings[id] || g.blank.includes(id)) : [],
      sent: !!g.drawings[me],
      timedOut: g.blank.includes(me),
      // The tray: no names (or votes) until the reveal.
      cookies: shown ? g.order.map((id, i) => ({
        i,
        image: drawing.src(room, g.drawingKey, i, g.drawings[id]),
        mine: id === me,
        by: revealed ? id : null,
        votes: revealed ? r.counts[id] : null,
      })) : [],
      myVote: g.phase === 'judge' && g.votes[me] ? g.order.indexOf(g.votes[me]) : null,
      canVote: g.phase === 'judge' && voters(room, ctx).includes(me),
      voted: g.phase === 'judge' ? Object.keys(g.votes).filter((id) => isActive(room, id)).length : 0,
      voters: g.phase === 'judge' ? voters(room, ctx).length : 0,
      result: revealed ? r : null,
      giving: revealed ? owing(room) : [],
      // The end: everyone's best cookie, the champion's first.
      champions: g.phase === 'over' ? g.champions : [],
      best: g.phase === 'over' ? g.bestOrder.map((id, i) => ({ id, image: drawing.src(room, g.bestKey, i, g.best[id].image), votes: g.best[id].votes, theme: g.best[id].theme, round: g.best[id].round })) : [],
    };
  },

  THEMES,
  __botCookie: botCookie, // (for the tests)
};
