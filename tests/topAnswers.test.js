const test = require('node:test');
const assert = require('node:assert');
const { setup, makeRoom } = require('./helpers');
const { createContext } = require('../lib/context');
const { parseQuestion } = require('../lib/topAnswersParse');
const { QUESTIONS, DARK, HOUSE, CATEGORIES } = require('../lib/topAnswersQuestions');
const { VENUES } = require('../lib/jeopardyQuestions');
const game = require('../games/topAnswers');

// The board every test plays: shares 30, 20, 15, 12, 10, 8 (95 in all).
const XMAS = 'Name something people bring to a Christmas party: Wine=30|vino|red wine; Mince pies=20|mince pie; Presents=15|gifts; Chocolates=12|chocolate; Crackers=10|christmas crackers; Christmas jumper=8|jumper';

// Two teams: p0, p1 (Red) v p2, p3 (Blue); started, with the XMAS board.
function start(n = 4, options = {}, { teams = null } = {}) {
  const t = setup(game, n, options);
  const g = t.room.game;
  g.teams = teams || (n === 2 ? [['p0'], ['p1']] : [t.room.players.filter((_, i) => i < n / 2).map((p) => p.id), t.room.players.filter((_, i) => i >= n / 2).map((p) => p.id)]);
  t.act(0, 'go');
  board(t);
  return t;
}
// Puts a known question on the board (as if it had been drawn).
function board(t, line = XMAS) {
  const g = t.room.game;
  g.q = { id: 'test', cat: 'test', catName: 'Test', emoji: '🧪', ...parseQuestion(line) };
  g.flipped = g.q.answers.map(() => null);
  g.pot = 0;
}
const i = (t, id) => t.room.players.findIndex((p) => p.id === id);
const say = (t, id, text) => t.act(i(t, id), 'answer', { text });
const g = (t) => t.room.game;
// Through the face-off to p0's team in control and playing (p0 buzzes, says the top answer, plays).
function toPlay(t, { choice = 'play' } = {}) {
  t.fireTimer(); // the question, then the buzzers
  const red = g(t).face.ids[0];
  t.act(i(t, red), 'buzz');
  say(t, red, 'wine');
  assert.strictEqual(g(t).phase, 'decide');
  t.act(i(t, red), 'decide', { choice });
  return t;
}
const noDrinks = (t) => {
  assert.ok(!t.room.feed.some((f) => /drink|\bsips?\b/i.test(f.text)), `no drinking in the log: ${t.room.feed.map((f) => f.text).join(' | ')}`);
  assert.deepStrictEqual(t.drinks(), t.room.players.map(() => 0));
  assert.ok(!t.events.some((e) => e.event === 'drink'));
};

// ---------- The setup ----------

test('a (Not) Bool game: points only, best with a TV, next to Jeopardy', () => {
  assert.strictEqual(game.menu, 'notBool');
  assert.strictEqual(game.bestWithTv, true);
  assert.strictEqual(game.minPlayers, 2);
  assert.ok(game.order > require('../games/jeopardy').order);
  assert.ok(!/drink|sip|shot|beer/i.test(`${game.description} ${game.rules.join(' ')} ${JSON.stringify(game.options)}`));
});

test('teams: dealt in two, the host moves people about and starts', () => {
  const t = setup(game, 5);
  const x = g(t);
  assert.strictEqual(x.phase, 'teams');
  assert.strictEqual(x.teams.length, 2);
  assert.deepStrictEqual(x.teams.map((tm) => tm.length).sort(), [2, 3]);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  const who = x.teams[0][0];
  t.act(1, 'move', { targetId: who }); // not the host: nothing
  assert.ok(x.teams[0].includes(who));
  t.act(0, 'move', { targetId: who });
  assert.ok(x.teams[1].includes(who));
  t.act(0, 'go');
  assert.strictEqual(x.phase, 'faceoff');
  assert.strictEqual(x.round, 1);
  t.cleanup();
});

