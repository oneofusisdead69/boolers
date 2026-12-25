const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const game = require('../games/sleighRace');
const race = require('../lib/race');

const IDS = ['1', '2', '3', '4', '5', '6'];
const calm = (g) => { for (const id of IDS) { g.form[id] = 1; g.vel[id] = 1 / 22; } };

// Date.now under the test's control (taps and drops are rate-limited).
function clock() {
  const real = Date.now;
  let now = 1e6;
  Date.now = () => now;
  return { step: (ms) => { now += ms; }, restore: () => { Date.now = real; } };
}

// No drinking in a (Not) Bool game: nobody's tab moves and nothing in the feed is about drinks.
function sober(t) {
  assert.ok(t.drinks().every((n) => n === 0), `nobody drinks: ${t.drinks()}`);
  assert.ok(!t.events.some((e) => e.event === 'drink'), 'no drink alerts');
  for (const f of t.room.feed) assert.ok(!/drink|sip/i.test(f.text), `no drinks in the feed: ${f.text}`);
}

// Ends the current race with the sleighs in this order (first over the line first).
function finishAs(t, order) {
  const g = t.room.game;
  calm(g);
  order.forEach((id, i) => { g.progress[id] = g.length - 0.002 - i * 0.1; });
  g.progress[order[0]] = g.length + 0.01;
  game.tick(t.room, t.ctx, () => 0.5);
}

test('a (Not) Bool game: points only, next to Track Racing, no drinking options', () => {
  assert.strictEqual(game.menu, 'notBool');
  assert.strictEqual(game.order, 9.6);
  assert.ok(!/drink|sip|bet/i.test(game.description), game.description);
  for (const r of game.rules) assert.ok(!/drink|sip|bet/i.test(r), r);
  const ids = game.options.map((o) => o.id);
  for (const gone of ['maxBet', 'multiplier', 'lastSips']) assert.ok(!ids.includes(gone), gone);
  const races = game.options.find((o) => o.id === 'races');
  assert.deepStrictEqual(races.choices.map((c) => c.value), [1, 3, 5]);
  assert.strictEqual(races.default, 3);
  assert.deepStrictEqual(game.POINTS, require('../games/trackRacing').POINTS, 'the same points by place as Track Racing');
  assert.strictEqual(game.DROP_BONUS, 1);
  assert.deepStrictEqual(game.PREDICT, [5, 2]);
  // The birthday perk is only in the Bool Games.
  const t = setup(game, 2);
  t.room.style = 'birthday';
  assert.strictEqual(t.ctx.perk(t.room, 'p0'), 0);
  t.cleanup();
});

test('every player has their own sleigh for the whole game; spare sleighs fly themselves', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  assert.strictEqual(game.SLEIGHS.length, 6);
  assert.strictEqual(g.jockey, true);
  assert.strictEqual(g.phase, 'grid');
  assert.deepStrictEqual(g.owner, { 1: 'p0', 2: 'p1', 3: 'p2', 4: null, 5: null, 6: null });
  assert.strictEqual(t.view(1).mySleigh, '2');
  assert.strictEqual(t.view(1).predicts, false, 'riders ride, they don\'t predict');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'the host starts');
  t.act(1, 'startRace');
  assert.strictEqual(g.phase, 'grid', 'only the host starts it');
  t.act(0, 'startRace');
  assert.strictEqual(g.phase, 'race');
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  finishAs(t, ['4', '1', '2', '3', '5', '6']);
  t.act(0, 'nextRace');
  assert.strictEqual(g.race, 2);
  assert.deepStrictEqual(g.owner, { 1: 'p0', 2: 'p1', 3: 'p2', 4: null, 5: null, 6: null }, 'the same sleighs next race');
  // Someone joining on the grid gets a spare one; a seventh player has none and predicts.
  const u = setup(game, 6);
  u.room.players.push({ id: 'p6', name: 'Player6', drinks: 0, connected: true });
  game.onJoin(u.room, u.room.players[6]);
  assert.ok(!Object.values(u.room.game.owner).includes('p6'));
  assert.strictEqual(u.view(6).predicts, true);
  assert.deepStrictEqual(game.waitingOn(u.room), ['p6']);
  u.act(6, 'predict', { sleigh: '3' });
  assert.deepStrictEqual(game.waitingOn(u.room), ['p0']);
  const v = setup(game, 2);
  v.room.players.push({ id: 'p2', name: 'Player2', drinks: 0, connected: true });
  game.onJoin(v.room, v.room.players[2]);
  assert.strictEqual(v.room.game.owner['3'], 'p2');
  for (const x of [t, u, v]) x.cleanup();
});

