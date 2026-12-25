// Sleigh Race: reindeer-drawn sleighs race across the night sky over a snowy village. It's points
// only (Sleigh Race is in the (Not) Bool menu, nothing to drink): a championship over a few races,
// each scoring by finishing place, and the most points at the end is the champion.
//
// Every player has a sleigh of their own, in their colour, for the whole game (six at most; with
// fewer players the spare sleighs fly themselves as rivals). Riding (on by default), you urge your
// reindeer on by tapping: every tap adds a little speed, and left alone they ease back below
// cruising pace. There's no top speed, but each gain past ×2 is worth exponentially less
// (lib/race.js, the jockey rule from Horse Race). Each race scores 10, 7, 5, 3, 2, 1 by place
// (over the whole field, rivals included; as in Track Racing), plus a point for every present
// dropped down a chimney.
//
// With riding off (and always in pass and play, where one phone can't have six riders tapping),
// every sleigh flies itself, and before each race everyone predicts the winning sleigh instead: 5
// points if it wins, 2 if it comes second. Anyone without a sleigh (a seventh player) predicts too.
//
// Along the route are glowing chimneys, at the same spots for every sleigh. Tap Drop while your
// sleigh is over one to drop a present down it for a short burst of speed; drop anywhere else (or
// on a chimney you've already done) and the sleigh stalls for a moment. Now and then a wind gust
// pushes the whole field forward or back (the same distance for everyone), and a frosty patch
// slows one sleigh for a few seconds. All of it is decided here, on the server.

const race = require('../lib/race');
const { pick } = require('../lib/random');
const { isActive } = require('../lib/turns');
const { optionValues } = require('../lib/options');

const SLEIGHS = [
  { id: '1', name: 'The Holly Jolly', color: '#d8343f', coat: 'brown' },
  { id: '2', name: 'Tinsel Express', color: '#2f9e5b', coat: 'tan' },
  { id: '3', name: 'Jingle Jet', color: '#e8b84a', coat: 'dark' },
  { id: '4', name: 'Mistletoe Mile', color: '#3d7cff', coat: 'grey' },
  { id: '5', name: 'The Eggnog Rocket', color: '#9b5cff', coat: 'brown' },
  { id: '6', name: 'Frostbite Flyer', color: '#f2f2f2', coat: 'tan', glow: true }, // a glowing nose up front
];
const IDS = SLEIGHS.map((s) => s.id);
const sleighName = (g, id) => g.sleighs.find((s) => s.id === id)?.name ?? '?';

// The race runs in ticks. Distance is in "legs" of the route (the Route option is how many);
// speeds in legs a second: a leg takes about 22 seconds at cruising pace.
const TICK_MS = 300;
const DT = TICK_MS / 1000;
const PACE = { normal: 1 / 22, fast: 1 / 14 };
const FORM = 0.04; // each sleigh flies up to 4% faster or slower than the pace this race
const RESPONSE = 0.35; // how quickly a sleigh's speed moves toward what it's aiming for each tick
const WOBBLE = 0.04; // random wobble in speed each tick, as a share of the pace

// Riders: each tap adds TAP to the sleigh's speed multiplier (less and less past ×2), and every
// tick the multiplier eases a share of the way back down to REST. Tapping about five times a
// second holds ×1.5; flat out (TAP_GAP_MS apart) about ×2.2. An idle rider drifts down to ×0.85.
const TAP = 0.045;
const REST = 0.85;
const EASE = 0.1;
const TAP_GAP_MS = 90;
const tapAfter = (mult) => race.softBoost(mult, TAP);

// Sleighs that fly themselves: a steady ×1.4, with now and then a burst or a lull, like Horse
// Race's horses.
const AUTO = 1.4;
const SURGE_CHANCE = 0.04;
const BURST = [1.15, 1.3];
const LULL = [0.8, 0.9];
const SURGE_TICKS = [4, 10];
const AUTO_DROP = 0.65; // how often a sleigh flying itself hits a chimney

