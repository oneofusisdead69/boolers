const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { setup } = require('./helpers');
const game = require('../games/gingerbreadJudge');

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const ids = (t) => t.room.players.map((p) => p.id);

// Everyone sends a cookie.
function bakeAll(t, except = []) {
  t.room.players.forEach((p, i) => { if (!except.includes(p.id)) t.act(i, 'cookie', { image: PNG }); });
}
// Voter i votes for baker `target`'s cookie.
const vote = (t, i, target) => t.act(i, 'vote', { i: t.room.game.order.indexOf(target) });

test('a round: decorate, judge, reveal; then the next round, and the champion after the last', () => {
  const t = setup(game, 3, { rounds: 3 });
  const g = t.room.game;
  assert.strictEqual(g.phase, 'decorate');
  assert.strictEqual(g.round, 1);
  assert.ok(g.theme && typeof g.theme === 'string');
  assert.ok(t.room.deadline, 'on the clock');
  for (let r = 1; r <= 3; r++) {
    bakeAll(t);
    assert.strictEqual(g.phase, 'judge');
    assert.strictEqual(g.order.length, 3);
    vote(t, 0, 'p1').act(1, 'vote', { i: g.order.indexOf('p0') });
    vote(t, 2, 'p1');
    assert.strictEqual(g.phase, 'reveal');
    t.act(1, 'give', { targetId: 'p2' });
    t.act(0, 'next');
    if (r < 3) assert.strictEqual(g.round, r + 1);
  }
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.champions, ['p1']);
  assert.strictEqual(g.winnerId, 'p1');
  assert.strictEqual(g.points.p1, 6);
  const v = t.view(0);
  assert.strictEqual(v.best.length, 3);
  assert.strictEqual(v.best[0].id, 'p1', "the champion's best cookie first");
  assert.ok(v.best.every((b) => b.theme && b.image.startsWith('/drawing/TEST/')));
  t.cleanup();
});

test('5 rounds when asked; the options come from the lobby', () => {
  const t = setup(game, 3, { rounds: 5, time: 60, sips: 5 });
  const g = t.room.game;
  assert.strictEqual(g.rounds, 5);
  assert.strictEqual(g.time, 60);
  assert.strictEqual(g.sips, 5);
  assert.ok(t.room.deadline - Date.now() <= 60000 && t.room.deadline - Date.now() > 55000);
  for (let r = 0; r < 5; r++) { bakeAll(t); t.fireTimer(); if (g.phase === 'reveal' && t.room.timerFn) t.fireTimer(); t.act(0, 'next'); }
  assert.strictEqual(g.phase, 'over');
  const bad = setup(game, 3, { rounds: '5', time: 7, sips: 100 });
  assert.deepStrictEqual([bad.room.game.rounds, bad.room.game.time, bad.room.game.sips], [3, 90, 3], 'anything else: the defaults');
  t.cleanup();
  bad.cleanup();
});

test('cookies: only a PNG data URL, not too big, and one each', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  t.act(0, 'cookie', { image: 'javascript:alert(1)' });
  t.act(0, 'cookie', { image: 'data:image/jpeg;base64,/9j/4AAQ' });
  t.act(0, 'cookie', { image: 'data:image/png;base64,AAAA' }); // (not a PNG)
  t.act(0, 'cookie', { image: `data:image/png;base64,iVBORw0KGgo${'A'.repeat(400000)}` });
  t.act(0, 'cookie', { image: { evil: true } });
  assert.deepStrictEqual(g.drawings, {});
  t.act(0, 'cookie', { image: PNG });
  const other = game.__botCookie(0.9);
  t.act(0, 'cookie', { image: other });
  assert.strictEqual(g.drawings.p0, PNG, 'no second go');
  assert.deepStrictEqual(t.view(1).done, ['p0']);
  assert.strictEqual(t.view(0).sent, true);
  assert.deepStrictEqual(t.view(0).cookies, [], 'nobody sees a cookie before the judging');
  t.cleanup();
});

test('the tray: anonymous while judging, served as images by key, names after', () => {
  const t = setup(game, 4);
  const g = t.room.game;
  bakeAll(t);
  const v = t.view(2);
  assert.strictEqual(v.cookies.length, 4);
  assert.ok(v.cookies.every((c) => c.by === null && c.votes === null), 'no names');
  assert.strictEqual(v.cookies.filter((c) => c.mine).length, 1);
  const [, , code, key, i] = v.cookies[0].image.split('/');
  assert.strictEqual(code, 'TEST');
  assert.strictEqual(game.drawing(t.room, key, i), g.drawings[g.order[0]]);
  assert.strictEqual(game.drawing(t.room, 'stale', i), null, "an old tray's key: nothing");
  for (let n = 0; n < 4; n++) vote(t, n, ids(t)[(n + 1) % 4]);
  assert.strictEqual(g.phase, 'reveal');
  assert.ok(t.view(0).cookies.every((c) => c.by && c.votes === 1));
  t.cleanup();
});