test('tapping speeds your sleigh up; left alone the reindeer ease off', () => {
  const t = setup(game, 2, { drops: false, weather: false });
  const g = t.room.game;
  t.act(0, 'startRace');
  const c = clock();
  try {
    t.act(0, 'tap');
    assert.strictEqual(g.mult['1'], 1.045);
    t.act(0, 'tap'); // too soon after the last
    assert.strictEqual(g.mult['1'], 1.045);
    c.step(100);
    t.act(1, 'tap');
    assert.strictEqual(g.mult['2'], 1.045, 'each rider urges only their own sleigh');
    // Player 0 taps flat out for a while; player 1 stops.
    calm(g);
    for (let i = 0; i < 60; i++) {
      for (let k = 0; k < 3; k++) { c.step(100); t.act(0, 'tap'); }
      game.tick(t.room, t.ctx, () => 0.5);
    }
  } finally {
    c.restore();
  }
  assert.ok(g.mult['1'] > 1.85 && g.mult['1'] < 2.4, `ten taps a second: ×${g.mult['1']}`);
  assert.ok(Math.abs(g.mult['2'] - 0.85) < 0.01, `idle: eases back to ×0.85 (×${g.mult['2']})`);
  assert.ok(g.progress['1'] > g.progress['2'] * 1.8, 'the tapper pulls well clear');
  assert.ok(g.progress['1'] > g.progress['3'], 'and beats the sleighs flying themselves');
  t.cleanup();
});

test('no top speed, but each tap past ×2 is worth exponentially less (the Horse Race rule)', () => {
  assert.strictEqual(game.tapAfter(1), 1.045);
  assert.ok(Math.abs(game.tapAfter(2.25) - 2.2725) < 1e-9, 'half the gain at ×2.25');
  assert.ok(Math.abs(game.tapAfter(2.5) - 2.51125) < 1e-9, 'a quarter at ×2.5');
  let m = 1;
  for (let i = 0; i < 1000; i++) {
    const next = game.tapAfter(m);
    assert.ok(next > m, 'every tap still counts');
    m = next;
  }
  assert.ok(m > 3.2 && m < 4, `a thousand taps with nothing easing off: ×${m}`);
  // Horse Race's dial uses the same rule.
  assert.strictEqual(require('../games/horseRace').speedAfter(1.9, 'green'), race.softBoost(1.9, 0.12));
});

