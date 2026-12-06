const test = require('node:test');
const assert = require('node:assert');
const darts = require('../games/darts');
const { setup } = require('./helpers');

const { score, RINGS } = darts;
const value = (seg) => seg.n * seg.m;

// Where to aim for a segment: the middle of `n`'s wedge at radius r.
function spot(n, r) {
  const i = darts.SECTORS.indexOf(n);
  const a = (i * 18 * Math.PI) / 180;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
}
const SINGLE = 0.4;
const TRIPLE = (RINGS.tripleIn + RINGS.tripleOut) / 2;
const DOUBLE = (RINGS.doubleIn + 1) / 2;

// A perfect throw lands exactly where it's aimed (no wobble).
function throwAt(t, i, at) {
  const orig = Math.random;
  // gauss() uses cos(2π·r2), so r2 = 0.25 gives exactly 0.
  Math.random = () => 0.25;
  try {
    t.act(i, 'throw', { ...at, angle: 0, speed: 1 });
  } finally {
    Math.random = orig;
  }
}

test('the board scores like a real one', () => {
  assert.deepStrictEqual(score(0, 0), { n: 25, m: 2, label: 'Bull' });
  assert.strictEqual(score(0, -0.07).label, '25');
  assert.strictEqual(score(0, -SINGLE).label, '20');
  assert.strictEqual(score(0, -TRIPLE).label, 'T20');
  assert.strictEqual(score(0, -DOUBLE).label, 'D20');
  assert.strictEqual(score(0, -1.05).label, 'Miss');
  for (const n of [1, 6, 3, 11, 5, 19]) {
    assert.strictEqual(score(spot(n, SINGLE).x, spot(n, SINGLE).y).n, n);
    assert.strictEqual(score(spot(n, TRIPLE).x, spot(n, TRIPLE).y).label, `T${n}`);
  }
});

test('a crooked or weak flick goes astray', () => {
  const orig = Math.random;
  Math.random = () => 0.25;
  try {
    const straight = darts.land({ x: 0, y: 0 }, 0, 1, 0.06);
    assert.ok(Math.abs(straight.x) < 1e-9 && Math.abs(straight.y) < 1e-9);
    assert.ok(darts.land({ x: 0, y: 0 }, 15, 1, 0).x > 0.2); // leaned right
    assert.ok(darts.land({ x: 0, y: 0 }, 0, 0.6, 0).y > 0.2); // too soft: drops low
    assert.ok(darts.land({ x: 0, y: 0 }, 0, 1.5, 0).y < -0.2); // too hard: flies high
  } finally {
    Math.random = orig;
  }
});

test('rounds: the darts add up, the highest total after the last round wins, and nobody drinks', () => {
  const t = setup(darts, 2, { mode: 'rounds', rounds: 3 });
  throwAt(t, 0, { x: 0, y: 0 }); // bull
  throwAt(t, 0, spot(20, TRIPLE));
  throwAt(t, 0, spot(20, SINGLE));
  assert.strictEqual(t.view(0).lastTurn.total, 50 + 60 + 20);
  t.fireTimer();
  assert.strictEqual(t.room.game.phase, 'throwing');
  assert.strictEqual(t.view(0).turnId, 'p1');
  throwAt(t, 1, { x: 0, y: -1.2 }); // miss: nothing
  throwAt(t, 1, spot(1, SINGLE));
  throwAt(t, 1, spot(1, SINGLE));
  t.fireTimer(); // turn over: end of round 1
  assert.strictEqual(t.room.game.phase, 'roundEnd');
  assert.deepStrictEqual(t.room.game.total, { p0: 130, p1: 2 });
  assert.deepStrictEqual(t.view(1).roundEnd.best, ['p0']);
  assert.deepStrictEqual(t.view(1).roundEnd.leaders, ['p0']);
  t.fireTimer();
  assert.strictEqual(t.view(0).round, 2);
  assert.strictEqual(t.view(0).turnId, 'p0');
  for (let round = 2; round <= 3; round++) {
    for (const i of [0, 1]) {
      for (let d = 0; d < 3; d++) throwAt(t, i, spot(i ? 1 : 20, SINGLE));
      t.fireTimer();
    }
    t.fireTimer();
  }
  assert.strictEqual(t.view(0).winnerId, 'p0');
  assert.strictEqual(t.room.game.phase, 'over');
  assert.deepStrictEqual(t.room.game.total, { p0: 250, p1: 8 });
  assert.deepStrictEqual(t.drinks(), [0, 0], 'points only');
  t.cleanup();
});