test('a late joiner goes on the smaller team', () => {
  const t = start(3);
  t.room.players.push({ id: 'p9', name: 'Late', connected: true, drinks: 0 });
  game.onJoin(t.room, t.room.players[3], t.ctx);
  assert.ok(g(t).teams.some((tm) => tm.includes('p9')));
  assert.deepStrictEqual(g(t).teams.map((tm) => tm.length), [2, 2]);
  t.cleanup();
});

// ---------- Face-off ----------

test('face-off: the #1 answer takes control straight away', () => {
  const t = start();
  assert.strictEqual(g(t).face.stage, 'read');
  assert.deepStrictEqual(g(t).face.ids, ['p0', 'p2']);
  t.fireTimer();
  assert.strictEqual(g(t).face.stage, 'buzz');
  t.act(1, 'buzz'); // not at the buzzer
  assert.strictEqual(g(t).face.stage, 'buzz');
  t.act(2, 'buzz');
  assert.strictEqual(g(t).face.answering, 'p2');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p2']);
  say(t, 'p0', 'wine'); // not theirs to answer
  assert.strictEqual(g(t).pot, 0);
  say(t, 'p2', 'Vino!');
  assert.strictEqual(g(t).phase, 'decide');
  assert.strictEqual(g(t).control, 1);
  assert.strictEqual(g(t).pot, 30);
  assert.strictEqual(g(t).face.decider, 'p2');
  t.cleanup();
});

test('face-off: otherwise the higher-ranked answer wins control (both go on the board)', () => {
  const t = start();
  t.fireTimer();
  t.act(0, 'buzz');
  say(t, 'p0', 'presents'); // #3
  assert.strictEqual(g(t).face.answering, 'p2');
  say(t, 'p2', 'mince pie'); // #2
  assert.strictEqual(g(t).phase, 'decide');
  assert.strictEqual(g(t).control, 1);
  assert.strictEqual(g(t).pot, 35);
  t.cleanup();

  const u = start();
  u.fireTimer();
  u.act(2, 'buzz');
  say(u, 'p2', 'crackers'); // #5
  say(u, 'p0', 'nothing like it'); // a miss
  assert.strictEqual(g(u).control, 1, 'a hit beats a miss');
  u.cleanup();
});

test('face-off: neither on the board, the buzzers open again once, then the team that buzzed first', () => {
  const t = start();
  t.fireTimer();
  t.act(2, 'buzz'); // Blue first
  say(t, 'p2', 'socks');
  say(t, 'p0', 'a dog');
  assert.strictEqual(g(t).phase, 'faceoff');
  assert.strictEqual(g(t).face.pass, 2);
  assert.strictEqual(g(t).face.stage, 'read');
  t.fireTimer();
  t.act(0, 'buzz'); // Red's first this time, but it's the first buzz that counts
  say(t, 'p0', 'umbrella');
  say(t, 'p2', 'hats');
  assert.strictEqual(g(t).phase, 'decide');
  assert.strictEqual(g(t).control, 1);
  assert.strictEqual(g(t).pot, 0);
  t.cleanup();
});

test('face-off: nobody buzzes, one of them answers anyway; out of time is a miss', () => {
  const t = start();
  t.fireTimer();
  t.fireTimer(); // the buzzers close
  assert.strictEqual(g(t).face.stage, 'answer');
  const first = g(t).face.answering;
  t.fireTimer(); // out of time
  assert.notStrictEqual(g(t).face.answering, first);
  t.cleanup();
});

test('face-off: a repeat of the first answer is a miss', () => {
  const t = start();
  t.fireTimer();
  t.act(0, 'buzz');
  say(t, 'p0', 'gifts');
  say(t, 'p2', 'presents');
  assert.strictEqual(g(t).control, 0);
  assert.strictEqual(g(t).pot, 15);
  t.cleanup();
});

// ---------- Play or pass ----------