test('a drop over a chimney gives a burst; anywhere else stalls; each chimney counts once', () => {
  const t = setup(game, 2, { weather: false });
  const g = t.room.game;
  t.act(0, 'startRace');
  assert.strictEqual(g.chimneys.length, 10, 'about five a leg');
  assert.ok(g.chimneys.every((x, i) => x > 0.1 && x < g.length && (!i || x > g.chimneys[i - 1])));
  const c = clock();
  try {
    // Over the first chimney: a hit.
    g.progress['1'] = g.chimneys[0] + game.WINDOW * 0.5;
    t.act(0, 'drop');
    assert.deepStrictEqual(g.boost['1'], { factor: game.BOOST, left: 5 });
    assert.deepStrictEqual(g.dropped['1'], [0]);
    assert.deepStrictEqual(g.lastDrop, { id: '1', chimney: 0, hit: true, n: 1 });
    // Again straight away: too soon, nothing happens.
    t.act(0, 'drop');
    assert.strictEqual(g.lastDrop.n, 1);
    // Again on the same chimney: it's done, so that's a miss.
    c.step(700);
    t.act(0, 'drop');
    assert.deepStrictEqual(g.boost['1'], { factor: game.STALL, left: 3 });
    assert.strictEqual(g.lastDrop.hit, false);
    // Between chimneys: a miss.
    c.step(700);
    g.progress['2'] = (g.chimneys[0] + g.chimneys[1]) / 2;
    t.act(1, 'drop');
    assert.deepStrictEqual(g.boost['2'], { factor: game.STALL, left: 3 });
    assert.deepStrictEqual(g.dropped['2'], []);
  } finally {
    c.restore();
  }
  // A burst is quicker than cruising, a stall slower.
  const u = setup(game, 2, { weather: false });
  const h = u.room.game;
  u.act(0, 'startRace');
  calm(h);
  h.boost['1'] = { factor: game.BOOST, left: 5 };
  h.boost['2'] = { factor: game.STALL, left: 3 };
  h.progress['1'] = h.progress['2'] = 0.01; // (nowhere near a chimney)
  for (let i = 0; i < 3; i++) game.tick(u.room, u.ctx, () => 0.5);
  assert.ok(h.vel['1'] > 1 / 22 && h.vel['2'] < (1 / 22) * 0.85, `burst ${h.vel['1']}, stall ${h.vel['2']}`);
  assert.ok(h.progress['1'] > h.progress['2']);
  t.cleanup();
  u.cleanup();
});

test('chimney drops can be switched off', () => {
  const t = setup(game, 2, { drops: false });
  const g = t.room.game;
  assert.deepStrictEqual(g.chimneys, []);
  t.act(0, 'startRace').act(0, 'drop');
  assert.strictEqual(g.lastDrop, null);
  t.cleanup();
});

test('a gust pushes the whole field the same distance; frost slows one sleigh', () => {
  const t = setup(game, 2, { drops: false });
  const g = t.room.game;
  t.act(0, 'startRace');
  calm(g);
  // A tailwind: everyone moves on by the same extra distance as with no wind.
  const still = setup(game, 2, { drops: false, weather: false });
  still.act(0, 'startRace');
  calm(still.room.game);
  g.gust = { dir: 1, left: 5, last: 0 };
  g.ticks = 1; // (too early for new weather)
  game.tick(t.room, t.ctx, () => 0.5);
  game.tick(still.room, still.ctx, () => 0.5);
  const extra = IDS.map((id) => g.progress[id] - still.room.game.progress[id]);
  assert.ok(extra.every((d) => d > 0 && Math.abs(d - extra[0]) < 1e-12), `the same push for everyone: ${extra}`);
  // A headwind pushes back.
  g.gust = { dir: -1, left: 5, last: 0 };
  const before = { ...g.progress };
  const sBefore = { ...still.room.game.progress };
  game.tick(t.room, t.ctx, () => 0.5);
  game.tick(still.room, still.ctx, () => 0.5);
  assert.ok(IDS.every((id) => g.progress[id] - before[id] < still.room.game.progress[id] - sBefore[id]));
  // Gusts come by themselves, after the calm start, and say so.
  g.gust = { dir: 0, left: 0, last: 0 };
  g.ticks = 30;
  game.tick(t.room, t.ctx, () => 0.01);
  assert.ok(g.gust.left > 0, 'a gust blew up');
  assert.ok(t.room.feed.some((f) => /wind/.test(f.text)));
  // Frost: one sleigh slows while the others don't.
  const u = setup(game, 2, { drops: false });
  const h = u.room.game;
  u.act(0, 'startRace');
  calm(h);
  h.ticks = 1;
  h.frost = { id: '4', left: 6, last: 1 };
  for (let i = 0; i < 4; i++) game.tick(u.room, u.ctx, () => 0.5);
  assert.ok(h.vel['4'] < h.vel['3'] * 0.8, `frosted ${h.vel['4']} vs ${h.vel['3']}`);
  assert.strictEqual(u.view(0).frost, '4');
  // With wind and frost off, nothing blows up.
  const w = setup(game, 2, { weather: false });
  w.act(0, 'startRace');
  w.room.game.ticks = 30;
  for (let i = 0; i < 10; i++) game.tick(w.room, w.ctx, () => 0.01);
  assert.strictEqual(w.room.game.gust.left, 0);
  assert.strictEqual(w.room.game.frost.id, null);
  for (const x of [t, still, u, w]) x.cleanup();
});


