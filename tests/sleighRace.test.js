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

test('six sleighs; riders on by default, one per sleigh; taking one bets the least on it', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  assert.strictEqual(game.SLEIGHS.length, 6);
  assert.strictEqual(g.jockey, true);
  t.act(1, 'bet', { sleigh: '3' });
  assert.deepStrictEqual(g.bets.p1, { pick: '3', sips: 1 });
  t.act(2, 'bet', { sleigh: '3' }); // ridden
  assert.strictEqual(g.bets.p2, undefined);
  t.act(1, 'bet', { sleigh: '3', sips: 4 }); // raised
  t.act(1, 'bet', { sleigh: '5' }); // moved: the bet goes with them
  assert.deepStrictEqual(g.bets.p1, { pick: '5', sips: 4 });
  t.act(1, 'bet', { sleigh: '9', sips: 1 });
  assert.deepStrictEqual(g.bets.p1, { pick: '5', sips: 4 });
  t.act(0, 'bet', { sleigh: '1' }).act(2, 'bet', { sleigh: '2' });
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'everyone has a sleigh: the host starts');
  t.act(1, 'startRace');
  assert.strictEqual(g.phase, 'betting', 'only the host starts it');
  t.act(0, 'startRace');
  assert.strictEqual(g.phase, 'race');
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  t.cleanup();
});

test('tapping speeds your sleigh up; left alone the reindeer ease off', () => {
  const t = setup(game, 2, { drops: false, weather: false });
  const g = t.room.game;
  t.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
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
  t.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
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
  u.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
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
  t.act(0, 'bet', { sleigh: '1' }).act(0, 'startRace').act(0, 'drop');
  assert.strictEqual(g.lastDrop, null);
  t.cleanup();
});

test('a gust pushes the whole field the same distance; frost slows one sleigh', () => {
  const t = setup(game, 2, { drops: false });
  const g = t.room.game;
  t.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
  calm(g);
  // A tailwind: everyone moves on by the same extra distance as with no wind.
  const still = setup(game, 2, { drops: false, weather: false });
  still.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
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
  u.act(0, 'bet', { sleigh: '1' }).act(0, 'startRace');
  calm(h);
  h.ticks = 1;
  h.frost = { id: '4', left: 6, last: 1 };
  for (let i = 0; i < 4; i++) game.tick(u.room, u.ctx, () => 0.5);
  assert.ok(h.vel['4'] < h.vel['3'] * 0.8, `frosted ${h.vel['4']} vs ${h.vel['3']}`);
  assert.strictEqual(u.view(0).frost, '4');
  // With wind and frost off, nothing blows up.
  const w = setup(game, 2, { weather: false });
  w.act(0, 'bet', { sleigh: '1' }).act(0, 'startRace');
  w.room.game.ticks = 30;
  for (let i = 0; i < 10; i++) game.tick(w.room, w.ctx, () => 0.01);
  assert.strictEqual(w.room.game.gust.left, 0);
  assert.strictEqual(w.room.game.frost.id, null);
  for (const x of [t, still, u, w]) x.cleanup();
});

test('first over the line wins: losers drink their bets, winners hand out, last place drinks extra', () => {
  const t = setup(game, 3, { length: 2, multiplier: 2, lastSips: 1 });
  const g = t.room.game;
  t.act(0, 'bet', { sleigh: '3', sips: 2 }).act(1, 'bet', { sleigh: '5', sips: 3 }).act(2, 'bet', { sleigh: '1', sips: 1 });
  t.act(0, 'startRace');
  calm(g);
  g.progress = { 1: 0.5, 2: 1.9, 3: 1.995, 4: 1.2, 5: 1.99, 6: 1.5 };
  g.mult = { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1 };
  // Sleighs 3 and 5 both cross: the one that got furthest wins.
  game.tick(t.room, t.ctx, () => 0.5);
  assert.strictEqual(g.winner, '3');
  assert.strictEqual(g.phase, 'payout');
  assert.strictEqual(g.lastPlaceId, '1', 'the backed sleigh furthest behind');
  // p1 drinks 3 (bet); p2 drinks 1 (bet) + 1 (last place).
  assert.deepStrictEqual(t.drinks(), [0, 3, 2]);
  assert.deepStrictEqual(g.drank, { p1: 3, p2: 2 });
  assert.deepStrictEqual(g.payout, { p0: { total: 4, done: false } });
  t.act(0, 'give', { alloc: JSON.stringify({ p1: 3, p2: 1 }) });
  assert.strictEqual(g.phase, 'results');
  assert.deepStrictEqual(t.drinks(), [0, 6, 3]);
  t.act(0, 'nextRace');
  assert.strictEqual(g.race, 2);
  assert.strictEqual(g.phase, 'betting');
  assert.deepStrictEqual(Object.values(g.progress), [0, 0, 0, 0, 0, 0]);
  // Last place off: just the bets.
  const u = setup(game, 2, { lastSips: 0 });
  u.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' }).act(0, 'startRace');
  u.room.game.progress['1'] = u.room.game.length;
  game.tick(u.room, u.ctx, () => 0.5);
  assert.deepStrictEqual(u.drinks(), [0, 1]);
  t.cleanup();
  u.cleanup();
});