test('play or pass: pass hands the board over; the clock defaults to play', () => {
  const t = start();
  toPlay(t, { choice: 'pass' });
  assert.strictEqual(g(t).phase, 'play');
  assert.strictEqual(g(t).control, 1);
  assert.ok(['p2', 'p3'].includes(g(t).turnId));
  t.cleanup();

  const u = start();
  u.fireTimer();
  u.act(0, 'buzz');
  say(u, 'p0', 'wine');
  u.act(1, 'decide', { choice: 'pass' }); // only the face-off winner decides
  assert.strictEqual(g(u).phase, 'decide');
  u.fireTimer();
  assert.strictEqual(g(u).phase, 'play');
  assert.strictEqual(g(u).control, 0);
  u.cleanup();
});

// ---------- Playing the board ----------

test('the board: right answers flip and fill the pot, turns rotate, wrong ones and repeats strike', () => {
  const t = start();
  toPlay(t);
  assert.strictEqual(g(t).turnId, 'p0');
  say(t, 'p0', 'chocolate');
  assert.strictEqual(g(t).pot, 42);
  assert.strictEqual(g(t).turnId, 'p1');
  say(t, 'p1', 'red wine'); // already up
  assert.strictEqual(g(t).strikes, 1);
  assert.strictEqual(g(t).pot, 42);
  assert.strictEqual(g(t).turnId, 'p0');
  say(t, 'p0', 'tinsel');
  assert.strictEqual(g(t).strikes, 2);
  t.fireTimer(); // out of time: a strike too
  assert.strictEqual(g(t).phase, 'steal');
  const v = game.view(t.room, t.player(0));
  assert.strictEqual(v.strikes, 3);
  assert.strictEqual(v.board.slots.filter(Boolean).length, 2, 'the rest stay hidden');
  t.cleanup();
});

test('three strikes: a steal that hits takes the whole pot (and its own answer)', () => {
  const t = start();
  toPlay(t);
  say(t, 'p0', 'presents');
  for (const w of ['a', 'b', 'c']) say(t, g(t).turnId, `nope ${w}`);
  assert.strictEqual(g(t).phase, 'steal');
  assert.strictEqual(g(t).stealId, 'p2');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p2']);
  say(t, 'p3', 'crackers'); // not the one typing
  assert.strictEqual(g(t).phase, 'steal');
  say(t, 'p2', 'Christmas crackers');
  assert.strictEqual(g(t).phase, 'roundEnd');
  assert.deepStrictEqual(g(t).scores, [0, 55]);
  assert.strictEqual(g(t).result.how, 'steal');
  noDrinks(t);
  t.cleanup();
});

test('three strikes: a steal that misses leaves the pot with the team in control', () => {
  const t = start();
  toPlay(t);
  for (const w of ['a', 'b', 'c']) say(t, g(t).turnId, `nope ${w}`);
  say(t, 'p2', 'reindeer');
  assert.deepStrictEqual(g(t).scores, [30, 0]);
  assert.strictEqual(g(t).result.how, 'held');
  // Then the rest of the board is shown.
  assert.ok(game.view(t.room, t.player(3)).board.slots.every(Boolean));
  t.cleanup();
});

test('clearing the board wins the pot outright', () => {
  const t = start();
  toPlay(t);
  for (const w of ['mince pies', 'presents', 'chocolates', 'crackers', 'jumper']) say(t, g(t).turnId, w);
  assert.strictEqual(g(t).phase, 'roundEnd');
  assert.strictEqual(g(t).result.how, 'clear');
  assert.deepStrictEqual(g(t).scores, [95, 0]);
  t.cleanup();
});

test('a player who leaves mid-turn: the turn passes on to a teammate', () => {
  const t = start();
  toPlay(t);
  assert.strictEqual(g(t).turnId, 'p0');
  t.disconnect(0);
  assert.strictEqual(g(t).turnId, 'p1');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1']);
  say(t, 'p1', 'mince pies');
  assert.strictEqual(g(t).turnId, 'p1', 'p1 is all Red has left');
  t.cleanup();
});

test('a face-off player who leaves is replaced by a teammate', () => {
  const t = start();
  t.fireTimer();
  t.act(2, 'buzz');
  t.disconnect(2);
  assert.strictEqual(g(t).face.answering, 'p3');
  say(t, 'p3', 'wine');
  assert.strictEqual(g(t).control, 1);
  t.cleanup();
});

// ---------- Rounds ----------