test('301: count down, bust back to the start of the turn, finish to win', () => {
  const t = setup(darts, 2, { mode: 301 });
  t.room.game.left.p0 = 40;
  t.room.game.turnStart = 40;
  throwAt(t, 0, spot(20, SINGLE)); // 20 left
  throwAt(t, 0, spot(20, TRIPLE)); // -40: bust
  assert.strictEqual(t.room.game.left.p0, 40);
  assert.strictEqual(t.view(0).lastTurn.note, 'bust');
  t.fireTimer();
  throwAt(t, 1, spot(20, SINGLE));
  throwAt(t, 1, spot(20, SINGLE));
  throwAt(t, 1, spot(20, SINGLE));
  assert.strictEqual(t.room.game.left.p1, 241);
  t.fireTimer();
  throwAt(t, 0, spot(20, DOUBLE)); // exactly 40
  assert.strictEqual(t.room.game.phase, 'over');
  assert.strictEqual(t.view(1).winnerId, 'p0');
  assert.deepStrictEqual(t.drinks(), [0, 0], 'points only');
  t.cleanup();
});

test('double out: finishing on a single busts', () => {
  const t = setup(darts, 2, { mode: 301, doubleOut: true });
  t.room.game.left.p0 = 20;
  t.room.game.turnStart = 20;
  throwAt(t, 0, spot(20, SINGLE));
  assert.strictEqual(t.room.game.left.p0, 20);
  assert.strictEqual(t.view(0).lastTurn.note, 'bust');
  t.cleanup();
});

test('a ton in 501 gets a shout in the feed, and the game goes straight on', () => {
  const t = setup(darts, 2, { mode: 501 });
  throwAt(t, 0, spot(20, TRIPLE));
  throwAt(t, 0, spot(20, TRIPLE));
  throwAt(t, 0, spot(20, TRIPLE));
  assert.strictEqual(t.room.game.left.p0, 321);
  assert.ok(t.room.feed.some((f) => /ONE HUNDRED AND EIGHTY/.test(f.text)));
  t.fireTimer();
  assert.strictEqual(t.room.game.phase, 'throwing');
  t.room.game.left.p1 = 20;
  t.room.game.turnStart = 20;
  throwAt(t, 1, spot(20, SINGLE)); // p1 checks out and wins
  assert.strictEqual(t.view(0).winnerId, 'p1');
  assert.strictEqual(t.room.game.phase, 'over', 'no handing out: the game is over');
  assert.deepStrictEqual(t.drinks(), [0, 0]);
  t.cleanup();
});

test('around the clock: hits move you on, first round the clock wins', () => {
  const t = setup(darts, 2, { mode: 'clock' });
  throwAt(t, 0, spot(1, SINGLE));
  throwAt(t, 0, spot(2, TRIPLE));
  throwAt(t, 0, spot(20, SINGLE));
  assert.strictEqual(t.room.game.target.p0, 3);
  t.fireTimer();
  for (let i = 0; i < 3; i++) throwAt(t, 1, spot(20, SINGLE));
  assert.strictEqual(t.room.game.target.p1, 1);
  t.fireTimer();
  t.room.game.target.p0 = 21;
  throwAt(t, 0, { x: 0, y: -0.07 }); // the 25 counts as the bull
  assert.strictEqual(t.view(0).winnerId, 'p0');
  assert.strictEqual(t.room.game.phase, 'over');
  assert.deepStrictEqual(t.drinks(), [0, 0]);
  t.cleanup();
});

test('cricket: marks close numbers, extra marks score, closing them all ahead wins', () => {
  const t = setup(darts, 3, { mode: 'cricket' });
  throwAt(t, 0, spot(20, TRIPLE)); // closes 20
  throwAt(t, 0, spot(20, DOUBLE)); // 40 points
  throwAt(t, 0, spot(5, SINGLE)); // not a cricket number
  assert.strictEqual(t.room.game.points.p0, 40);
  assert.strictEqual(t.room.game.marks.p0[20], 3);
  t.fireTimer();
  for (let i = 0; i < 3; i++) throwAt(t, 1, spot(1, SINGLE));
  t.fireTimer();
  for (let i = 0; i < 3; i++) throwAt(t, 2, spot(1, SINGLE));
  t.fireTimer();
  Object.assign(t.room.game.marks.p0, { 19: 3, 18: 3, 17: 3, 16: 3, 15: 3, 25: 2 });
  throwAt(t, 0, { x: 0, y: -0.07 }); // the 25 closes the bull: all closed, and ahead
  assert.strictEqual(t.view(1).winnerId, 'p0');
  assert.strictEqual(t.room.game.phase, 'over');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0], 'points only');
  t.cleanup();
});

