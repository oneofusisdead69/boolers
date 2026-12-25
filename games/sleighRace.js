// Sleigh Race: a tap-to-fly obstacle course over the snowy village at night. Everyone flies
// their own reindeer sleigh (in their colour) through the same course, scrolling right to left:
// tap to lift, gravity pulls you down. Chimneys and rooftops rise from below, icicles and storm
// clouds hang from above, and touching one (or the rooftops, or the top of the sky) is a crash:
// out for the round. It gets harder the further it goes: faster, narrower gaps, obstacles closer
// together. Last sleigh flying wins the round. Points only (Sleigh Race is in the (Not) Bool menu,
// nothing to drink): 10, 7, 5, 3, 2, 1 by how long you lasted, over a few rounds; the most points
// at the end is the champion.
//
// The flying happens on each phone, not here: lag would make it unplayable. The course is the
// server's (made from a seed, sent in the view, the same for everyone), and how far along it a
// sleigh is depends only on time since the start (distanceAt), so every phone and the TV agree
// where everyone is. Phones send their height a few times a second (`fly`, never broadcast) and a
// `crash` with how far they got; the server relays the heights to every screen (ctx.signal
// 'cars', each tick) and decides the order sleighs went out in. A crash can't claim to be further
// along than the time allows (a phone that says so is held to what it could have flown), and a
// phone that goes quiet (gone, or locked) has crashed where it was last seen.
//
// Bots fly here: each one is due to crash into an obstacle at a distance drawn from its skill (the
// better, the later), steering for the gaps till then so the TV shows them flying, and sends its
// crash (bot()) when it gets there, as a phone would.
//
// Each sleigh's look (style, paint, trim, reindeer coat, team, a reindeer extra, cargo) is its
// flier's pick (see Sleighs below): purely for show, the same hitbox whatever it looks like.
//
// "Take turns" (and always in pass and play, on one phone): one sleigh at a time flies the same
// course, and the furthest flight wins the round, with the same points by rank.

const { optionValues } = require('../lib/options');
const { isActive } = require('../lib/turns');
const { LEVELS } = require('../lib/bots');
const { COLORS } = require('../lib/looks');

// ---------- The course ----------
// The world is 1 high: 0 is the top of the sky, GROUND the rooftops. Distance is in the same
// units (screens show it ×10, in metres).
const GROUND = 0.9;
const START_Y = 0.42;
const GRAVITY = 2.4; // units/s²
const FLAP = -0.72; // a tap sets the climb to this
const MAX_FALL = 1.3;
const HIT = { w: 0.05, h: 0.022 }; // half the sleigh's hitbox, round where it's drawn
const WIDTH = 0.12; // every obstacle's width
const FIRST = 1.5; // where the first obstacle is
const END = 150; // where the course stops (nobody gets there: it's unflyable long before)

// Speed creeps up with distance, to a top speed: v = V0 + ACCEL·x, so x(t) = V0/ACCEL·(e^(ACCEL·t) − 1).
const V0 = 0.38;
const ACCEL = 0.011;
const VMAX = 1.1;
const X_TOP = (VMAX - V0) / ACCEL; // where it reaches top speed
const T_TOP = Math.log(VMAX / V0) / ACCEL; // and when
const speedAt = (x) => Math.min(VMAX, V0 + ACCEL * x);
const distanceAt = (t) => (t <= 0 ? 0 : t < T_TOP ? (V0 / ACCEL) * (Math.exp(ACCEL * t) - 1) : X_TOP + (t - T_TOP) * VMAX);
// The time a distance is reached (distanceAt the other way round).
const timeAt = (x) => (x < X_TOP ? Math.log(1 + (x * ACCEL) / V0) / ACCEL : T_TOP + (x - X_TOP) / VMAX);
// The gaps narrow and the obstacles close up, to their tightest by about x = 35 (a minute in).
const gapAt = (x) => Math.max(0.19, 0.4 - 0.006 * x);
const spacingAt = (x) => Math.max(0.55, 1 - 0.012 * x);
const MAX_SHIFT = 0.26; // how far one gap's middle can be from the last one's
const EDGE = 0.06; // gaps keep this far from the top of the sky and the rooftops

