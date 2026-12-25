const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const game = require('../games/sleighRace');
const trip = require('../lib/trip');

// Date.now under the test's control (the course runs on the clock).
function clock() {
  const real = Date.now;
  let now = 1e9;
  Date.now = () => now;
  return { step: (ms) => { now += ms; }, now: () => now, restore: () => { Date.now = real; } };
}

// No drinking in a (Not) Bool game: nobody's tab moves and nothing in the feed is about drinks.
function sober(t) {
  assert.ok(t.drinks().every((n) => n === 0), `nobody drinks: ${t.drinks()}`);
  assert.ok(!t.events.some((e) => e.event === 'drink'), 'no drink alerts');
  for (const f of t.room.feed) assert.ok(!/drink|sip/i.test(f.text), `no drinks in the feed: ${f.text}`);
}

// Starts a round and gets it flying `secs` seconds in.
function launch(t, c, secs = 20) {
  t.act(0, 'go');
  assert.strictEqual(t.room.game.phase, 'countdown');
  c.step(3000);
  t.fireTimer();
  assert.strictEqual(t.room.game.phase, 'flying');
  c.step(secs * 1000);
}

test('a (Not) Bool game: points only, next to Track Racing, nothing to drink', () => {
  assert.strictEqual(game.menu, 'notBool');
  assert.strictEqual(game.order, 9.6);
  assert.ok(!/drink|sip|bet/i.test(game.description), game.description);
  for (const r of game.rules) assert.ok(!/drink|sip|bet/i.test(r), r);
  const rounds = game.options.find((o) => o.id === 'rounds');
  assert.deepStrictEqual(rounds.choices.map((c) => c.value), [3, 5]);
  assert.strictEqual(rounds.default, 3);
  assert.deepStrictEqual(game.POINTS, require('../games/trackRacing').POINTS, 'the same points by place as Track Racing');
  // The birthday perk is only in the Bool Games.
  const t = setup(game, 2);
  t.room.style = 'birthday';
  assert.strictEqual(t.ctx.perk(t.room, 'p0'), 0);
  t.cleanup();
});

test('the course: the same from the same seed, and harder the further it goes', () => {
  assert.deepStrictEqual(game.course(1234), game.course(1234));
  assert.notDeepStrictEqual(game.course(1234), game.course(4321));
  const obs = game.course(99);
  assert.ok(obs.length > 100);
  for (let i = 1; i < obs.length; i++) assert.ok(obs[i][0] > obs[i - 1][0], 'in order');
  for (const [, top, gap, kind] of obs) {
    assert.ok(top >= 0.05 && top + gap <= game.GROUND - 0.05, 'every gap is clear of the sky and the rooftops');
    assert.ok(kind >= 0 && kind < 4);
  }
  // Faster, narrower, closer together.
  assert.ok(game.speedAt(30) > game.speedAt(0) * 1.5);
  assert.ok(game.gapAt(30) < game.gapAt(0) * 0.6);
  assert.ok(game.spacingAt(30) < game.spacingAt(0) * 0.7);
  const early = obs.filter(([x]) => x < 5);
  const late = obs.filter(([x]) => x > 40 && x < 45);
  assert.ok(late.length > early.length * 1.3, `closer together later: ${early.length} then ${late.length}`);
  assert.ok(Math.max(...late.map((o) => o[2])) < Math.min(...early.map((o) => o[2])), 'narrower later');
  // Distance runs off the clock alone, speeding up.
  assert.strictEqual(game.distanceAt(0), 0);
  assert.ok(game.distanceAt(60) - game.distanceAt(50) > game.distanceAt(10) - game.distanceAt(0));
  // Crashing: the sky's top, the rooftops, and the obstacles (not their gaps).
  const [ox, top, gap] = obs[0];
  assert.strictEqual(game.crashed(obs, 0.5, 0.01), true);
  assert.strictEqual(game.crashed(obs, 0.5, game.GROUND), true);
  assert.strictEqual(game.crashed(obs, 0.5, 0.45), false);
  assert.strictEqual(game.crashed(obs, ox + 0.05, top + gap / 2), false);
  assert.strictEqual(game.crashed(obs, ox + 0.05, top - 0.01), true);
  assert.strictEqual(game.crashed(obs, ox + 0.05, top + gap + 0.01), true);
  // A simple autopilot gets a fair way, but not for ever: a round ends.
  const dt = 1 / 60;
  let y = game.START_Y; let vy = game.FLAP; let t = 0; let last = -1;
  for (;;) {
    t += dt;
    vy = Math.min(game.MAX_FALL, vy + game.GRAVITY * dt);
    y += vy * dt;
    const x = game.distanceAt(t);
    const o = obs.find(([a]) => a + game.WIDTH >= x - game.HIT.w);
    if (y > o[1] + o[2] * 0.6 && t - last > 0.12) { vy = game.FLAP; last = t; }
    if (game.crashed(obs, x, y)) break;
  }
  assert.ok(t > 25 && t < 120, `an autopilot lasted ${t.toFixed(1)}s`);
});