test('points by place over the whole field, plus a point for every chimney a rider hits', () => {
  const t = setup(game, 3, { races: 3 });
  const g = t.room.game;
  t.act(0, 'startRace');
  g.hits = { 1: 0, 2: 3, 3: 1, 4: 5, 5: 0, 6: 0 };
  // Sleighs 2 and 4 both cross: the one that got furthest wins (a rival, which scores nobody).
  finishAs(t, ['4', '2', '1', '6', '3', '5']);
  assert.strictEqual(g.winner, '4');
  assert.strictEqual(g.phase, 'results');
  // p1 (sleigh 2): 2nd = 7, +3 chimneys; p0 (sleigh 1): 3rd = 5; p2 (sleigh 3): 5th = 2, +1.
  assert.deepStrictEqual(g.scored, { p1: 10, p0: 5, p2: 3 });
  assert.deepStrictEqual(g.points, { p0: 5, p1: 10, p2: 3 });
  assert.deepStrictEqual(g.result.map((r) => [r.id, r.place, r.pts, r.bonus]), [['4', 1, 0, 0], ['2', 2, 7, 3], ['1', 3, 5, 0], ['6', 4, 0, 0], ['3', 5, 2, 1], ['5', 6, 0, 0]]);
  assert.deepStrictEqual(game.table(g), ['p1', 'p0', 'p2']);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  sober(t);
  t.cleanup();
});

test('a championship over the races: standings between them, then the champion and phase over', () => {
  const t = setup(game, 3, { races: 3 });
  const g = t.room.game;
  t.act(0, 'startRace');
  finishAs(t, ['1', '2', '3', '4', '5', '6']); // p0 10, p1 7, p2 5
  assert.strictEqual(g.phase, 'results');
  t.act(1, 'nextRace');
  assert.strictEqual(g.race, 1, 'only the host moves on');
  t.act(0, 'nextRace').act(0, 'startRace');
  assert.strictEqual(g.race, 2);
  assert.deepStrictEqual(Object.values(g.progress), [0, 0, 0, 0, 0, 0], 'everyone back on the line');
  assert.deepStrictEqual(g.hits, { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 });
  finishAs(t, ['3', '2', '4', '1', '5', '6']); // p2 10, p1 7, p0 3
  assert.deepStrictEqual(g.points, { p0: 13, p1: 14, p2: 15 });
  assert.deepStrictEqual(t.view(0).table, ['p2', 'p1', 'p0']);
  assert.deepStrictEqual(g.wins, { p0: 1, p2: 1 });
  t.act(0, 'nextRace').act(0, 'startRace');
  finishAs(t, ['2', '5', '1', '3', '4', '6']); // p1 10, p0 5, p2 3 (sleigh 5 is a rival)
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.points, { p0: 18, p1: 24, p2: 18 });
  assert.strictEqual(g.winnerId, 'p1');
  assert.strictEqual(t.view(2).winnerId, 'p1');
  assert.deepStrictEqual(game.waitingOn(t.room), [], 'a finished game waits on nobody');
  t.act(0, 'nextRace');
  assert.strictEqual(g.phase, 'over');
  assert.ok(t.room.feed.some((f) => /champion/.test(f.text)));
  sober(t);
  // Around the World moves on once it's over (it ends by itself), not between races.
  const trip = require('../lib/trip');
  assert.ok(!('sleighRace' in trip.DONE), 'no special case: it ends on over like most games');
  assert.strictEqual(trip.isDone(g), true);
  assert.strictEqual(trip.isDone({ ...g, phase: 'results' }), false);
  // One race: over straight away.
  const u = setup(game, 2, { races: 1 });
  u.act(0, 'startRace');
  finishAs(u, ['2', '1', '3', '4', '5', '6']);
  assert.strictEqual(u.room.game.phase, 'over');
  assert.strictEqual(u.room.game.winnerId, 'p1');
  t.cleanup();
  u.cleanup();
});

