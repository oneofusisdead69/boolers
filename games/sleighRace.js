// Sleigh Race: six reindeer-drawn sleighs race across the night sky over a snowy village. Everyone
// bets sips on a sleigh, as in Horse Race (lib/betting.js): losers drink their bet, winners hand
// out theirs (or double), and whoever backed the sleigh that came in last of the backed ones can
// drink a little extra.
//
// Riders (on by default): each sleigh takes one rider, and taking a sleigh bets the least on it.
// Tapping urges your reindeer on: every tap adds a little speed, and left alone they ease back
// below cruising pace. There's no top speed, but each gain past ×2 is worth exponentially less
// (lib/race.js, the jockey rule from Horse Race). Sleighs nobody rides (and every sleigh with
// riders off, or in pass and play) fly themselves: a steady pace with the odd burst or lull.
//
// Along the route are glowing chimneys, at the same spots for every sleigh. Tap Drop while your
// sleigh is over one to drop a present down it for a short burst of speed; drop anywhere else (or
// on a chimney you've already done) and the sleigh stalls for a moment. Now and then a wind gust
// pushes the whole field forward or back (the same distance for everyone), and a frosty patch
// slows one sleigh for a few seconds. All of it is decided here, on the server.

const betting = require('../lib/betting');
const race = require('../lib/race');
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

function newRace(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.race += 1;
  g.progress = Object.fromEntries(IDS.map((id) => [id, 0])); // in legs
  g.vel = Object.fromEntries(IDS.map((id) => [id, 0])); // legs a second: everyone starts still
  g.form = Object.fromEntries(IDS.map((id) => [id, 1 + (Math.random() * 2 - 1) * FORM]));
  g.mult = Object.fromEntries(IDS.map((id) => [id, 1]));
  g.surge = Object.fromEntries(IDS.map((id) => [id, { factor: 1, left: 0 }]));
  g.boost = Object.fromEntries(IDS.map((id) => [id, { factor: 1, left: 0 }])); // a present's burst, or a stall
  g.chimneys = g.drops ? chimneys(g.length) : [];
  g.dropped = Object.fromEntries(IDS.map((id) => [id, []])); // chimneys each sleigh has done (by index)
  g.lastDrop = null; // the latest drop, for the screens: { id, chimney, hit, n }
  g.dropCount = 0;
  g.gust = { dir: 0, left: 0, last: 0 };
  g.frost = { id: null, left: 0, last: 0 };
  g.lastTap = {};
  g.lastDropAt = {};
  g.ticks = 0;
  g.lastPlaceId = null;
  betting.reset(g);
  g.phase = 'betting';
}

// Who's steering each sleigh: its rider in jockey mode, else nobody (it flies itself).
const riderOf = (g, id) => (g.jockey ? race.riderOf(g, id) : null);

// The chimney a sleigh at `at` is over, if any it hasn't done yet: its index, or -1.
function chimneyUnder(g, id, at) {
  return g.chimneys.findIndex((c, i) => Math.abs(at - c) <= WINDOW && !g.dropped[id].includes(i));
}

// A present goes down (or misses). `i` is the chimney's index, or -1 for none.
function drop(room, ctx, id, i) {
  const g = room.game;
  const hit = i >= 0;
  if (hit) g.dropped[id].push(i);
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
    const rider = riderOf(g, id);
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
    // A photo finish goes to whoever got furthest.
    const winner = done.reduce((a, b) => (g.progress[b] > g.progress[a] ? b : a));
    ctx.clearTimer(room);
    ctx.log(room, `🏆 ${sleighName(g, winner)} wins the race!`);
    betting.settle(room, ctx, winner, (id) => sleighName(g, id));
    lastPlace(room, ctx);
    return;
  }
  ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
}

// Last place: of the sleighs someone backed (at least two), whoever backed the one furthest behind
// drinks a little extra on top of their bet.
function lastPlace(room, ctx) {
  const g = room.game;
  const backed = IDS.filter((id) => Object.values(g.bets).some((b) => b.pick === id));
  if (!g.lastSips || backed.length < 2) return;
  const last = backed.reduce((a, b) => (g.progress[b] < g.progress[a] ? b : a));
  g.lastPlaceId = last;
  for (const [pid, b] of Object.entries(g.bets)) {
    if (b.pick !== last) continue;
    ctx.drink(room, pid, g.lastSips, `last place on ${sleighName(g, last)}`);
    g.drank[pid] = (g.drank[pid] || 0) + g.lastSips;
  }
}