// Plays the current round out: control to Red, Red clears the board.
function clearRound(t) {
  board(t);
  toPlay(t);
  for (const w of ['mince pies', 'presents', 'chocolates', 'crackers', 'jumper']) say(t, g(t).turnId, w);
  assert.strictEqual(g(t).phase, 'roundEnd');
  t.fireTimer();
}

test('rounds: three by default, the last worth double, then the Lightning Round', () => {
  const t = start();
  clearRound(t);
  assert.strictEqual(g(t).round, 2);
  clearRound(t);
  assert.strictEqual(g(t).round, 3);
  assert.ok(g(t).house, 'the last round is the house round');
  assert.strictEqual(game.view(t.room, t.player(0)).mult, 2);
  board(t);
  toPlay(t);
  for (const w of ['mince pies', 'presents', 'chocolates', 'crackers', 'jumper']) say(t, g(t).turnId, w);
  assert.strictEqual(g(t).result.award, 190);
  assert.deepStrictEqual(g(t).scores, [95 + 95 + 190, 0]);
  t.fireTimer();
  assert.strictEqual(g(t).phase, 'lightning');
  t.cleanup();
});

test('options: 5 rounds; normal last round; a Quick game is 2 rounds and no Lightning Round', () => {
  const t = start(4, { length: 5, double: false });
  for (let r = 1; r < 5; r++) clearRound(t);
  assert.strictEqual(g(t).round, 5);
  assert.strictEqual(game.view(t.room, t.player(0)).mult, 1);
  t.cleanup();
  const q = start(4, { length: 2 });
  assert.strictEqual(g(q).lightningOn, false);
  clearRound(q);
  clearRound(q);
  assert.strictEqual(g(q).phase, 'over');
  assert.deepStrictEqual(g(q).winTeams, [0]);
  assert.deepStrictEqual(g(q).winners, ['p0', 'p1']);
  assert.deepStrictEqual(game.waitingOn(q.room), []);
  noDrinks(q);
  q.cleanup();
});

// ---------- The Lightning Round ----------

const LR = [
  'Name a fruit: Apple=40|apples; Banana=30|bananas; Orange=20|oranges; Grapes=10|grape',
  'Name a pet: Dog=50|puppy; Cat=30|kitten; Fish=15|goldfish; Rabbit=5|bunny',
  'Name a colour: Red=40; Blue=35; Green=15; Yellow=10',
  'Name something in a room: Table=40; Chair=30; Lamp=20; Rug=10',
  'Name a sport: Football=45|soccer; Tennis=30; Golf=15; Rugby=10',
].map((line, n) => ({ id: `lr${n}`, cat: 'test', ...parseQuestion(line) }));

function toLightning(t) {
  clearRound(t);
  clearRound(t);
  clearRound(t);
  assert.strictEqual(g(t).phase, 'lightning');
  g(t).lr.qs = LR;
  t.fireTimer(); // the intro
  assert.strictEqual(g(t).lr.stage, 'play');
}