test('pass and play: the cookies come with the view (no server to fetch them from)', () => {
  const t = setup(game, 3);
  t.room.code = 'LOCAL';
  bakeAll(t);
  assert.ok(t.view(0).cookies.every((c) => c.image === PNG));
  t.cleanup();
});

test("the clock: whatever's sent is judged; anyone without a cookie drinks", () => {
  const t = setup(game, 3, { sips: 2 });
  const g = t.room.game;
  t.act(0, 'cookie', { image: PNG }).act(1, 'cookie', { image: PNG });
  assert.strictEqual(g.phase, 'decorate');
  // (p2's pad would send itself 2.5s before the end: here it had nothing on it.)
  t.fireTimer();
  assert.strictEqual(g.phase, 'judge');
  assert.deepStrictEqual(g.order.slice().sort(), ['p0', 'p1']);
  t.act(2, 'cookie', { image: PNG });
  assert.ok(!g.drawings.p2, 'too late');
  // p2 can vote (both cookies are someone else's); p0 and p1 one each.
  vote(t, 0, 'p1').act(1, 'vote', { i: g.order.indexOf('p0') });
  vote(t, 2, 'p1');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.blank, ['p2']);
  assert.deepStrictEqual(g.result.losers, ['p0']);
  assert.deepStrictEqual(t.drinks(), [2, 0, 2]);
  t.cleanup();
});

test('auto-send: the host moves on, and pads still being iced get a last few seconds', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  t.act(0, 'cookie', { image: PNG }).act(1, 'cookie', { image: PNG });
  t.act(0, 'moveOn');
  assert.strictEqual(g.phase, 'decorate', 'not straight away');
  assert.ok(t.room.deadline - Date.now() <= 3000);
  t.act(2, 'cookie', { image: PNG }); // p2's pad sends itself as the clock runs out
  assert.strictEqual(g.phase, 'judge');
  assert.strictEqual(g.order.length, 3, "p2's cookie made it");
  t.act(1, 'moveOn');
  assert.strictEqual(g.phase, 'judge', 'only the host moves on');
  t.act(0, 'moveOn');
  assert.strictEqual(g.phase, 'reveal');
  t.cleanup();
});

test("you can't vote for your own cookie (or a cookie that isn't there)", () => {
  const t = setup(game, 3);
  const g = t.room.game;
  bakeAll(t);
  t.act(0, 'vote', { i: g.order.indexOf('p0') });
  t.act(0, 'vote', { i: 7 });
  t.act(0, 'vote', { i: 'x' });
  assert.deepStrictEqual(g.votes, {});
  assert.strictEqual(t.view(0).cookies.find((c) => c.mine).i, g.order.indexOf('p0'));
  vote(t, 0, 'p1');
  vote(t, 0, 'p2'); // (a change of heart)
  assert.strictEqual(g.votes.p0, 'p2');
  assert.strictEqual(t.view(0).myVote, g.order.indexOf('p2'));
  t.cleanup();
});

test('fewest votes drink; the winner hands out the same (lib/give.js)', () => {
  const t = setup(game, 4, { sips: 3 });
  const g = t.room.game;
  bakeAll(t);
  // p1: 2 votes, p2: 1, p3: 1, p0: 0.
  vote(t, 0, 'p1');
  vote(t, 2, 'p1');
  vote(t, 1, 'p3');
  vote(t, 3, 'p2');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.winners, ['p1']);
  assert.deepStrictEqual(g.result.losers, ['p0']);
  assert.deepStrictEqual(t.drinks(), [3, 0, 0, 0]);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1'], 'waiting on the winner');
  assert.deepStrictEqual(t.view(0).giving, ['p1']);
  t.act(2, 'give', { targetId: 'p3' });
  assert.deepStrictEqual(t.drinks(), [3, 0, 0, 0], 'only the winner gives');
  t.act(1, 'give', { targetId: 'p1' });
  assert.deepStrictEqual(t.drinks(), [3, 0, 0, 0], 'not to themselves');
  t.act(1, 'give', { alloc: JSON.stringify({ p2: 2, p3: 1 }) });
  assert.deepStrictEqual(t.drinks(), [3, 0, 2, 1]);
  t.act(1, 'give', { targetId: 'p3' });
  assert.deepStrictEqual(t.drinks(), [3, 0, 2, 1], 'once');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'then the host');
  t.cleanup();
});