module.exports = {
  id: 'sleighRace',
  name: 'Sleigh Race',
  description: 'Ride a reindeer sleigh over the rooftops: tap to fly, drop presents down chimneys, bet sips on the winner.',
  rules: [
    'Bet sips on a sleigh (riding one bets on it).',
    'Tap to urge your reindeer on: past ×2 every tap counts for less.',
    'Hit Drop over a glowing chimney for a burst; miss and you stall.',
    'Gusts push everyone; frost slows one sleigh.',
    'Losers drink their bet; winners hand out theirs. Last place drinks extra.',
  ],
  minPlayers: 2,
  order: 8.2, // next to Horse Race
  SLEIGHS,
  options: [
    { id: 'length', label: 'Route', default: 2, choices: [{ value: 1, label: 'Short' }, { value: 2, label: 'Medium' }, { value: 3, label: 'Long' }] },
    {
      id: 'jockey',
      label: 'Ride your sleigh: one rider per sleigh, tap to fly',
      default: true,
      choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }],
    },
    { id: 'drops', label: 'Chimney drops', default: true, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
    { id: 'weather', label: 'Wind and frost', default: true, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
    ...betting.options,
    { id: 'lastSips', label: 'Last place drinks extra', default: 1, choices: [{ value: 0, label: 'Off' }, { value: 1, label: '1 sip' }, { value: 2, label: '2 sips' }] },
    { id: 'speed', label: 'Race speed', default: 'normal', choices: [{ value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }] },
  ],

  start(room, ctx, options = {}) {
    Object.assign(room.game, {
      order: room.players.map((p) => p.id),
      ...optionValues(module.exports.options, options), // length, jockey, drops, weather, maxBet, multiplier, lastSips, speed
      sleighs: SLEIGHS.map((s) => ({ ...s })), // backers can rename theirs, for the whole game
      race: 0,
    });
    newRace(room, ctx);
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    const mine = g.bets[me]?.pick;
    const riding = g.phase === 'race' && g.jockey && mine;

    if (action.type === 'bet' && g.phase === 'betting') {
      race.placeBet(g, me, action.sleigh, action.sips, IDS);
    } else if (action.type === 'tap' && riding) {
      const now = Date.now();
      if (now - (g.lastTap[me] || 0) < TAP_GAP_MS) return 'quiet';
      g.lastTap[me] = now;
      g.mult[mine] = tapAfter(g.mult[mine]);
      return 'quiet'; // the next tick sends it
    } else if (action.type === 'drop' && riding && g.drops) {
      const now = Date.now();
      if (now - (g.lastDropAt[me] || 0) < DROP_GAP_MS) return;
      g.lastDropAt[me] = now;
      const i = chimneyUnder(g, mine, g.progress[mine]);
      drop(room, ctx, mine, i);
    } else if (action.type === 'startRace' && g.phase === 'betting' && host && Object.keys(g.bets).length) {
      g.phase = 'race';
      ctx.log(room, `🔔 Race ${g.race} is off over the rooftops!`);
      ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
    } else if (action.type === 'style' && g.phase === 'betting' && mine) {
      // Rename the sleigh you've backed (names stay unique).
      const s = g.sleighs.find((x) => x.id === mine);
      const name = typeof action.name === 'string' ? action.name.replace(/\s+/g, ' ').trim().slice(0, 18) : '';
      if (name && !g.sleighs.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase())) s.name = name;
    } else if (action.type === 'give') {
      betting.give(room, ctx, me, action, `${sleighName(g, g.winner)} won`);
    } else if (action.type === 'skipGive' && host) {
      betting.skip(room, ctx);
    } else if (action.type === 'nextRace' && (g.phase === 'results' || g.phase === 'payout') && host) {
      newRace(room, ctx);
    }
    return undefined;
  },

  bot(room, me, ctx, skill) {
    const g = room.game;
    if (g.phase === 'betting') return race.botBet(room, me, ctx, skill, IDS, 'sleigh');
    const mine = g.bets[me.id]?.pick;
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
    if (g.phase === 'payout' && g.payout[me.id] && !g.payout[me.id].done) {
      const alloc = betting.botAlloc(room, me.id, g.payout[me.id].total);
      return alloc && { type: 'give', alloc };
    }
    if (g.phase === 'results' && room.hostId === me.id) return { type: 'nextRace' };
    return null;
  },

  check(room) {
    betting.checkPayout(room);
  },

  // Betting and payout as in lib/betting.js. The race runs itself: riders tap when they like.
  waitingOn(room) {
    const g = room.game;
    if (g.phase === 'race') return [];
    return betting.waitingOn(room, { full: race.full(g, IDS) });
  },

  onJoin(room, player) {
    room.game.order.push(player.id);
  },

  view(room, player) {
    const g = room.game;
    return {
      ...betting.view(g, player.id),
      race: g.race,
      length: g.length,
      speed: g.speed,
      tickMs: TICK_MS,
      jockey: g.jockey,
      drops: g.drops,
      weather: g.weather,
      lastSips: g.lastSips,
      sleighs: g.sleighs,
      progress: g.progress,
      vel: g.vel,
      mult: g.mult,
      chimneys: g.chimneys,
      window: WINDOW,
      dropped: g.dropped,
      lastDrop: g.lastDrop,
      boost: g.boost,
      gust: g.gust.left ? g.gust.dir : 0,
      frost: g.frost.left ? g.frost.id : null,
      ticks: g.ticks,
      lastPlaceId: g.lastPlaceId,
    };
  },

  tick,
  chimneys,
  tapAfter,
  TAP_GAP_MS,
  DROP_GAP_MS,
  BOOST,
  STALL,
  WINDOW,
};