test('Lightning Round: two of the team in front, five questions each; shares add up; 200+ is a bonus', () => {
  const t = start();
  toLightning(t);
  const lr = g(t).lr;
  assert.strictEqual(lr.team, 0);
  assert.deepStrictEqual(lr.ids.slice().sort(), ['p0', 'p1']);
  const [a, b] = lr.ids;
  assert.deepStrictEqual(game.waitingOn(t.room), [a]);
  const before = g(t).scores[0];
  say(t, b, 'apple'); // not their go
  assert.strictEqual(lr.n, 0);
  say(t, a, 'apple'); // 40
  t.act(i(t, a), 'lrSkip'); // pet: back to it later
  say(t, a, 'red'); // 40
  say(t, a, 'sofa'); // 0
  say(t, a, 'footbal'); // 45 (a typo)
  assert.strictEqual(lr.idx, 1, 'the skipped one comes round again');
  say(t, a, 'dog'); // 50
  assert.strictEqual(lr.stage, 'between');
  t.fireTimer();
  assert.strictEqual(lr.stage, 'play');
  assert.strictEqual(lr.part, 1);
  assert.deepStrictEqual(game.waitingOn(t.room), [b]);
  // The second player can't repeat an answer: "try again", same question.
  say(t, b, 'Apples');
  assert.strictEqual(lr.idx, 0);
  assert.ok(lr.dup);
  assert.strictEqual(game.view(t.room, t.room.players[i(t, b)]).lr.dup.text, 'Apples');
  say(t, b, 'banana'); // 30
  assert.strictEqual(lr.idx, 1);
  assert.strictEqual(lr.dup, null);
  say(t, b, 'cat'); // 30
  // The first player's answers are covered while the second plays.
  assert.ok(game.view(t.room, t.player(2)).lr.answers[0].every((x) => x.covered));
  t.fireTimer(); // out of time
  assert.strictEqual(lr.stage, 'done');
  assert.strictEqual(lr.total, 40 + 40 + 45 + 50 + 30 + 30);
  assert.strictEqual(lr.bonus, game.LR_BONUS);
  assert.strictEqual(g(t).scores[0], before + lr.total + game.LR_BONUS);
  t.fireTimer();
  assert.strictEqual(g(t).phase, 'over');
  noDrinks(t);
  t.cleanup();
});

test('Lightning Round: under 200 is no bonus; a one-player team plays both halves', () => {
  const t = start(2);
  toLightning(t);
  const lr = g(t).lr;
  assert.deepStrictEqual(lr.ids, ['p0', 'p0']);
  say(t, 'p0', 'grapes');
  t.fireTimer();
  t.fireTimer();
  say(t, 'p0', 'grape'); // the same answer again
  assert.ok(lr.dup);
  say(t, 'p0', 'orange');
  t.fireTimer();
  assert.strictEqual(lr.total, 30);
  assert.strictEqual(lr.bonus, 0);
  t.cleanup();
});

// ---------- The host's override ----------

test('host: accept a fair answer the matcher missed (as the slot they pick)', () => {
  const t = start();
  toPlay(t);
  say(t, 'p0', 'mulled cider');
  assert.strictEqual(g(t).strikes, 1);
  const v = game.view(t.room, t.player(0));
  assert.strictEqual(v.review.text, 'mulled cider');
  assert.ok(v.review.options.every((o) => o.i !== 0), 'not as an answer already up');
  assert.strictEqual(game.view(t.room, t.player(2)).review, null, 'only the host sees it');
  t.act(2, 'accept', { slot: 3 }); // not the host
  assert.strictEqual(g(t).strikes, 1);
  t.act(0, 'accept', { slot: '3' });
  assert.strictEqual(g(t).strikes, 0);
  assert.strictEqual(g(t).pot, 42);
  assert.ok(g(t).flipped[3]);
  assert.strictEqual(g(t).turnId, 'p1', 'play carried on meanwhile');
  t.act(0, 'reject'); // once only
  assert.strictEqual(g(t).pot, 42);
  t.cleanup();
});

test('host: reject a match that was wrong (it is a strike), and a third one gives the steal', () => {
  const t = start();
  toPlay(t);
  say(t, 'p0', 'jumper cables');
  assert.strictEqual(g(t).pot, 38);
  t.act(0, 'reject');
  assert.strictEqual(g(t).pot, 30);
  assert.strictEqual(g(t).strikes, 1);
  assert.ok(!g(t).flipped[5]);
  say(t, 'p1', 'x1');
  say(t, 'p0', 'jumper');
  t.act(0, 'reject');
  assert.strictEqual(g(t).phase, 'steal');
  t.cleanup();
});