test("a winner who doesn't hand out in time: at random; the host can skip the wait", () => {
  const t = setup(game, 3, { sips: 2 });
  const g = t.room.game;
  bakeAll(t);
  vote(t, 0, 'p1').act(1, 'vote', { i: g.order.indexOf('p0') });
  vote(t, 2, 'p1');
  assert.ok(t.room.timerFn, 'the give clock');
  const before = t.drinks().reduce((a, b) => a + b, 0);
  t.fireTimer();
  assert.strictEqual(t.drinks().reduce((a, b) => a + b, 0), before + 2);
  assert.strictEqual(t.drinks()[1], 0, 'none to the giver');
  assert.deepStrictEqual(t.view(0).giving, []);
  // Next round: the host skips straight past a winner's give.
  t.act(0, 'next');
  bakeAll(t);
  vote(t, 0, 'p2').act(2, 'vote', { i: g.order.indexOf('p0') });
  vote(t, 1, 'p2');
  const mid = t.drinks().reduce((a, b) => a + b, 0);
  t.act(0, 'next');
  assert.strictEqual(t.drinks().reduce((a, b) => a + b, 0), mid + 2, 'handed out at random');
  assert.strictEqual(g.round, 3);
  t.cleanup();
});

test('ties: everyone on the fewest drinks; all square and everyone drinks, nobody wins', () => {
  const t = setup(game, 4, { sips: 2 });
  const g = t.room.game;
  bakeAll(t);
  // p1: 3, p2: 1, p0: 0, p3: 0.
  vote(t, 0, 'p1');
  vote(t, 3, 'p1');
  vote(t, 1, 'p2');
  vote(t, 2, 'p1');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.losers.sort(), ['p0', 'p3']);
  assert.deepStrictEqual(t.drinks(), [2, 0, 0, 2]);
  assert.deepStrictEqual(g.result.winners, ['p1']);
  t.act(1, 'give', { targetId: 'p0' });
  t.act(0, 'next');
  const before = t.drinks();
  bakeAll(t);
  for (let n = 0; n < 4; n++) vote(t, n, ids(t)[(n + 1) % 4]);
  assert.ok(g.result.tied);
  assert.deepStrictEqual(g.result.winners, []);
  assert.deepStrictEqual(t.drinks(), before.map((n) => n + 2));
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'nobody to wait for but the host');
  t.cleanup();
});

test('two winners tied on top both hand out', () => {
  const t = setup(game, 4, { sips: 2 });
  const g = t.room.game;
  bakeAll(t);
  vote(t, 0, 'p1');
  vote(t, 1, 'p2');
  vote(t, 2, 'p1');
  vote(t, 3, 'p2');
  assert.deepStrictEqual(g.result.winners.sort(), ['p1', 'p2']);
  assert.deepStrictEqual(game.waitingOn(t.room).sort(), ['p1', 'p2']);
  t.act(1, 'give', { targetId: 'p0' }).act(2, 'give', { targetId: 'p0' });
  assert.strictEqual(t.drinks()[0], 2 + 2 + 2, 'drank for fewest, and was given 2 by each');
  t.cleanup();
});

test('no theme twice in a night, across games in the same room', () => {
  const t = setup(game, 3, { rounds: 5 });
  const seen = [t.room.game.theme];
  for (let game2 = 0; game2 < 11; game2++) {
    for (let r = 0; r < 5; r++) {
      if (game2 || r) seen.push(t.room.game.theme);
      bakeAll(t);
      t.act(0, 'moveOn');
      if (t.room.game.phase === 'reveal') t.act(0, 'next');
    }
    // A new game in the same room.
    t.room.game = { type: game.id };
    game.start(t.room, t.ctx, { rounds: 5 });
  }
  const first = seen.slice(0, game.THEMES.length);
  assert.strictEqual(new Set(first).size, first.length, `${first.length} themes, none twice`);
  assert.ok(game.THEMES.length >= 40);
  assert.ok(game.THEMES.every((th) => first.includes(th)), 'every theme came up before any repeat');
  assert.notStrictEqual(seen[game.THEMES.length], seen[game.THEMES.length - 1], 'never the last one again straight away');
  t.cleanup();
});