// A seeded random number generator (mulberry32): the same course from the same seed.
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The obstacles, in order: [x, top, gap, kind]. Above the gap (0 to top) hangs something (kind & 1:
// a storm cloud, else icicles); below it (top + gap down to the rooftops) rises something (kind &
// 2: a house, else a chimney).
const r3 = (n) => Math.round(n * 1000) / 1000;
function course(seed) {
  const rand = seeded(seed);
  const out = [];
  let mid = 0.45;
  for (let x = FIRST; x < END; x += spacingAt(x) * (0.9 + rand() * 0.2)) {
    const gap = gapAt(x);
    const lo = EDGE + gap / 2;
    const hi = GROUND - EDGE - gap / 2;
    mid = Math.min(hi, Math.max(lo, mid + (rand() * 2 - 1) * MAX_SHIFT));
    out.push([r3(x), r3(mid - gap / 2), r3(gap), Math.floor(rand() * 4)]);
  }
  return out;
}

// Whether a sleigh at (x, y) is touching anything: the top of the sky, the rooftops or an obstacle.
function crashed(obstacles, x, y) {
  if (y - HIT.h < 0 || y + HIT.h > GROUND) return true;
  for (const [ox, top, gap] of obstacles) {
    if (ox > x + HIT.w) break;
    if (ox + WIDTH < x - HIT.w) continue;
    if (y - HIT.h < top || y + HIT.h > top + gap) return true;
  }
  return false;
}

// ---------- Sleighs ----------
// What each sleigh looks like is up to its flier (a 🛷 panel on the phone before a round, or
// "Edit sleigh" after one), as Track Racing's garage: the sleigh's style, its paint (their own
// colour unless they pick another) and trim, the reindeer's coat, how many pull it, one extra on
// the reindeer and one thing riding in the sleigh. Purely for show: every sleigh has the same
// hitbox (HIT) and flies the same. Kept per player for the whole game, so it lasts round to round.
const STYLES = ['classic', 'toboggan', 'royal', 'rocket', 'bathtub'];
const PAINTS = [...COLORS, '#f4f4f4', '#26262b']; // the players' colours, and white and black
const TRIMS = ['#f1c75b', '#c9d1dc', '#b8202c', '#2f9e5b', '#f4f4f4', '#26262b', '#22c3e6', '#ff5cc8']; // gold, silver, red, green, white, black, ice, pink
const COATS = ['brown', 'chestnut', 'dark', 'arctic', 'golden'];
const TEAMS = [1, 2, 4];
const DEER = ['none', 'nose', 'bells', 'scarves', 'hats', 'wreath', 'lights'];
const CARGO = ['none', 'sack', 'tree', 'snowman', 'gifts', 'puppy'];
// paint null: the flier's own colour; trim null: gold.
const SLEIGH_LOOK = { style: 'classic', paint: null, trim: null, coat: 'brown', team: 2, deer: 'none', cargo: 'none' };

// A look as a phone sent it, cleaned: anything unknown falls back to the plain sleigh's (an old
// phone's saved choice still works if a style's been dropped since).
function sleighLook(a = {}) {
  const team = Number(a.team);
  return {
    style: STYLES.includes(a.style) ? a.style : SLEIGH_LOOK.style,
    paint: PAINTS.includes(a.paint) ? a.paint : null,
    trim: TRIMS.includes(a.trim) ? a.trim : null,
    coat: COATS.includes(a.coat) ? a.coat : SLEIGH_LOOK.coat,
    team: TEAMS.includes(team) ? team : SLEIGH_LOOK.team,
    deer: DEER.includes(a.deer) ? a.deer : SLEIGH_LOOK.deer,
    cargo: CARGO.includes(a.cargo) ? a.cargo : SLEIGH_LOOK.cargo,
  };
}
const pick = (list) => list[Math.floor(Math.random() * list.length)];
// A bot's sleigh: any old one.
const randomLook = () => sleighLook({
  style: pick(STYLES),
  paint: Math.random() < 0.5 ? null : pick(PAINTS),
  trim: Math.random() < 0.5 ? null : pick(TRIMS),
  coat: pick(COATS),
  team: pick(TEAMS),
  deer: pick(DEER),
  cargo: pick(CARGO),
});

// ---------- Rounds ----------
const TICK_MS = 100;
const COUNT_MS = 3000;
const SETTLE_MS = 400; // after the last-but-one crash, a moment for a crash on the same frame to come in
const TURN_END_MS = 1500; // taking turns: how long a crash shows before the next one's up
const TIE = 0.03; // crashes this close (about a frame apart) share a place
const SLACK_S = 0.75; // how far ahead of the clock a phone's crash may be (its clock, the network)
const QUIET_MS = 2500; // a phone not heard from in this long has crashed
const HUMAN_WAIT_MS = 10000; // a bot host gives the people this long before it starts a round
const POINTS = [10, 7, 5, 3, 2, 1];

const skillOf = (room, id) => LEVELS[room.players.find((p) => p.id === id)?.bot]?.skill ?? null;
const now = () => Date.now();
// Seconds since the start: by the clock, or by the ticks if they're somehow ahead (they never are
// on a server, where timers only ever run late; in a test, with no time passing, they keep it going).
const elapsed = (g) => Math.max((now() - g.startAt) / 1000, (g.ticks * TICK_MS) / 1000);
const alive = (g) => g.fliers.filter((id) => !(id in g.crash));

function newRound(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.round += 1;
  g.seed = Math.floor(Math.random() * 2 ** 31);
  g.obstacles = course(g.seed);
  g.fliers = [];
  g.crash = {}; // id -> how far they got
  g.y = {}; // id -> height, last heard
  g.x = {}; // id -> distance, last heard
  g.seen = {};
  g.botCrash = {};
  g.startAt = null;
  g.result = null;
  g.flown = []; // take turns: who's flown this round
  g.flier = g.mode === 'turns' ? nextFlier(room) : null;
  g.readyAt = now();
  g.phase = 'ready';
}

// Take turns: who flies next this round (in seat order), or null when everyone has.
function nextFlier(room) {
  const g = room.game;
  return g.order.find((id) => isActive(room, id) && !g.flown.includes(id)) || null;
}

// Off they go: a countdown, then the course starts scrolling for everyone at once.
function go(room, ctx) {
  const g = room.game;
  g.fliers = g.mode === 'turns' ? [g.flier] : room.players.filter((p) => p.connected).map((p) => p.id);
  g.startAt = now() + COUNT_MS;
  for (const id of g.fliers) {
    g.y[id] = START_Y;
    g.x[id] = 0;
    g.seen[id] = g.startAt;
    const skill = skillOf(room, id);
    if (skill != null) g.botCrash[id] = botCrashAt(g, skill);
  }
  g.ticks = 0;
  g.phase = 'countdown';
  ctx.setTimer(room, COUNT_MS, () => {
    g.phase = 'flying';
    ctx.log(room, g.mode === 'turns' ? `🛷 ${ctx.name(room, g.flier)} takes off!` : `🛷 Round ${g.round} of ${g.rounds}: off they fly!`);
    ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
  });
}

// Where a bot will crash: it lasts a while drawn from its skill (the better, the longer), into
// the next obstacle after that.
function botCrashAt(g, skill) {
  const t = 8 + 55 * skill * (0.5 + Math.random());
  const x = distanceAt(t);
  const o = g.obstacles.find(([ox]) => ox >= x) || g.obstacles[g.obstacles.length - 1];
  return o[0] - HIT.w + 0.005;
}

// A sleigh goes out, `x` along. (Once: a second crash changes nothing.)
function crash(room, ctx, id, x) {
  const g = room.game;
  if (g.phase !== 'flying' || !g.fliers.includes(id) || id in g.crash) return;
  // No further along than the time allows.
  const most = distanceAt(elapsed(g) + SLACK_S);
  g.crash[id] = r3(Math.min(most, Math.max(0, Number(x) || 0)));
  g.x[id] = g.crash[id];
  ctx.log(room, `💥 ${ctx.name(room, id)} crashed at ${Math.round(g.crash[id] * 10)} m`);
  const left = alive(g).length;
  // Taking turns: a moment to see the crash before the phone goes to the next one.
  if (g.mode === 'turns') ctx.setTimer(room, TURN_END_MS, () => endFlight(room, ctx));
  else if (left === 0) endFlight(room, ctx);
  // The last one flying wins: a moment first, for a crash on the same frame.
  else if (left === 1 && g.fliers.length > 1 && !g.settling) {
    g.settling = true;
    ctx.setTimer(room, SETTLE_MS, () => endFlight(room, ctx));
  }
  return undefined;
}

// The flight's over: next one up (taking turns), or the round's done.
function endFlight(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.settling = false;
  if (g.mode === 'turns') {
    g.flown.push(g.flier);
    g.flier = nextFlier(room);
    if (g.flier) {
      g.readyAt = now();
      g.phase = 'ready';
      return;
    }
  }
  finishRound(room, ctx);
}

// The places: whoever's still flying first (together), then by how far they got. Crashes about a
// frame apart share a place; places score 10, 7, 5, 3, 2, 1.
function rank(entries) {
  const sorted = entries.slice().sort((a, b) => b.x - a.x);
  let place = 0;
  return sorted.map((e, i) => {
    const prev = sorted[i - 1];
    if (!prev || !(Math.abs(prev.x - e.x) <= TIE || (prev.flying && e.flying))) place = i + 1;
    return { ...e, rank: place, pts: POINTS[place - 1] || 0 };
  });
}

function finishRound(room, ctx) {
  const g = room.game;
  const ids = g.mode === 'turns' ? g.flown : g.fliers;
  const far = distanceAt(g.startAt ? elapsed(g) : 0);
  const ranked = rank(ids.map((id) => (id in g.crash ? { id, x: g.crash[id] } : { id, x: r3(far), flying: true })));
  g.result = ranked.map((r) => ({ ...r, outlived: ranked.filter((o) => o.rank > r.rank).length }));
  for (const r of g.result) g.points[r.id] = (g.points[r.id] || 0) + r.pts;
  const top = g.result.filter((r) => r.rank === 1).map((r) => r.id);
  for (const id of top) g.wins[id] = (g.wins[id] || 0) + 1;
  g.lastOrder = g.result.map((r) => r.id);
  const names = top.map((id) => ctx.name(room, id)).join(' and ');
  ctx.log(room, g.mode === 'turns'
    ? `🏆 ${names} flew furthest in round ${g.round} (${Math.round(g.result[0].x * 10)} m)`
    : `🏆 ${names} ${top.length > 1 ? 'share' : 'wins'} round ${g.round}: last ${top.length > 1 ? 'ones' : 'one'} flying!`);
  for (const id of top) ctx.highlight(room, 'sleighFar', id, Math.round(g.result[0].x * 10), `🛷 ${ctx.name(room, id)} flew ${Math.round(g.result[0].x * 10)} m in Sleigh Race`);
  if (g.round >= g.rounds) {
    const champ = table(g)[0];
    g.winnerId = champ;
    g.phase = 'over';
    ctx.log(room, `🏆 ${ctx.name(room, champ)} is the Sleigh Race champion, with ${g.points[champ]} points!`);
    return;
  }
  g.phase = 'results';
}

// The championship table, best first: points, then rounds won, then the last round's order.
function table(g) {
  const last = g.lastOrder || [];
  const at = (id) => (last.includes(id) ? last.indexOf(id) : last.length);
  return Object.keys(g.points).sort((a, b) => g.points[b] - g.points[a] || (g.wins[b] || 0) - (g.wins[a] || 0) || at(a) - at(b));
}

// While they fly: the bots steer (and crash where they're due to), quiet phones are out, and
// everyone's height goes to every screen.
function tick(room, ctx) {
  const g = room.game;
  if (g.phase !== 'flying') return undefined;
  g.ticks += 1;
  const t = elapsed(g);
  const x = distanceAt(t);
  const out = Object.keys(g.crash).length;
  for (const id of alive(g)) {
    if (id in g.botCrash) {
      const due = g.botCrash[id];
      // Steer for the middle of the gap ahead; just before the one it's due to hit, for its edge.
      const o = g.obstacles.find(([ox]) => ox + WIDTH >= x - HIT.w);
      if (o) {
        const fatal = Math.abs(o[0] - HIT.w + 0.005 - due) < 1e-6 && o[0] - x < 0.5;
        const aim = fatal ? (o[1] + o[2] / 2 > 0.45 ? o[1] - 0.02 : o[1] + o[2] + 0.02) : o[1] + o[2] / 2 + Math.sin(t * 3 + id.length) * o[2] * 0.15;
        g.y[id] = r3(g.y[id] + (aim - g.y[id]) * (fatal ? 0.5 : 0.35));
      }
      g.x[id] = r3(x);
      g.seen[id] = now();
    } else if (!isActive(room, id) || now() - g.seen[id] > QUIET_MS) {
      crash(room, ctx, id, g.x[id] || 0);
    }
  }
  if (g.phase !== 'flying' || (g.mode === 'turns' && alive(g).length === 0)) return undefined;
  ctx.signal(room, 'cars', { sleighs: g.round, flier: g.flier, y: g.y, crash: g.crash });
  if (!g.settling) ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
  // (Only a crash needs everyone sent the whole state.)
  return Object.keys(g.crash).length === out ? 'quiet' : undefined;
}

module.exports = {
  id: 'sleighRace',
  name: 'Sleigh Race',
  description: 'Tap to fly your reindeer sleigh through chimneys, icicles and storm clouds. It gets harder and harder; last one flying wins.',
  rules: [
    'Tap anywhere to lift your sleigh; let go and it drops.',
    'Fly through the gaps: chimneys, rooftops, icicles and storm clouds. Touch anything and you\'re out.',
    'It gets faster and tighter the further you go.',
    'Last one flying wins the round. Points: 10, 7, 5, 3, 2, 1 by how long you lasted.',
    'The most points after the last round is the champion.',
  ],
  minPlayers: 2,
  bestWithTv: true,
  order: 9.6, // next to Track Racing
  menu: 'notBool', // in the (Not) Bool Games menu: points only, nothing to drink
  holiday: 'christmas', // on the Holiday Playlist (lib/trip.js)
  options: [
    { id: 'rounds', label: 'Rounds', default: 3, choices: [3, 5].map((n) => ({ value: n, label: `${n}` })) },
    {
      id: 'mode',
      label: 'Fly',
      default: 'together',
      choices: [{ value: 'together', label: 'Together: last one flying wins' }, { value: 'turns', label: 'Take turns: furthest flight wins' }],
    },
  ],

  start(room, ctx, options = {}) {
    Object.assign(room.game, {
      order: room.players.map((p) => p.id),
      ...optionValues(module.exports.options, options), // rounds, mode
      round: 0,
      points: Object.fromEntries(room.players.map((p) => [p.id, 0])), // the championship
      wins: {},
      winnerId: null,
      lastOrder: null,
      settling: false,
      looks: {}, // id -> their sleigh's look (see sleighLook), once they've picked one
    });
    newRound(room, ctx);
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    if (action.type === 'fly') {
      // Several a second from each flying phone: kept for the next tick's relay.
      if (g.phase !== 'flying' || !alive(g).includes(me)) return 'quiet';
      const y = Number(action.y);
      if (Number.isFinite(y)) g.y[me] = r3(Math.min(1, Math.max(0, y)));
      g.x[me] = r3(Math.min(distanceAt(elapsed(g) + SLACK_S), Math.max(0, Number(action.x) || 0)));
      g.seen[me] = now();
      return 'quiet';
    }
    if (action.type === 'crash') return crash(room, ctx, me, action.x);
    if (action.type === 'sleigh') {
      // Not while it's in the air (what you're flying stays put till you land).
      if ((g.phase === 'countdown' || g.phase === 'flying') && g.fliers.includes(me)) return 'quiet';
      g.looks ||= {};
      g.looks[me] = sleighLook(action);
      return undefined;
    }
    if (action.type === 'go' && g.phase === 'ready' && (g.mode === 'turns' ? me === g.flier || host : host)) {
      go(room, ctx);
    } else if (action.type === 'next' && g.phase === 'results' && host) {
      newRound(room, ctx);
    }
    return undefined;
  },

  bot(room, me, ctx) {
    const g = room.game;
    const host = room.hostId === me.id;
    if (g.phase === 'ready') {
      // A sleigh of its own first (any old one).
      if (!g.looks?.[me.id]) return { type: 'sleigh', ...randomLook() };
      if (g.mode === 'turns') return g.flier === me.id ? { type: 'go' } : null;
      if (!host) return null;
      // (A bot host waits for the bots' sleighs: each one picking wakes it again.)
      if (ctx.connectedPlayers(room).some((p) => p.bot && !g.looks[p.id])) return null;
      const wait = ctx.connectedPlayers(room).some((p) => !p.bot) ? HUMAN_WAIT_MS - (now() - g.readyAt) : 0;
      return wait > 0 ? { type: '_wait', delay: wait } : { type: 'go' };
    }
    // Flying: it crashes when it's due to (until then, nothing to do but look again then).
    if (g.phase === 'flying' && me.id in g.botCrash && !(me.id in g.crash)) {
      const due = g.botCrash[me.id];
      const left = timeAt(due) - elapsed(g);
      return left <= 0 ? { type: 'crash', x: due, delay: 0 } : { type: '_wait', delay: Math.max(50, Math.round(left * 1000)) };
    }
    if (g.phase === 'results' && host) return { type: 'next' };
    return null;
  },

  // Before a round, the host's move (taking turns: whoever's up); between rounds the host's. The
  // flying runs on the clock.
  waitingOn(room) {
    const g = room.game;
    if (g.phase === 'ready') return [g.mode === 'turns' ? g.flier : room.hostId].filter(Boolean);
    if (g.phase === 'results') return [room.hostId];
    return [];
  },

  // Someone leaving mid-flight has crashed; and a flight's tick lost in a restart carries on.
  check(room, ctx) {
    const g = room.game;
    if (g.phase === 'flying') {
      for (const id of alive(g)) if (!isActive(room, id)) crash(room, ctx, id, g.x[id] || 0);
      if (g.phase === 'flying' && !room.timer) ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
    } else if (g.phase === 'ready' && g.mode === 'turns' && !isActive(room, g.flier)) {
      g.flier = nextFlier(room);
      if (!g.flier) finishRound(room, ctx);
    }
  },

  onJoin(room, player) {
    const g = room.game;
    if (!g.order.includes(player.id)) g.order.push(player.id);
    g.points[player.id] ??= 0;
    if (g.phase === 'ready' && g.mode === 'turns' && !g.flier) g.flier = nextFlier(room);
  },

  view(room, player) {
    const g = room.game;
    return {
      round: g.round,
      rounds: g.rounds,
      mode: g.mode,
      order: g.order,
      seed: g.seed,
      obstacles: g.obstacles,
      physics: { GROUND, START_Y, GRAVITY, FLAP, MAX_FALL, HIT, WIDTH, V0, ACCEL, VMAX, X_TOP, T_TOP },
      tickMs: TICK_MS,
      startAt: g.startAt,
      fliers: g.fliers,
      flier: g.flier,
      flown: g.flown,
      crash: g.crash,
      y: g.y,
      result: g.result,
      // The championship: everyone's points, best first, and its champion once it's over.
      points: g.points,
      table: table(g),
      wins: g.wins,
      pointsFor: POINTS,
      winnerId: g.winnerId,
      // Everyone's sleigh (the plain one till they pick), yours as you picked it, and what there is.
      looks: Object.fromEntries(room.players.map((p) => [p.id, { ...(g.looks?.[p.id] || SLEIGH_LOOK) }])),
      myLook: g.looks?.[player.id] || null,
      sleighParts: { styles: STYLES, paints: PAINTS, trims: TRIMS, coats: COATS, teams: TEAMS, deer: DEER, cargo: CARGO },
    };
  },

  // For tests.
  sleighLook,
  randomLook,
  SLEIGH_LOOK,
  STYLES,
  PAINTS,
  TRIMS,
  COATS,
  TEAMS,
  DEER,
  CARGO,
  course,
  crashed,
  distanceAt,
  speedAt,
  gapAt,
  spacingAt,
  rank,
  table,
  POINTS,
  GROUND,
  WIDTH,
  HIT,
  START_Y,
  GRAVITY,
  FLAP,
  MAX_FALL,
  SLACK_S,
  QUIET_MS,
  TIE,
};