test('crashes set the order; the last one flying wins; points by rank', () => {
  const c = clock();
  try {
    const t = setup(game, 4, { rounds: 3 });
    const g = t.room.game;
    assert.strictEqual(g.phase, 'ready');
    assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'the host starts');
    t.act(1, 'go');
    assert.strictEqual(g.phase, 'ready', 'only the host');
    launch(t, c, 20);
    assert.deepStrictEqual(g.fliers, ['p0', 'p1', 'p2', 'p3']);
    assert.deepStrictEqual(game.waitingOn(t.room), []);
    t.act(2, 'fly', { y: 0.4, x: 5 });
    assert.strictEqual(g.y.p2, 0.4);
    t.act(2, 'crash', { x: 4 });
    t.act(2, 'crash', { x: 8 }); // once only
    t.act(0, 'crash', { x: 6 });
    assert.deepStrictEqual(g.crash, { p2: 4, p0: 6 });
    assert.strictEqual(g.phase, 'flying');
    t.act(3, 'crash', { x: 7 });
    // One left: a moment for a crash on the same frame, then they win.
    assert.strictEqual(g.phase, 'flying');
    t.fireTimer();
    assert.strictEqual(g.phase, 'results');
    assert.deepStrictEqual(g.result.map((r) => [r.id, r.rank, r.pts, r.outlived]), [['p1', 1, 10, 3], ['p3', 2, 7, 2], ['p0', 3, 5, 1], ['p2', 4, 3, 0]]);
    assert.strictEqual(g.result[0].flying, true);
    assert.deepStrictEqual(g.points, { p0: 5, p1: 10, p2: 3, p3: 7 });
    assert.deepStrictEqual(g.wins, { p1: 1 });
    assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
    assert.ok(t.room.feed.some((f) => /Player1 wins round 1: last one flying/.test(f.text)));
    sober(t);
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('the last ones crashing on the same frame share the win', () => {
  const c = clock();
  try {
    const t = setup(game, 3);
    const g = t.room.game;
    launch(t, c, 30);
    t.act(0, 'crash', { x: 3 });
    t.act(1, 'crash', { x: 9.5 });
    t.act(2, 'crash', { x: 9.51 }); // in the moment before the win's given
    assert.strictEqual(g.phase, 'results');
    assert.deepStrictEqual(g.result.map((r) => [r.id, r.rank, r.pts]), [['p2', 1, 10], ['p1', 1, 10], ['p0', 3, 5]]);
    assert.deepStrictEqual(g.wins, { p1: 1, p2: 1 });
    assert.ok(t.room.feed.some((f) => /share round 1/.test(f.text)));
    // Ranking by itself: ties share the better place, and the next place is skipped.
    assert.deepStrictEqual(game.rank([{ id: 'a', x: 5 }, { id: 'b', x: 8 }, { id: 'c', x: 5.01 }, { id: 'd', x: 1 }]).map((r) => [r.id, r.rank, r.pts]), [['b', 1, 10], ['c', 2, 7], ['a', 2, 7], ['d', 4, 3]]);
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('a crash can\'t be further along than the time allows', () => {
  const c = clock();
  try {
    const t = setup(game, 3);
    const g = t.room.game;
    launch(t, c, 10);
    t.act(0, 'crash', { x: 500 });
    const most = game.distanceAt(10 + game.SLACK_S);
    assert.ok(Math.abs(g.crash.p0 - most) < 0.002, `held to ${most}: ${g.crash.p0}`);
    t.act(1, 'crash', { x: -3 });
    assert.strictEqual(g.crash.p1, 0);
    t.act(2, 'fly', { y: 0.5, x: 999 });
    assert.ok(g.x.p2 <= most + 0.001);
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('leaving mid-round (or going quiet) counts as a crash', () => {
  const c = clock();
  try {
    const t = setup(game, 3);
    const g = t.room.game;
    launch(t, c, 5);
    t.act(0, 'fly', { y: 0.5, x: 2 }).act(1, 'fly', { y: 0.5, x: 2 }).act(2, 'fly', { y: 0.5, x: 2.1 });
    t.disconnect(2);
    assert.strictEqual(g.crash.p2, 2.1, 'out where they were last seen');
    // p1's phone goes quiet; p0 keeps sending.
    c.step(game.QUIET_MS + 200);
    t.act(0, 'fly', { y: 0.5, x: 3 });
    t.fireTimer(); // the tick
    assert.strictEqual(g.crash.p1, 2);
    assert.strictEqual(g.phase, 'flying', 'p0 last one flying: a moment first');
    t.fireTimer();
    assert.strictEqual(g.phase, 'results');
    assert.strictEqual(g.result[0].id, 'p0');
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('rounds add up to a championship; it ends on over with a champion', () => {
  const c = clock();
  try {
    const t = setup(game, 2, { rounds: 3 });
    const g = t.room.game;
    const round = (loser) => { launch(t, c, 10); t.act(loser, 'crash', { x: 1 }); t.fireTimer(); };
    const seeds = new Set();
    round(1);
    seeds.add(g.seed);
    assert.strictEqual(g.phase, 'results');
    t.act(1, 'next');
    assert.strictEqual(g.round, 1, 'only the host moves on');
    t.act(0, 'next');
    assert.strictEqual(g.round, 2);
    assert.strictEqual(g.phase, 'ready');
    assert.deepStrictEqual(g.crash, {});
    seeds.add(g.seed);
    round(0);
    t.act(0, 'next');
    seeds.add(g.seed);
    round(1);
    assert.strictEqual(seeds.size, 3, 'a new course each round');
    assert.strictEqual(g.phase, 'over');
    assert.deepStrictEqual(g.points, { p0: 27, p1: 24 });
    assert.strictEqual(g.winnerId, 'p0');
    assert.deepStrictEqual(t.view(1).table, ['p0', 'p1']);
    assert.deepStrictEqual(game.waitingOn(t.room), []);
    t.act(0, 'next');
    assert.strictEqual(g.phase, 'over');
    assert.ok(t.room.feed.some((f) => /champion/.test(f.text)));
    // Around the World moves on once it's over (no special case: it ends by itself).
    assert.ok(!('sleighRace' in trip.DONE));
    assert.strictEqual(trip.isDone(g), true);
    assert.strictEqual(trip.isDone({ ...g, phase: 'results' }), false);
    sober(t);
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('taking turns (pass and play): one at a time on the same course, the furthest flight wins', () => {
  const c = clock();
  try {
    const t = setup(game, 3, { mode: 'turns', rounds: 3 });
    const g = t.room.game;
    const seed = g.seed;
    assert.strictEqual(g.flier, 'p0');
    assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
    const flight = (i, x) => {
      t.act(i, 'go');
      c.step(3000);
      t.fireTimer();
      assert.deepStrictEqual(g.fliers, [`p${i}`]);
      c.step(30000);
      t.act(i, 'crash', { x });
      assert.strictEqual(g.phase, 'flying', 'a moment to see the crash');
      t.fireTimer();
    };
    flight(0, 6);
    assert.strictEqual(g.phase, 'ready');
    assert.strictEqual(g.flier, 'p1');
    assert.deepStrictEqual(game.waitingOn(t.room), ['p1'], 'the phone goes to whoever\'s next');
    assert.strictEqual(g.seed, seed, 'the same course for everyone');
    flight(1, 11);
    flight(2, 3);
    assert.strictEqual(g.phase, 'results');
    assert.deepStrictEqual(g.result.map((r) => [r.id, r.rank, r.pts, r.x]), [['p1', 1, 10, 11], ['p0', 2, 7, 6], ['p2', 3, 5, 3]]);
    assert.ok(t.room.feed.some((f) => /Player1 flew furthest in round 1 \(110 m\)/.test(f.text)));
    t.act(0, 'next');
    assert.strictEqual(g.flier, 'p0');
    assert.notStrictEqual(g.seed, seed);
    sober(t);
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('bots fly (the better ones further), show up on every screen, and finish a game', () => {
  const c = clock();
  try {
    const t = setup(game, 3, { rounds: 3 });
    const g = t.room.game;
    const levels = ['booler', 'baller', 'npc'];
    t.room.players.forEach((p, i) => { p.bot = levels[i]; });
    const signals = [];
    t.ctx.signal = (room, event, data) => signals.push({ event, data });
    assert.strictEqual(t.bot(1), null);
    assert.strictEqual(t.bot(0).type, 'go', 'a bot host starts straight away with only bots');
    const far = { p0: 0, p1: 0, p2: 0 };
    let n = 0;
    while (g.phase !== 'over' && n++ < 100000) {
      for (let i = 0; i < 3; i++) {
        const a = t.bot(i);
        if (a && a.type !== '_wait') { const { delay, ...move } = a; t.act(i, move.type, move); }
      }
      c.step(100);
      if (t.room.timerFn) t.fireTimer();
      if (g.result && !g.result.counted) { g.result.counted = true; for (const r of g.result) far[r.id] += r.x; }
    }
    assert.strictEqual(g.phase, 'over');
    assert.strictEqual(g.round, 3);
    assert.ok(g.winnerId);
    assert.ok(far.p0 > far.p2, `the Booler flew further than the NPC: ${JSON.stringify(far)}`);
    assert.ok(signals.some((s) => s.event === 'cars' && Object.keys(s.data.y).length === 3), 'heights relayed to every screen');
    // They crash into something: at an obstacle.
    for (const r of g.result) assert.ok(r.flying || g.obstacles.some(([ox]) => Math.abs(ox - game.HIT.w + 0.005 - r.x) < 0.002), `${r.id} crashed at an obstacle`);
    sober(t);
    // With a person in the room, a bot host gives them a moment first.
    const u = setup(game, 2);
    u.room.players[0].bot = 'baller';
    assert.strictEqual(u.bot(0).type, '_wait');
    u.cleanup();
    t.cleanup();
  } finally {
    c.restore();
  }
});

test('the view has what the screens draw', () => {
  const t = setup(game, 2);
  const v = t.view(0);
  for (const k of ['round', 'rounds', 'mode', 'order', 'obstacles', 'physics', 'startAt', 'fliers', 'flier', 'crash', 'y', 'result', 'points', 'table', 'wins', 'pointsFor', 'winnerId']) {
    assert.ok(k in v, k);
  }
  for (const k of ['bets', 'myBet', 'payout', 'drank', 'maxBet', 'lastSips']) assert.ok(!(k in v), k);
  t.cleanup();
});