test("the host's own themes come up first", () => {
  const mine = ['Our host after the karaoke', 'Kevin from accounts'];
  const t = setup(game, 3, { rounds: 3, custom: { themes: mine } });
  const g = t.room.game;
  const got = [g.theme];
  bakeAll(t);
  t.act(0, 'moveOn');
  t.act(0, 'next');
  got.push(g.theme);
  assert.deepStrictEqual(got.slice().sort(), mine.slice().sort());
  bakeAll(t);
  t.act(0, 'moveOn');
  t.act(0, 'next');
  assert.ok(game.THEMES.includes(g.theme), 'then the built-in ones');
  t.cleanup();
});

test('a player leaving: nobody waits on them', () => {
  const t = setup(game, 4);
  const g = t.room.game;
  t.act(0, 'cookie', { image: PNG }).act(1, 'cookie', { image: PNG }).act(2, 'cookie', { image: PNG });
  t.disconnect(3);
  assert.strictEqual(g.phase, 'judge', "judging starts without p3's cookie");
  vote(t, 0, 'p1');
  vote(t, 1, 'p2');
  assert.strictEqual(g.phase, 'judge');
  t.disconnect(2);
  assert.strictEqual(g.phase, 'reveal', "p2's vote isn't waited for");
  assert.ok(!g.result.blank.includes('p3'), "who's gone doesn't drink");
  // p1 and p2 tied on top, but p2's gone: only p1 hands out. Then p1 leaves too: on to the host.
  assert.deepStrictEqual(g.result.winners.sort(), ['p1', 'p2']);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1']);
  t.disconnect(1);
  assert.deepStrictEqual(game.waitingOn(t.room), [t.room.hostId]);
  t.cleanup();
});

test('pass and play: each baker in turn, with the clock to themselves; votes in turn, no clock', () => {
  const t = setup(game, 3, { time: 60 });
  t.room.code = 'LOCAL';
  t.ctx.giveMs = 0;
  const g = t.room.game;
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1', 'p2']);
  t.act(0, 'cookie', { image: PNG });
  assert.ok(t.room.deadline - Date.now() > 59000, "p1's own full minute");
  t.fireTimer(); // p1 runs out with nothing
  assert.deepStrictEqual(g.blank, ['p1']);
  assert.strictEqual(g.phase, 'decorate');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p2']);
  t.act(1, 'cookie', { image: PNG });
  assert.ok(!g.drawings.p1, 'too late for p1');
  assert.strictEqual(t.bot(1), null);
  t.act(2, 'cookie', { image: PNG });
  assert.strictEqual(g.phase, 'judge');
  assert.strictEqual(t.room.timerFn, null, 'no clock on the vote');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1', 'p2'], 'everyone votes, in turn');
  vote(t, 0, 'p2').act(1, 'vote', { i: 0 });
  assert.deepStrictEqual(game.waitingOn(t.room), ['p2']);
  vote(t, 2, 'p0');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.blank, ['p1'], 'out of time: no cookie, drinks');
  t.cleanup();
});

test("bots ice a real see-through PNG the game takes, and vote (never their own)", () => {
  const t = setup(game, 4);
  const g = t.room.game;
  for (const p of t.room.players.slice(1)) p.bot = 'baller';
  for (const skill of [0.9, 0.25]) {
    const image = game.__botCookie(skill);
    const png = Buffer.from(image.split(',')[1], 'base64');
    assert.strictEqual(png.readUInt32BE(16), 200);
    assert.ok(png.includes('tRNS'), 'see-through');
    const idat = png.indexOf('IDAT');
    assert.strictEqual(zlib.inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4))).length, 200 * 201);
  }
  for (let i = 1; i < 4; i++) { const a = t.bot(i, 0.9); t.act(i, a.type, a); }
  assert.strictEqual(Object.keys(g.drawings).length, 3);
  t.act(0, 'cookie', { image: PNG });
  assert.strictEqual(g.phase, 'judge');
  for (let n = 0; n < 20; n++) {
    const a = t.bot(2, 0.5);
    assert.notStrictEqual(g.order[a.i], 'p2', 'never its own');
  }
  t.cleanup();
});

test('bots alone finish the game', () => {
  const t = setup(game, 3);
  for (const p of t.room.players) p.bot = 'npc';
  for (let n = 0; n < 500 && t.room.game.phase !== 'over'; n++) {
    let moved = false;
    for (let i = 0; i < 3; i++) {
      const a = t.bot(i, 0.5);
      if (a) { t.act(i, a.type, a); moved = true; }
    }
    if (!moved && t.room.timerFn) t.fireTimer();
  }
  assert.strictEqual(t.room.game.phase, 'over');
  assert.strictEqual(t.view(0).best.length, 3);
  t.cleanup();
});