test('pass and play (riding off): the sleighs fly themselves and everyone predicts the winner', () => {
  const t = setup(game, 3, { jockey: false, races: 3 });
  const g = t.room.game;
  assert.deepStrictEqual(g.owner, { 1: 'p0', 2: 'p1', 3: 'p2', 4: null, 5: null, 6: null }, 'everyone still has a sleigh');
  assert.strictEqual(t.view(0).predicts, true);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1', 'p2'], 'everyone predicts, in turn');
  t.act(0, 'predict', { sleigh: '9' });
  assert.deepStrictEqual(g.predictions, {}, 'no such sleigh');
  t.act(0, 'predict', { sleigh: '5' }).act(0, 'predict', { sleigh: '2' }); // changed their mind
  t.act(1, 'predict', { sleigh: '2' }).act(2, 'predict', { sleigh: '1' });
  assert.deepStrictEqual(g.predictions, { p0: '2', p1: '2', p2: '1' });
  assert.strictEqual(t.view(0).myPrediction, '2');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'then the host starts');
  t.act(0, 'startRace').act(0, 'tap').act(0, 'drop');
  assert.strictEqual(g.mult['1'], 1, 'nobody taps');
  assert.strictEqual(g.lastDrop, null, 'nobody drops');
  t.act(0, 'predict', { sleigh: '3' });
  assert.strictEqual(g.predictions.p0, '2', 'no changing it once they\'re off');
  g.hits = { 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2 };
  finishAs(t, ['2', '1', '3', '4', '5', '6']);
  // The winner's predictors get 5, second place's 2; your own sleigh's place doesn't score.
  assert.deepStrictEqual(g.predicted, { p0: 5, p1: 5, p2: 2 });
  assert.deepStrictEqual(g.points, { p0: 5, p1: 5, p2: 2 });
  assert.deepStrictEqual(g.wins, {});
  // A whole race on the clock: every sleigh flies itself and has a go at the chimneys.
  t.act(0, 'nextRace');
  for (let i = 0; i < 3; i++) t.act(i, 'predict', { sleigh: '6' });
  t.act(0, 'startRace');
  let ticks = 0;
  while (g.phase === 'race' && ticks++ < 1000) t.fireTimer();
  assert.ok(g.winner);
  assert.ok(g.ticks > 50 && g.ticks < 200, `race took ${g.ticks} ticks`);
  assert.ok(Object.values(g.dropped).some((d) => d.length), 'sleighs flying themselves have a go at the chimneys');
  const want = g.winner === '6' ? 5 : g.result[1].id === '6' ? 2 : 0;
  assert.ok(Object.values(g.predicted).every((n) => n === want));
  sober(t);
  t.cleanup();
});

test('riders can rename their sleigh; names stay unique', () => {
  const t = setup(game, 2);
  const g = t.room.game;
  t.act(0, 'style', { name: '  Silent   Night ' });
  assert.strictEqual(g.sleighs[0].name, 'Silent Night');
  t.act(1, 'style', { name: 'silent night' });
  assert.strictEqual(g.sleighs[1].name, 'Tinsel Express');
  t.act(0, 'startRace').act(0, 'style', { name: 'Later' });
  assert.strictEqual(g.sleighs[0].name, 'Silent Night', 'not mid-race');
  t.cleanup();
});