// Chimneys: about five a leg, at the same spots for everyone. A drop counts within WINDOW (legs)
// of one; it's a burst of BOOST for BOOST_TICKS. A miss stalls the sleigh at STALL for STALL_TICKS.
const CHIMNEYS_PER_LEG = 5;
const WINDOW = 0.024;
const BOOST = 1.5;
const BOOST_TICKS = 5;
const STALL = 0.55;
const STALL_TICKS = 3;
const DROP_GAP_MS = 600; // no spamming the Drop button

// Wind and frost. A gust pushes every sleigh the same distance (GUST × the pace each tick) forward
// or back for a few seconds; a frosty patch slows one sleigh to FROST. Each waits a while after the
// last one, and none come in the first few seconds.
const GUST = 0.4;
const GUST_CHANCE = 0.03;
const GUST_TICKS = [6, 10];
const GUST_GAP = 25;
const FROST = 0.6;
const FROST_CHANCE = 0.025;
const FROST_TICKS = [6, 9];
const FROST_GAP = 20;
const CALM_START = 12;

// Chimney spots for a route this long: evenly spread, each nudged a little, none at the very start
// or right on the line.
function chimneys(length, rand = Math.random) {
  const n = Math.round(length * CHIMNEYS_PER_LEG);
  const first = 0.16;
  const gap = (length - 0.12 - first) / Math.max(1, n - 1);
  return Array.from({ length: n }, (_, i) => Math.round((first + i * gap + (rand() - 0.5) * gap * 0.4) * 1e4) / 1e4);
}


// Points for each place in a race (1st, 2nd…, over the whole field: Track Racing's), a point for
// every present a rider drops down a chimney, and for a prediction: its winner, or second place.
const POINTS = [10, 7, 5, 3, 2, 1];
const DROP_BONUS = 1;
const PREDICT = [5, 2];
const MAX_SLEIGHS = IDS.length;
const HUMAN_WAIT_MS = 12000; // a bot host gives the people on the grid this long before it starts

// Who flies which sleigh: the first six players in seat order, one each, for the whole game (a
// sleigh nobody has flies itself as a rival). Anyone who's left the room gives theirs up.
function assignSleighs(room) {
  const g = room.game;
  const owners = g.order.filter((id) => room.players.some((p) => p.id === id)).slice(0, MAX_SLEIGHS);
  g.owner = Object.fromEntries(IDS.map((id, i) => [id, owners[i] || null]));
}
const sleighOf = (g, pid) => IDS.find((id) => g.owner[id] === pid) || null;
const ownerName = (room, ctx, id) => (room.game.owner[id] ? ctx.name(room, room.game.owner[id]) : null);
const label = (room, ctx, id) => {
  const who = ownerName(room, ctx, id);
  return who ? `${sleighName(room.game, id)} (${who})` : sleighName(room.game, id);
};

// Riding: everyone with a sleigh rides it. Otherwise (riding off, pass and play) the sleighs fly
// themselves and everyone predicts the winner; anyone without a sleigh always predicts.
const predicts = (g, pid) => !g.jockey || !sleighOf(g, pid);
const predictors = (room) => room.players.filter((p) => p.connected && predicts(room.game, p.id));

function newRace(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.race += 1;
  assignSleighs(room);
  g.progress = Object.fromEntries(IDS.map((id) => [id, 0])); // in legs
  g.vel = Object.fromEntries(IDS.map((id) => [id, 0])); // legs a second: everyone starts still
  g.form = Object.fromEntries(IDS.map((id) => [id, 1 + (Math.random() * 2 - 1) * FORM]));
  g.mult = Object.fromEntries(IDS.map((id) => [id, 1]));
  g.surge = Object.fromEntries(IDS.map((id) => [id, { factor: 1, left: 0 }]));
  g.boost = Object.fromEntries(IDS.map((id) => [id, { factor: 1, left: 0 }])); // a present's burst, or a stall
  g.chimneys = g.drops ? chimneys(g.length) : [];
  g.dropped = Object.fromEntries(IDS.map((id) => [id, []])); // chimneys each sleigh has done (by index)
  g.hits = Object.fromEntries(IDS.map((id) => [id, 0])); // presents each sleigh got down a chimney
  g.lastDrop = null; // the latest drop, for the screens: { id, chimney, hit, n }
  g.dropCount = 0;
  g.gust = { dir: 0, left: 0, last: 0 };
  g.frost = { id: null, left: 0, last: 0 };
  g.lastTap = {};
  g.lastDropAt = {};
  g.ticks = 0;
  g.predictions = {}; // player -> the sleigh they say will win
  g.winner = null; // this race's winning sleigh
  g.result = null;
  g.gridAt = Date.now();
  g.phase = 'grid';
}

