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
// Nobody ever drinks, and nothing in the feed talks of it.
function noDrinks(t) {
  assert.ok(t.drinks().every((n) => n === 0), 'nobody drinks');
  const lines = t.room.feed.map((f) => f.text);
  assert.ok(lines.every((l) => !/drink|sip/i.test(l)), `no drinking in the log: ${lines.join(' | ')}`);
  assert.ok(!t.events.some((e) => /drink/i.test(e.event)), 'no drink alerts');
}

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
    // p1: 2 votes and the best cookie; p0: 1 vote; p2: none.
    assert.deepStrictEqual(g.result.earned, { p0: 100, p1: 300, p2: 0 });
    assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'just the host, to move on');
    t.act(0, 'next');
    if (r < 3) assert.strictEqual(g.round, r + 1);
  }
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.champions, ['p1']);
  assert.strictEqual(g.winnerId, 'p1');
  assert.deepStrictEqual(g.points, { p0: 300, p1: 900, p2: 0 }, 'the totals over the rounds');
  noDrinks(t);
  const v = t.view(0);
  assert.strictEqual(v.best.length, 3);
  assert.strictEqual(v.best[0].id, 'p1', "the champion's best cookie first");
  assert.ok(v.best.every((b) => b.theme && b.image.startsWith('/drawing/TEST/')));
  t.cleanup();
});