test('without riders, several can back one sleigh, nobody taps, and every sleigh flies itself', () => {
  const t = setup(game, 2, { jockey: false });
  const g = t.room.game;
  t.act(0, 'bet', { sleigh: '4' }); // a bet needs its sips without riders
  assert.deepStrictEqual(g.bets, {});
  t.act(0, 'bet', { sleigh: '4', sips: 1 }).act(1, 'bet', { sleigh: '4', sips: 2 });
  t.act(0, 'startRace').act(0, 'tap').act(0, 'drop');
  assert.strictEqual(g.mult['4'], 1);
  assert.strictEqual(g.lastDrop, null);
  let ticks = 0;
  while (g.phase === 'race' && ticks++ < 1000) t.fireTimer();
  assert.ok(g.winner);
  assert.ok(g.ticks > 50 && g.ticks < 200, `race took ${g.ticks} ticks`);
  assert.ok(Object.values(g.dropped).some((d) => d.length), 'sleighs flying themselves have a go at the chimneys');
  t.cleanup();
});

test('backers can rename their sleigh; names stay unique', () => {
  const t = setup(game, 2);
  const g = t.room.game;
  t.act(0, 'style', { name: 'Nope' });
  assert.strictEqual(g.sleighs[0].name, 'The Holly Jolly');
  t.act(0, 'bet', { sleigh: '1' }).act(1, 'bet', { sleigh: '2' });
  t.act(0, 'style', { name: '  Silent   Night ' });
  assert.strictEqual(g.sleighs[0].name, 'Silent Night');
  t.act(1, 'style', { name: 'silent night' });
  assert.strictEqual(g.sleighs[1].name, 'Tinsel Express');
  t.cleanup();
});

test('bots pick a free sleigh, tap (good ones faster), drop over chimneys, and finish the race', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  for (const p of t.room.players) p.bot = 'baller';
  t.act(0, 'bet', { sleigh: '1' });
  for (let i = 0; i < 20; i++) assert.notStrictEqual(t.bot(1, 0.9).sleigh, '1');
  t.act(1, 'bet', t.bot(1, 0.9)).act(2, 'bet', t.bot(2, 0.25));
  assert.strictEqual(t.bot(0, 0.9).type, 'startRace', 'the host starts once everyone has a sleigh');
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
  const mine = g.bets.p1.pick;
  g.progress[mine] = g.chimneys[2];
  let drops = 0;
  for (let i = 0; i < 50; i++) if (t.bot(1, 0.9).type === 'drop') drops++;
  assert.ok(drops > 28, `dropped ${drops} of 50`); // about 40 expected (79% each); 28 keeps a fluke under 1 in 10,000
  g.progress[mine] = 0;
  // Played out on the bots' own moves (with time passing), the race finishes.
  const c = clock();
  try {
    let n = 0;
    while (g.phase === 'race' && n++ < 3000) {
      for (let i = 0; i < 3; i++) {
        const a = t.bot(i, [0.9, 0.6, 0.25][i]);
        if (a && a.type !== '_wait') { const { delay: d, ...move } = a; t.act(i, move.type, move); }
      }
      c.step(110);
      if (n % 3 === 0) t.fireTimer();
    }
  } finally {
    c.restore();
  }
  assert.ok(g.winner, 'someone won');
  assert.ok(Object.values(g.dropped).some((d) => d.length), 'presents went down chimneys');
  assert.ok(['payout', 'results'].includes(g.phase));
  t.cleanup();
});

test('the view has what the screens draw', () => {
  const t = setup(game, 2);
  const v = t.view(0);
  for (const k of ['sleighs', 'progress', 'vel', 'mult', 'chimneys', 'window', 'dropped', 'boost', 'gust', 'frost', 'length', 'jockey', 'drops', 'bets', 'myBet']) {
    assert.ok(k in v, k);
  }
  t.cleanup();
});