// Who's steering each sleigh: its owner when riding (and still here), else nobody: it flies itself.
const riderOf = (room, id) => {
  const pid = room.game.jockey ? room.game.owner[id] : null;
  return pid && isActive(room, pid) ? pid : null;
};

// The chimney a sleigh at `at` is over, if any it hasn't done yet: its index, or -1.
function chimneyUnder(g, id, at) {
  return g.chimneys.findIndex((c, i) => Math.abs(at - c) <= WINDOW && !g.dropped[id].includes(i));
}

// A present goes down (or misses). `i` is the chimney's index, or -1 for none.
function drop(room, ctx, id, i) {
  const g = room.game;
  const hit = i >= 0;
  if (hit) { g.dropped[id].push(i); g.hits[id] += 1; }
  g.boost[id] = hit ? { factor: BOOST, left: BOOST_TICKS } : { factor: STALL, left: STALL_TICKS };
  g.dropCount += 1;
  g.lastDrop = { id, chimney: i, hit, n: g.dropCount };
}

function tick(room, ctx, rand = Math.random) {
  const g = room.game;
  if (g.phase !== 'race') return;
  g.ticks += 1;
  const pace = PACE[g.speed];
  const between = ([lo, hi]) => lo + rand() * (hi - lo);

  // The weather: a gust for everyone, a frosty patch for one.
  if (g.weather) {
    if (g.gust.left) g.gust.left -= 1;
    else if (g.ticks > CALM_START && g.ticks - g.gust.last > GUST_GAP && rand() < GUST_CHANCE) {
      g.gust = { dir: rand() < 0.5 ? 1 : -1, left: Math.round(between(GUST_TICKS)), last: g.ticks };
      ctx.log(room, g.gust.dir > 0 ? '💨 A tailwind! The whole field is blown forward.' : '🌬️ A headwind! The whole field is pushed back.');
    }
    if (g.frost.left) g.frost.left -= 1;
    else if (g.ticks > CALM_START && g.ticks - g.frost.last > FROST_GAP && rand() < FROST_CHANCE) {
      const id = IDS[Math.floor(rand() * IDS.length)];
      g.frost = { id, left: Math.round(between(FROST_TICKS)), last: g.ticks };
      ctx.log(room, `🧊 ${sleighName(g, id)} hits a frosty patch!`);
    }
    if (!g.frost.left) g.frost.id = null;
  }

  for (const id of IDS) {
    const rider = riderOf(room, id);
    let aim = pace * g.form[id];
    if (rider) {
      // Left alone, the reindeer ease back toward REST.
      g.mult[id] = Math.round((g.mult[id] + (REST - g.mult[id]) * EASE) * 1e6) / 1e6;
      aim *= g.mult[id];
    } else {
      // Flying itself: a steady pace, the odd burst or lull, and a go at each chimney it passes.
      const s = g.surge[id];
      if (!s.left && rand() < SURGE_CHANCE) {
        s.factor = rand() < 0.55 ? between(BURST) : between(LULL);
        s.left = Math.round(between(SURGE_TICKS));
      }
      g.mult[id] = AUTO;
      aim *= AUTO * (s.left ? s.factor : 1);
      if (s.left) s.left -= 1;
      const i = chimneyUnder(g, id, g.progress[id]);
      if (i >= 0 && g.progress[id] >= g.chimneys[i]) {
        if (rand() < AUTO_DROP) drop(room, ctx, id, i);
        else g.dropped[id].push(i); // flown past: it doesn't try again
      }
    }
    const b = g.boost[id];
    if (b.left) { aim *= b.factor; b.left -= 1; }
    if (g.frost.left && g.frost.id === id) aim *= FROST;
    const wobble = (rand() * 2 - 1) * WOBBLE * pace;
    g.vel[id] = Math.max(pace * 0.2, g.vel[id] + (aim - g.vel[id]) * RESPONSE + wobble);
    // A gust pushes everyone the same distance (never backwards past a standstill).
    const push = g.gust.left ? g.gust.dir * GUST * pace : 0;
    g.progress[id] += Math.max(0, g.vel[id] + push) * DT;
  }


  const done = IDS.filter((id) => g.progress[id] >= g.length);
  if (done.length) {
    finish(room, ctx);
    return;
  }
  ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
}