test('5 rounds when asked; the options come from the lobby (and there are no sips)', () => {
  assert.strictEqual(game.menu, 'notBool');
  assert.deepStrictEqual(game.options.map((o) => o.id), ['rounds', 'time']);
  assert.doesNotMatch([game.description, ...game.rules].join(' '), /drink|sip|shot|\btab\b/i);
  const t = setup(game, 3, { rounds: 5, time: 60, sips: 5 });
  const g = t.room.game;
  assert.strictEqual(g.rounds, 5);
  assert.strictEqual(g.time, 60);
  assert.ok(!('sips' in g) && !('give' in g));
  const v = t.view(0);
  assert.ok(!('sips' in v) && !('giving' in v));
  assert.ok(t.room.deadline - Date.now() <= 60000 && t.room.deadline - Date.now() > 55000);
  for (let r = 0; r < 5; r++) { bakeAll(t); t.fireTimer(); if (g.phase === 'reveal' && t.room.timerFn) t.fireTimer(); t.act(0, 'next'); }
  assert.strictEqual(g.phase, 'over');
  noDrinks(t);
  const bad = setup(game, 3, { rounds: '5', time: 7 });
  assert.deepStrictEqual([bad.room.game.rounds, bad.room.game.time], [3, 90], 'anything else: the defaults');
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

test("the clock: whatever's sent is judged; no cookie scores 0", () => {
  const t = setup(game, 3);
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
  // p1: 2 votes, best cookie; p0: 1; p2: no cookie, nothing (even with a vote cast).
  assert.deepStrictEqual(g.result.earned, { p0: 100, p1: 300, p2: 0 });
  assert.deepStrictEqual(g.points, { p0: 100, p1: 300, p2: 0 });
  noDrinks(t);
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

test('points: 100 a vote, +100 for the best cookie; nothing to hand out', () => {
  const t = setup(game, 4);
  const g = t.room.game;
  bakeAll(t);
  // p1: 2 votes, p2: 1, p3: 1, p0: 0.
  vote(t, 0, 'p1');
  vote(t, 2, 'p1');
  vote(t, 1, 'p3');
  vote(t, 3, 'p2');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.winners, ['p1']);
  assert.deepStrictEqual(g.result.earned, { p0: 0, p1: 300, p2: 100, p3: 100 });
  assert.strictEqual(t.room.timerFn, null, 'no clock at the reveal');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'just the host');
  t.act(1, 'give', { targetId: 'p3' });
  t.act(0, 'skipGive');
  assert.strictEqual(g.phase, 'reveal');
  const v = t.view(2);
  assert.ok(v.cookies.every((c) => typeof c.votes === 'number' && c.by));
  assert.strictEqual(v.result.earned.p1, 300);
  assert.deepStrictEqual([v.votePoints, v.bonus], [game.VOTE_POINTS, game.BEST_BONUS]);
  assert.ok(t.room.feed.some((f) => /best cookie/.test(f.text)));
  noDrinks(t);
  t.cleanup();
});

test('ties on top all get the bonus; all square, everyone does', () => {
  const t = setup(game, 4);
  const g = t.room.game;
  bakeAll(t);
  vote(t, 0, 'p1');
  vote(t, 1, 'p2');
  vote(t, 2, 'p1');
  vote(t, 3, 'p2');
  assert.deepStrictEqual(g.result.winners.sort(), ['p1', 'p2']);
  assert.deepStrictEqual(g.result.earned, { p0: 0, p1: 300, p2: 300, p3: 0 });
  assert.ok(!g.result.tied);
  t.act(0, 'next');
  bakeAll(t);
  for (let n = 0; n < 4; n++) vote(t, n, ids(t)[(n + 1) % 4]);
  assert.ok(g.result.tied);
  assert.strictEqual(g.result.winners.length, 4);
  assert.deepStrictEqual(g.result.earned, { p0: 200, p1: 200, p2: 200, p3: 200 });
  assert.deepStrictEqual(g.points, { p0: 200, p1: 500, p2: 500, p3: 200 });
  noDrinks(t);
  t.cleanup();
});

test('no votes at all: nobody gets the bonus; one cookie alone is no contest', () => {
  const t = setup(game, 3);
  const g = t.room.game;
  bakeAll(t);
  t.act(0, 'moveOn');
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(g.result.winners, []);
  assert.deepStrictEqual(g.result.earned, { p0: 0, p1: 0, p2: 0 });
  t.act(0, 'next');
  t.act(1, 'cookie', { image: PNG });
  t.fireTimer();
  assert.strictEqual(g.phase, 'reveal', 'straight to the reveal');
  assert.deepStrictEqual(g.result.earned, { p1: 0, p0: 0, p2: 0 });
  assert.deepStrictEqual(g.result.blank.sort(), ['p0', 'p2']);
  noDrinks(t);
  t.cleanup();
});

test('the champion is whoever has the most points in all, not the best single round', () => {
  const t = setup(game, 3, { rounds: 3 });
  const g = t.room.game;
  // Round 1: p0 sweeps (2 votes + bonus = 300). Rounds 2 and 3: p1 takes 2 votes and the bonus.
  bakeAll(t);
  vote(t, 1, 'p0'); vote(t, 2, 'p0'); vote(t, 0, 'p1');
  assert.deepStrictEqual(g.result.earned, { p0: 300, p1: 100, p2: 0 });
  t.act(0, 'next');
  for (let r = 2; r <= 3; r++) {
    bakeAll(t);
    vote(t, 0, 'p1'); vote(t, 2, 'p1'); vote(t, 1, 'p2');
    t.act(0, 'next');
  }
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.points, { p0: 300, p1: 700, p2: 200 });
  assert.deepStrictEqual(g.champions, ['p1']);
  assert.deepStrictEqual(g.bestOrder, ['p1', 'p0', 'p2'], 'the best cookies, the champion first');
  assert.strictEqual(g.best.p0.votes, 2);
  assert.strictEqual(game.waitingOn(t.room).length, 0);
  noDrinks(t);
  t.cleanup();
});

test('champions tied on points share the title', () => {
  const t = setup(game, 4, { rounds: 3 });
  const g = t.room.game;
  for (let r = 0; r < 3; r++) {
    bakeAll(t);
    vote(t, 0, 'p1'); vote(t, 1, 'p2'); vote(t, 2, 'p1'); vote(t, 3, 'p2');
    t.act(0, 'next');
  }
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.champions.sort(), ['p1', 'p2']);
  assert.strictEqual(g.winnerId, null);
  noDrinks(t);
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
  assert.ok(!g.result.blank.includes('p3'), "who's gone isn't counted as no cookie");
  assert.deepStrictEqual(g.result.winners.sort(), ['p1', 'p2']);
  assert.deepStrictEqual(game.waitingOn(t.room), [t.room.hostId]);
  t.cleanup();
});

test('pass and play: each baker in turn, with the clock to themselves; votes in turn, no clock', () => {
  const t = setup(game, 3, { time: 60 });
  t.room.code = 'LOCAL';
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
  assert.deepStrictEqual(g.result.blank, ['p1'], 'out of time: no cookie');
  assert.strictEqual(g.result.earned.p1, 0, 'no cookie, no points');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.act(0, 'next');
  assert.strictEqual(g.round, 2);
  noDrinks(t);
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
  assert.ok(Object.values(t.room.game.points).every((n) => n % 100 === 0));
  noDrinks(t);
  t.cleanup();
});