test('bots ride their own sleigh: tap (good ones faster), drop over chimneys, and finish a championship', () => {
  const t = setup(game, 3, { races: 3 });
  const g = t.room.game;
  for (const p of t.room.players) p.bot = 'baller';
  assert.strictEqual(t.bot(1, 0.9), null, 'nothing to do on the grid but wait');
  assert.strictEqual(t.bot(0, 0.9).type, 'startRace', 'a bot host starts straight away with only bots');
  t.act(0, 'startRace');
  const delay = (skill) => {
    let sum = 0;
    for (let i = 0; i < 200; i++) {
      const a = t.bot(1, skill);
      if (a.type === 'tap') { assert.ok(a.delay >= game.TAP_GAP_MS); sum += a.delay; }
    }
    return sum;
  };
  assert.ok(delay(0.9) < delay(0.25) * 0.75, 'good riders tap quicker');
  // Over a chimney a good bot drops.
  g.progress['2'] = g.chimneys[2];
  let drops = 0;
  for (let i = 0; i < 50; i++) if (t.bot(1, 0.9).type === 'drop') drops++;
  assert.ok(drops > 28, `dropped ${drops} of 50`); // about 40 expected (79% each); 28 keeps a fluke under 1 in 10,000
  g.progress['2'] = 0;
  // Played out on the bots' own moves (with time passing), the championship finishes.
  const c = clock();
  try {
    let n = 0;
    while (g.phase !== 'over' && n++ < 20000) {
      for (let i = 0; i < 3; i++) {
        const a = t.bot(i, [0.9, 0.6, 0.25][i]);
        if (a && a.type !== '_wait') { const { delay: d, ...move } = a; t.act(i, move.type, move); }
      }
      c.step(110);
      if (g.phase === 'race' && n % 3 === 0) t.fireTimer();
    }
  } finally {
    c.restore();
  }
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.race, 3);
  assert.ok(g.winnerId);
  assert.ok(Object.values(g.points).reduce((a, b) => a + b, 0) > 0);
  assert.ok(Object.values(g.hits).some((n) => n), 'presents went down chimneys');
  sober(t);
  // With a person in the room, a bot host gives them a moment on the grid first.
  const u = setup(game, 2);
  u.room.players[0].bot = 'baller';
  assert.strictEqual(u.bot(0).type, '_wait');
  // Predicting bots (riding off) pick a sleigh; the host starts once everyone has.
  const v = setup(game, 2, { jockey: false });
  for (const p of v.room.players) p.bot = 'baller';
  assert.strictEqual(v.bot(0).type, 'predict');
  v.act(0, 'predict', v.bot(0));
  assert.strictEqual(v.bot(0), null, 'the host waits for the others');
  v.act(1, 'predict', v.bot(1));
  assert.strictEqual(v.bot(0).type, 'startRace');
  for (const x of [t, u, v]) x.cleanup();
});

test('the view has what the screens draw', () => {
  const t = setup(game, 2);
  const v = t.view(0);
  for (const k of ['sleighs', 'owner', 'mySleigh', 'predicts', 'predictions', 'myPrediction', 'progress', 'vel', 'mult', 'chimneys', 'window', 'dropped', 'hits', 'boost', 'gust', 'frost', 'length', 'jockey', 'drops', 'race', 'races', 'points', 'table', 'wins', 'scored', 'result', 'winnerId', 'pointsFor', 'dropBonus', 'predictFor']) {
    assert.ok(k in v, k);
  }
  for (const k of ['bets', 'myBet', 'payout', 'drank', 'maxBet', 'lastSips']) assert.ok(!(k in v), k);
  t.cleanup();
});