// The championship table, best first: points, then race wins, then the last race's order.
function table(g) {
  const last = g.lastOrder || [];
  const at = (id) => (last.includes(id) ? last.indexOf(id) : last.length);
  return Object.keys(g.points).sort((a, b) => g.points[b] - g.points[a] || (g.wins[b] || 0) - (g.wins[a] || 0) || at(a) - at(b));
}

// Over the line: the order is how far each sleigh got (a photo finish goes to whoever got
// furthest). Points by place and for chimneys to the riders, and for predictions.
function finish(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  const order = IDS.slice().sort((a, b) => g.progress[b] - g.progress[a]);
  const winner = order[0];
  g.winner = winner;
  const scored = {}; // player -> points this race
  const add = (pid, n) => { if (pid && n) scored[pid] = (scored[pid] || 0) + n; };
  g.result = order.map((id, i) => {
    const owner = g.owner[id];
    const place = g.jockey && owner ? POINTS[i] || 0 : 0;
    const bonus = g.jockey && owner ? g.hits[id] * DROP_BONUS : 0;
    add(owner, place + bonus);
    return { id, owner, place: i + 1, pts: place, bonus, hits: g.hits[id] };
  });
  g.predicted = {};
  for (const [pid, id] of Object.entries(g.predictions)) {
    const pts = PREDICT[order.indexOf(id)] || 0;
    g.predicted[pid] = pts;
    add(pid, pts);
  }
  for (const [pid, n] of Object.entries(scored)) g.points[pid] = (g.points[pid] || 0) + n;
  g.scored = scored;
  // The player who did best this race, for the table's tie-break.
  g.lastOrder = Object.keys(g.points).sort((a, b) => (scored[b] || 0) - (scored[a] || 0));
  ctx.log(room, `🏆 ${label(room, ctx, winner)} wins race ${g.race}!`);
  if (g.owner[winner] && g.jockey) {
    const pid = g.owner[winner];
    g.wins[pid] = (g.wins[pid] || 0) + 1;
    ctx.highlight(room, 'sleighWin', pid, g.wins[pid], `🛷 ${ctx.name(room, pid)} won ${g.wins[pid]} sleigh race${g.wins[pid] === 1 ? '' : 's'}`);
  }
  const lines = Object.entries(scored).sort((a, b) => b[1] - a[1]).map(([pid, n]) => `${ctx.name(room, pid)} +${n}`);
  if (lines.length) ctx.log(room, `⭐ Race ${g.race} points: ${lines.join(', ')}`);
  // The last race of the championship: the champion is whoever has the most points.
  if (g.race >= g.races) {
    const top = table(g)[0];
    g.winnerId = top;
    g.phase = 'over';
    ctx.log(room, `🏆 ${ctx.name(room, top)} is the Sleigh Race champion, with ${g.points[top]} points!`);
    return;
  }
  g.phase = 'results';
}