test('host: undo the steal-causing strike, the board-clearing match, and a steal', () => {
  const t = start();
  toPlay(t);
  for (const w of ['x1', 'x2', 'mulled wine']) say(t, g(t).turnId, w);
  assert.strictEqual(g(t).phase, 'steal');
  // ("mulled wine" matched wine, already up: a repeat. Not on the board as anything else.)
  t.act(0, 'accept', { slot: 4 });
  assert.strictEqual(g(t).phase, 'play');
  assert.strictEqual(g(t).strikes, 2);
  t.cleanup();

  const u = start();
  toPlay(u);
  for (const w of ['mince pies', 'presents', 'chocolates', 'crackers', 'jumper']) say(u, g(u).turnId, w);
  assert.deepStrictEqual(g(u).scores, [95, 0]);
  u.act(0, 'reject');
  assert.strictEqual(g(u).phase, 'play');
  assert.deepStrictEqual(g(u).scores, [0, 0]);
  assert.strictEqual(g(u).pot, 87);
  u.cleanup();

  const v = start();
  toPlay(v);
  for (const w of ['x1', 'x2', 'x3']) say(v, g(v).turnId, w);
  say(v, 'p2', 'champagne');
  assert.deepStrictEqual(g(v).scores, [30, 0]);
  v.act(0, 'accept', { slot: 1 });
  assert.deepStrictEqual(g(v).scores, [0, 50]);
  assert.strictEqual(g(v).result.how, 'steal');
  v.cleanup();
});

test('host: overrule a face-off answer (the latest one)', () => {
  const t = start();
  t.fireTimer();
  t.act(2, 'buzz');
  say(t, 'p2', 'claret'); // a miss: p0's turn to answer
  assert.strictEqual(g(t).face.answering, 'p0');
  t.act(0, 'accept', { slot: 0 }); // "claret" counts as Wine: #1, control straight away
  assert.strictEqual(g(t).phase, 'decide');
  assert.strictEqual(g(t).control, 1);
  assert.strictEqual(g(t).pot, 30);
  t.cleanup();

  const u = start();
  u.fireTimer();
  u.act(0, 'buzz');
  say(u, 'p0', 'presents'); // #3
  say(u, 'p2', 'mince pies'); // #2: Blue's
  assert.strictEqual(g(u).control, 1);
  u.act(0, 'reject'); // it wasn't: Red's #3 wins
  assert.strictEqual(g(u).phase, 'decide');
  assert.strictEqual(g(u).control, 0);
  assert.strictEqual(g(u).pot, 15);
  u.cleanup();
});

test('host: the window closes after a few seconds', () => {
  const t = start();
  toPlay(t);
  say(t, 'p0', 'mulled cider');
  g(t).last.until = Date.now() - 1;
  t.act(0, 'accept', { slot: 2 });
  assert.strictEqual(g(t).strikes, 1);
  assert.strictEqual(game.view(t.room, t.player(0)).review, null);
  t.cleanup();
});

// ---------- Questions ----------

test('the bank: 300+ questions over 15+ categories, house sets for every venue, an after-dark set', () => {
  assert.ok(QUESTIONS.length >= 300, `${QUESTIONS.length} questions`);
  assert.ok(Object.keys(CATEGORIES).length >= 15);
  for (const [, c] of Object.entries(CATEGORIES)) assert.ok(c.q.length >= 12, c.name);
  assert.ok(DARK.length >= 45);
  assert.deepStrictEqual(Object.keys(HOUSE).sort(), Object.keys(VENUES).sort());
  for (const [v, list] of Object.entries(HOUSE)) assert.ok(list.length >= 5 && list.length <= 8, v);
  const all = [...QUESTIONS, ...DARK, ...Object.values(HOUSE).flat()];
  assert.strictEqual(new Set(all.map((q) => q.id)).size, all.length);
  assert.strictEqual(new Set(all.map((q) => q.q.toLowerCase())).size, all.length - 0, 'no question twice');
  const sizes = new Set();
  let aliased = 0;
  let answers = 0;
  for (const q of all) {
    assert.ok(q.answers.length >= 4 && q.answers.length <= 8, `${q.id}: ${q.answers.length} answers`);
    sizes.add(q.answers.length);
    const shares = q.answers.map((a) => a.share);
    assert.ok(shares.every((x, k) => !k || shares[k - 1] >= x), `${q.id}: best first`);
    assert.ok(shares.reduce((n, x) => n + x, 0) <= 100, `${q.id}: under 100`);
    assert.ok(shares[0] >= 20 && shares[0] <= 60, `${q.id}: top answer ${shares[0]}`);
    for (const a of q.answers) { answers += 1; if (a.aliases.length) aliased += 1; }
    // Nothing to drink, anywhere.
    assert.ok(!/drink|\bsips?\b/i.test(`${q.q} ${q.answers.map((a) => a.label).join(' ')}`), `${q.id}: no drinking`);
  }
  assert.deepStrictEqual([...sizes].sort(), [4, 5, 6, 7, 8], 'boards of every size');
  assert.ok(aliased / answers > 0.85, `most answers have aliases (${aliased}/${answers})`);
});