test('no sips anywhere: no sips option, no bank, nothing to hand out', () => {
  assert.ok(!darts.options.some((o) => o.id === 'sips'));
  assert.ok(!darts.options.find((o) => o.id === 'mode').choices.some((c) => c.value === 'drinking'));
  const text = JSON.stringify([darts.description, darts.rules, darts.options]);
  assert.doesNotMatch(text, /sip|drink|shot|\btab\b/i);
  const t = setup(darts, 2, {});
  assert.strictEqual(t.room.game.mode, 'rounds', 'Rounds is the default');
  const v = t.view(0);
  assert.ok(!('bank' in v) && !('give' in v) && !('sips' in v));
  t.cleanup();
});

test('only the thrower can aim or throw, and a thrower who leaves is skipped', () => {
  const t = setup(darts, 3, {});
  t.act(1, 'throw', { x: 0, y: 0, angle: 0, speed: 1 });
  t.act(1, 'aim', { x: 0.5, y: 0.5 });
  assert.strictEqual(t.room.game.darts.length, 0);
  assert.strictEqual(t.room.game.aim, null);
  t.act(0, 'aim', { x: 9, y: 0.2 });
  assert.deepStrictEqual(t.room.game.aim, { x: 1.4, y: 0.2 });
  t.disconnect(0);
  assert.strictEqual(t.view(1).turnId, 'p1');
  t.cleanup();
});

test('hard mode is passed to the phones', () => {
  assert.strictEqual(setup(darts, 2, {}).view(0).hard, false);
  assert.strictEqual(setup(darts, 2, { hard: true }).view(0).hard, true);
});

// Where a bot's dart lands, at normal wobble.
function botDart(t, i, skill) {
  const a = t.bot(i, skill);
  const at = darts.land(a, a.angle, a.speed, 0.06);
  return score(at.x, at.y);
}

test('bots throw only on their turn, and a Booler scores clearly more than an NPV', () => {
  const t = setup(darts, 2, { mode: 'rounds' });
  assert.strictEqual(t.bot(1, 0.9), null, 'not their turn');
  assert.strictEqual(t.bot(0, 0.9).type, 'throw');
  const avg = (skill) => {
    let total = 0;
    for (let i = 0; i < 2000; i++) total += value(botDart(t, 0, skill));
    return total / 2000;
  };
  const booler = avg(0.9);
  const npv = avg(0.25);
  assert.ok(booler > npv * 1.6, `Booler ${booler.toFixed(1)} a dart, NPV ${npv.toFixed(1)}`);
});

test('bots go for the right thing: the clock number, an open cricket number, a finish', () => {
  const t = setup(darts, 2, { mode: 'clock' });
  t.room.game.target.p0 = 7;
  let hits = 0;
  for (let i = 0; i < 500; i++) if (botDart(t, 0, 0.9).n === 7) hits++;
  assert.ok(hits > 350, `${hits}/500 on the 7`);

  const c = setup(darts, 2, { mode: 'cricket' });
  Object.assign(c.room.game.marks.p0, { 20: 3, 19: 3 });
  let on18 = 0;
  for (let i = 0; i < 500; i++) if (botDart(c, 0, 0.9).n === 18) on18++;
  assert.ok(on18 > 300, `${on18}/500 on the 18`);

  const x = setup(darts, 2, { mode: 301, doubleOut: true });
  x.room.game.left.p0 = 32;
  const finish = x.bot(0, 1);
  assert.strictEqual(score(finish.x, finish.y).label, 'D16');
});

// The throwing pad's "Perfect power" (public/pb.js) goes by the slack the game sends, so it has to
// be the slack its land() uses.
test('throwing games: a flick within PERFECT lands as a perfect one, and phones are told PERFECT', () => {
  for (const game of [darts, require('../games/beerPong'), require('../games/quarters')]) {
    const aim = game.id === 'quarters' ? 0 : { x: 0, y: 0.3 };
    const perfect = game.land(aim, 0, 1, 0);
    assert.deepStrictEqual(game.land(aim, 0, 1 + game.PERFECT * 0.95, 0), perfect, `${game.id}: just inside`);
    assert.deepStrictEqual(game.land(aim, 0, 1 - game.PERFECT * 0.95, 0), perfect, `${game.id}: just inside, soft`);
    assert.notDeepStrictEqual(game.land(aim, 0, 1 + game.PERFECT * 1.05, 0), perfect, `${game.id}: just outside`);
    const t = setup(game, 2);
    assert.strictEqual(t.view(0).perfect, game.PERFECT, `${game.id}: in the view`);
    t.cleanup();
  }
});