module.exports = {
  id: 'sleighRace',
  name: 'Sleigh Race',
  description: '🛷 Fly your own reindeer sleigh over the rooftops: tap to fly, drop presents down chimneys, most points over the races wins.',
  rules: [
    'Everyone flies their own sleigh. Tap to urge your reindeer on: past ×2 every tap counts for less.',
    'Hit Drop over a glowing chimney for a burst and +1 point; miss and you stall.',
    'Gusts push everyone; frost slows one sleigh.',
    'Points each race: 10, 7, 5, 3, 2, 1 by place. The most points after the last race is the champion.',
    'Sleighs flying themselves: predict the winner for 5 points (2 if it comes second).',
  ],
  minPlayers: 2,
  order: 9.6, // next to Track Racing
  menu: 'notBool', // in the (Not) Bool Games menu: points only, nothing to drink
  SLEIGHS,
  options: [
    { id: 'races', label: 'Races', default: 3, choices: [1, 3, 5].map((n) => ({ value: n, label: `${n}` })) },
    { id: 'length', label: 'Route', default: 2, choices: [{ value: 1, label: 'Short' }, { value: 2, label: 'Medium' }, { value: 3, label: 'Long' }] },
    {
      id: 'jockey',
      label: 'Ride your sleigh (off: the sleighs fly themselves and you predict the winner)',
      default: true,
      choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }],
    },
    { id: 'drops', label: 'Chimney drops', default: true, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
    { id: 'weather', label: 'Wind and frost', default: true, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
    { id: 'speed', label: 'Race speed', default: 'normal', choices: [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }] },
  ],

  start(room, ctx, options = {}) {
    Object.assign(room.game, {
      order: room.players.map((p) => p.id),
      ...optionValues(module.exports.options, options), // races, length, jockey, drops, weather, speed
      sleighs: SLEIGHS.map((s) => ({ ...s })), // riders can rename theirs, for the whole game
      race: 0,
      points: Object.fromEntries(room.players.map((p) => [p.id, 0])), // the championship
      wins: {},
      winnerId: null,
      lastOrder: null,
      predicted: {},
      scored: {},
    });
    newRace(room, ctx);
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    const mine = sleighOf(g, me);
    const riding = g.phase === 'race' && g.jockey && mine;

    if (action.type === 'predict' && g.phase === 'grid' && predicts(g, me) && IDS.includes(action.sleigh)) {
      g.predictions[me] = action.sleigh;
    } else if (action.type === 'tap' && riding) {
      const now = Date.now();
      if (now - (g.lastTap[me] || 0) < TAP_GAP_MS) return 'quiet';
      g.lastTap[me] = now;
      g.mult[mine] = tapAfter(g.mult[mine]);
      return 'quiet'; // the next tick sends it
    } else if (action.type === 'drop' && riding && g.drops) {
      const now = Date.now();
      if (now - (g.lastDropAt[me] || 0) < DROP_GAP_MS) return undefined;
      g.lastDropAt[me] = now;
      const i = chimneyUnder(g, mine, g.progress[mine]);
      drop(room, ctx, mine, i);
    } else if (action.type === 'startRace' && g.phase === 'grid' && host) {
      g.phase = 'race';
      ctx.log(room, `🔔 Race ${g.race} of ${g.races} is off over the rooftops!`);
      ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
    } else if (action.type === 'style' && g.phase === 'grid' && mine) {
      // Rename your sleigh (names stay unique).
      const s = g.sleighs.find((x) => x.id === mine);
      const name = typeof action.name === 'string' ? action.name.replace(/\s+/g, ' ').trim().slice(0, 18) : '';
      if (name && !g.sleighs.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase())) s.name = name;
    } else if (action.type === 'nextRace' && g.phase === 'results' && host) {
      newRace(room, ctx);
    }
    return undefined;
  },

  bot(room, me, ctx, skill) {
    const g = room.game;
    const host = room.hostId === me.id;
    if (g.phase === 'grid') {
      // Predicting: any sleigh (nothing says which will win), or now and then its own.
      if (predicts(g, me.id) && !g.predictions[me.id]) {
        const own = sleighOf(g, me.id);
        return { type: 'predict', sleigh: own && Math.random() < 0.3 ? own : pick(IDS) };
      }
      if (!host || predictors(room).some((p) => !g.predictions[p.id])) return null;
      // (A bot host gives the people a while to look at their sleigh first, then goes.)
      const wait = ctx.connectedPlayers(room).some((p) => !p.bot) ? HUMAN_WAIT_MS - (Date.now() - (g.gridAt || 0)) : 0;
      return wait > 0 ? { type: '_wait', delay: wait } : { type: 'startRace' };
    }
    const mine = sleighOf(g, me.id);
    if (g.phase === 'race' && g.jockey && mine) {
      // Over a chimney: good riders drop nearly every time. Otherwise tap away, quicker the
      // better they are; a bad rider now and then drops on nothing.
      const now = Date.now();
      const canDrop = g.drops && now - (g.lastDropAt[me.id] || 0) >= DROP_GAP_MS;
      if (canDrop && chimneyUnder(g, mine, g.progress[mine]) >= 0 && Math.random() < 0.25 + 0.6 * skill) return { type: 'drop', delay: 60 };
      if (canDrop && Math.random() < (1 - skill) * 0.03) return { type: 'drop', delay: 80 };
      const rate = 3 + 7 * skill; // taps a second
      return { type: 'tap', delay: Math.max(TAP_GAP_MS, Math.round((1000 / rate) * (0.8 + Math.random() * 0.4))) };
    }
    if (g.phase === 'results' && host) return { type: 'nextRace' };
    return null;
  },

  // On the grid: whoever still has to predict, then the host. The race runs itself (riders tap
  // when they like); between races it's the host's move.
  waitingOn(room) {
    const g = room.game;
    if (g.phase === 'grid') {
      const yet = predictors(room).filter((p) => !g.predictions[p.id]).map((p) => p.id);
      return yet.length ? yet : [room.hostId];
    }
    if (g.phase === 'results') return [room.hostId];
    return [];
  },

  onJoin(room, player) {
    const g = room.game;
    if (!g.order.includes(player.id)) g.order.push(player.id);
    g.points[player.id] ??= 0;
    // Here before the race: a sleigh of their own, if there's one spare.
    if (g.phase === 'grid') assignSleighs(room);
  },

  view(room, player) {
    const g = room.game;
    return {
      race: g.race,
      races: g.races,
      length: g.length,
      speed: g.speed,
      tickMs: TICK_MS,
      jockey: g.jockey,
      drops: g.drops,
      weather: g.weather,
      sleighs: g.sleighs,
      owner: g.owner,
      mySleigh: sleighOf(g, player.id),
      predicts: predicts(g, player.id),
      predictions: g.predictions,
      myPrediction: g.predictions[player.id] || null,
      progress: g.progress,
      vel: g.vel,
      mult: g.mult,
      chimneys: g.chimneys,
      window: WINDOW,
      dropped: g.dropped,
      hits: g.hits,
      lastDrop: g.lastDrop,
      boost: g.boost,
      gust: g.gust.left ? g.gust.dir : 0,
      frost: g.frost.left ? g.frost.id : null,
      ticks: g.ticks,
      winner: g.winner,
      result: g.result,
      // The championship: everyone's points, best first, what each scored last race, and its
      // champion once it's over.
      points: g.points,
      table: table(g),
      wins: g.wins,
      scored: g.scored,
      predicted: g.predicted,
      pointsFor: POINTS,
      dropBonus: DROP_BONUS,
      predictFor: PREDICT,
      winnerId: g.winnerId,
    };
  },

  // For tests.
  tick,
  chimneys,
  tapAfter,
  table,
  TAP_GAP_MS,
  DROP_GAP_MS,
  BOOST,
  STALL,
  WINDOW,
  POINTS,
  DROP_BONUS,
  PREDICT,
};