test('no question twice in a room’s night, and no category twice in a row', () => {
  const t = setup(game, 4);
  const seen = new Set();
  for (let n = 0; n < 4; n++) {
    t.room.game = { type: 'topAnswers' };
    game.start(t.room, t.ctx, {});
    const x = g(t);
    for (let r = 0; r < 8; r++) {
      const q = game.__draw(t.room, x.pool, x);
      assert.ok(!seen.has(q.id), `${q.id} again`);
      seen.add(q.id);
      if (r) assert.notStrictEqual(x.cats[r], x.cats[r - 1]);
    }
    // Spread: eight draws, eight different categories.
    assert.strictEqual(new Set(x.cats).size, 8);
  }
  assert.strictEqual(t.room.topAnswersSeen.length, 32);
  t.cleanup();
});

test('the house round is the venue’s own', () => {
  const t = setup(game, 4);
  t.room.style = 'christmas';
  t.room.game = { type: 'topAnswers' };
  game.start(t.room, t.ctx, { length: 2 });
  g(t).teams = [['p0', 'p1'], ['p2', 'p3']];
  t.act(0, 'go');
  clearRound(t);
  assert.ok(g(t).q.id.startsWith('venue:christmas:'), g(t).q.id);
  t.cleanup();
});

test('after dark: off by default, in the mix when it is on', () => {
  const t = setup(game, 4);
  assert.ok(!g(t).pool.some((q) => q.cat === 'dark'));
  t.cleanup();
  const u = setup(game, 4, { dark: true });
  assert.ok(u.room.game.pool.some((q) => q.cat === 'dark'));
  u.cleanup();
});

test('custom questions: parsed leniently, bad lines dropped, played first', () => {
  const lines = ['Name a thing in a shed: Lawnmower=40|mower; Spiders=30; Bikes', 'rubbish line', 'Too few: a; b'];
  assert.strictEqual(game.__customQuestions(lines).length, 1);
  const { clean } = require('../lib/custom');
  const custom = clean(game.custom, { questions: lines });
  const t = setup(game, 4, { custom });
  g(t).teams = [['p0', 'p1'], ['p2', 'p3']];
  t.act(0, 'go');
  assert.strictEqual(g(t).q.q, 'Name a thing in a shed');
  assert.deepStrictEqual(g(t).q.answers.map((a) => a.label), ['Lawnmower', 'Spiders', 'Bikes']);
  t.fireTimer();
  t.act(0, 'buzz');
  say(t, 'p0', 'mower');
  assert.strictEqual(g(t).pot, 40);
  t.cleanup();
});

// ---------- Bots, pass and play ----------

test('bots play a whole game, and nobody drinks', () => {
  for (const [n, skill] of [[2, 0.9], [4, 0.25], [6, 0.6]]) {
    const t = setup(game, n);
    for (const p of t.room.players) p.bot = 'baller';
    for (let step = 0; step < 4000 && g(t).phase !== 'over'; step++) {
      let moved = false;
      for (let k = 0; k < n; k++) {
        const a = t.bot(k, skill);
        if (!a) continue;
        const { delay, ...move } = a;
        assert.ok(delay === undefined || delay < 15000);
        const before = JSON.stringify(g(t));
        game.handle(t.room, t.room.players[k], move, t.ctx);
        if (JSON.stringify(g(t)) !== before) moved = true;
      }
      if (!moved) t.fireTimer();
    }
    assert.strictEqual(g(t).phase, 'over', `${n} bots at ${skill}`);
    assert.ok(g(t).scores.some((x) => x > 0));
    noDrinks(t);
    t.cleanup();
  }
});

test('bots: good ones usually find top answers, bad ones often strike', () => {
  const t = start();
  toPlay(t);
  let hits = { good: 0, bad: 0 };
  const x = g(t);
  for (let k = 0; k < 200; k++) {
    x.seed = `s${k}`;
    x.flipped = x.q.answers.map(() => null);
    const good = t.bot(0, 0.9);
    const bad = t.bot(0, 0.25);
    const m = (a) => require('../lib/answerMatch').match(a.text, x.q.answers, { question: x.q.q });
    if (m(good)?.index === 0 || m(good)?.index === 1) hits.good += 1;
    if (m(bad)) hits.bad += 1;
  }
  assert.ok(hits.good > 100, `good bots: ${hits.good}/200 in the top two`);
  assert.ok(hits.bad < 140, `bad bots: ${hits.bad}/200 on the board`);
  t.cleanup();
});

test('pass and play: no buzzer race, the two answer in turn; no clock on typing; the Lightning Round waits for Go', () => {
  const room = makeRoom(4);
  const ctx = createContext({ emit: () => {}, broadcast: () => {}, giveMs: 0, menuOf: () => 'notBool' });
  room.game = { type: 'topAnswers' };
  game.start(room, ctx, {});
  const x = room.game;
  assert.strictEqual(x.relaxed, true);
  x.teams = [['p0', 'p1'], ['p2', 'p3']];
  game.handle(room, room.players[0], { type: 'go' }, ctx);
  const t = { room, ctx, fireTimer() { room.timerFn(); }, act(k, type, data = {}) { game.handle(room, room.players[k], { type, ...data }, ctx); } };
  board(t);
  t.fireTimer(); // the question's on screen, then straight to the first answer
  assert.strictEqual(x.face.stage, 'answer');
  const first = x.face.answering;
  assert.strictEqual(first, x.face.ids[x.face.first]);
  assert.deepStrictEqual(game.waitingOn(room), [first]);
  assert.strictEqual(room.timer, null, 'no clock while typing');
  t.act(room.players.findIndex((p) => p.id === first), 'answer', { text: 'presents' });
  const second = x.face.answering;
  assert.notStrictEqual(second, first);
  assert.deepStrictEqual(game.waitingOn(room), [second]);
  t.act(room.players.findIndex((p) => p.id === second), 'answer', { text: 'crackers' });
  assert.strictEqual(x.phase, 'decide');
  assert.strictEqual(x.control, x.face.answers[0].team, 'the higher-ranked (earlier) answer');
  assert.strictEqual(room.timer, null);
  // The phone goes to whoever the game waits on: the decider, then each guesser in turn.
  t.act(room.players.findIndex((p) => p.id === x.face.decider), 'decide', { choice: 'play' });
  const guesser = game.waitingOn(room)[0];
  assert.ok(x.teams[x.control].includes(guesser));
  assert.strictEqual(room.timer, null);
  // The Lightning Round: the clock starts when its player taps Go.
  x.round = x.roundsTotal;
  x.phase = 'roundEnd';
  x.lightningOn = true;
  t.fireTimer = () => room.timerFn();
  game.check(room, ctx); // (no timer yet: moves on)
  assert.strictEqual(x.phase, 'lightning');
  t.fireTimer();
  assert.strictEqual(x.lr.stage, 'ready');
  const lp = x.lr.ids[0];
  assert.deepStrictEqual(game.waitingOn(room), [lp]);
  t.act(room.players.findIndex((p) => p.id === lp), 'lrGo');
  assert.strictEqual(x.lr.stage, 'play');
  assert.ok(room.timer);
  ctx.clearTimer(room);
});

test('views: the hidden answers stay hidden until the round ends', () => {
  const t = start();
  t.fireTimer();
  const v = game.view(t.room, t.player(1));
  assert.ok(v.board.slots.every((x) => x === null));
  assert.strictEqual(v.board.slots.length, 6);
  assert.ok(!JSON.stringify(v).includes('Mince'));
  t.cleanup();
});
