const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const game = require('../games/jeopardy');
const { CATEGORIES, VENUES, venueOf } = require('../lib/jeopardyQuestions');
const { HARD_CATEGORIES, HARD_VENUES } = require('../lib/jeopardyHard');
const ROOM_STYLES = require('../lib/roomStyles');

// A game past the vote, on the board, with p0 picking and no Daily Double unless asked for.
function ready(players = 3, options = {}, { dd = false } = {}) {
  const t = setup(game, players, options);
  for (let i = 0; i < players; i++) t.act(i, 'lockIn', { picks: '0,1,2,3,4' });
  assert.strictEqual(t.room.game.phase, 'voted');
  t.fireTimer();
  assert.strictEqual(t.room.game.phase, 'board');
  const g = t.room.game;
  for (const c of g.cats) for (const x of c.clues) x.dd = false;
  if (dd) g.cats[0].clues[2].dd = true;
  g.pickerId = 'p0';
  return t;
}
const clue = (t) => t.room.game.clue;
const rightI = (t) => clue(t).answer;
const wrongI = (t, n = 0) => [0, 1, 2, 3].filter((i) => i !== clue(t).answer)[n];
// Picks a clue and gets through the read beat to open buzzers.
function open(t, c = 0, r = 0, by = 0) {
  t.act(by, 'pick', { c, r });
  assert.strictEqual(t.room.game.stage, 'read');
  t.act(1, 'buzz'); // too early: nothing
  assert.strictEqual(t.room.game.buzzerId, null);
  t.fireTimer();
  assert.strictEqual(t.room.game.stage, 'open');
  return t;
}

test('the vote: up to four picks each, lock in, the top four make the board, then the house category', () => {
  const t = setup(game, 3);
  t.room.style = 'pirate'; // (the venue is read when the game starts)
  t.room.game = { type: 'jeopardy' };
  t.ctx.clearTimer(t.room);
  game.start(t.room, t.ctx, {});
  const g = t.room.game;
  assert.strictEqual(g.phase, 'vote');
  assert.strictEqual(t.view(0).vote.pool.length, 10);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1', 'p2']);
  const house = t.view(0).vote.house;
  assert.ok(VENUES.pirate.categories.some((c) => c.name === house.name), 'a pirate category');
  assert.strictEqual(house.emoji, VENUES.pirate.emoji);
  const pooled = t.view(0).vote.pool;
  assert.ok(!Object.values(VENUES).some((v) => v.categories.some((c) => pooled.includes(c.name))), 'no venue categories in the vote');
  for (const i of [0, 1, 2, 3, 4]) t.act(0, 'toggle', { i: String(i) });
  assert.deepStrictEqual(g.votes.p0, [0, 1, 2, 3], 'no more than four');
  t.act(0, 'toggle', { i: 3 });
  assert.deepStrictEqual(g.votes.p0, [0, 1, 2]);
  t.act(0, 'toggle', { i: 9 });
  t.act(0, 'lockIn');
  t.act(0, 'toggle', { i: 0 });
  assert.deepStrictEqual(g.votes.p0, [0, 1, 2, 9], 'locked in: no more changes');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1', 'p2']);
  assert.deepStrictEqual(t.view(1).vote.counts, [1, 1, 1, 0, 0, 0, 0, 0, 0, 1]);
  t.act(1, 'lockIn', { picks: '9,8,7' });
  t.act(2, 'lockIn', { picks: [9, 8, 0] });
  assert.strictEqual(g.phase, 'voted');
  // 9 has 3 votes, 0 and 8 two, then 1, 2, 7 one each: one of those three, at random.
  assert.strictEqual(g.chosen.length, 4);
  assert.deepStrictEqual(g.chosen.slice(0, 3).sort(), [0, 8, 9].sort());
  assert.ok([1, 2, 7].includes(g.chosen[3]));
  assert.deepStrictEqual(g.cats.map((c) => c.name), [...g.chosen.map((i) => CATEGORIES[g.pool[i]].name), house.name]);
  assert.strictEqual(t.view(0).board[4].emoji, VENUES.pirate.emoji, 'the house column wears the venue\'s emoji');
  assert.ok(t.view(0).board.slice(0, 4).every((c) => !c.emoji));
  const finalFrom = g.pool.filter((_, i) => !g.chosen.includes(i)).map((i) => CATEGORIES[i].name);
  assert.ok(finalFrom.includes(g.finalClue.cat), 'the Final comes from the categories that weren\'t chosen');
  assert.strictEqual(g.cats.reduce((n, c) => n + c.clues.filter((x) => x.dd).length, 0), 1, 'one Daily Double');
  assert.ok(g.cats.every((c) => !c.clues[0].dd), 'never a $200');
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  t.fireTimer();
  assert.strictEqual(g.phase, 'board');
  assert.deepStrictEqual(game.waitingOn(t.room), [g.pickerId]);
  t.cleanup();
});

test('the vote closes when time is up, with whatever was ticked', () => {
  const t = setup(game, 3);
  t.act(0, 'toggle', { i: 3 });
  t.fireTimer();
  assert.strictEqual(t.room.game.phase, 'voted');
  assert.strictEqual(t.room.game.chosen[0], 3);
  assert.strictEqual(t.room.game.cats.length, 5);
  t.cleanup();
});

test('pick, buzz, right: +$ and they pick next; others see who buzzed', () => {
  const t = ready();
  t.act(1, 'pick', { c: 0, r: 0 });
  assert.strictEqual(t.room.game.phase, 'board', 'only the picker picks');
  open(t, 0, 2);
  assert.deepStrictEqual(game.waitingOn(t.room), [], 'the buzzers are open to anyone');
  assert.strictEqual(t.view(1).clue.options, null, 'no options before someone buzzes');
  t.act(1, 'buzz');
  t.act(2, 'buzz');
  assert.strictEqual(t.room.game.buzzerId, 'p1', 'first in wins');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1']);
  assert.strictEqual(t.view(2).clue.options.length, 4);
  assert.strictEqual(t.view(2).clue.answer, null, 'no peeking');
  t.act(2, 'answer', { i: rightI(t) });
  assert.strictEqual(t.room.game.stage, 'answer', 'only the buzzer answers');
  t.act(1, 'answer', { i: String(rightI(t)) });
  const g = t.room.game;
  assert.strictEqual(g.phase, 'reveal');
  assert.strictEqual(g.scores.p1, 600);
  assert.strictEqual(g.pickerId, 'p1');
  assert.strictEqual(t.view(0).clue.answer, rightI(t));
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  t.fireTimer();
  assert.strictEqual(g.phase, 'board');
  assert.ok(g.cats[0].clues[2].used);
  t.act(1, 'pick', { c: 0, r: 2 });
  assert.strictEqual(g.phase, 'board', 'a used clue can\'t be picked again');
  t.act(1, 'pick', { c: 1, r: 0 });
  assert.strictEqual(g.phase, 'clue');
  t.cleanup();
});

test('wrong: −$, nothing to drink, locked out, buzzers open again; nothing holds up the next pick', () => {
  const t = ready(3);
  open(t, 0, 3); // $800
  t.act(1, 'buzz');
  t.act(1, 'answer', { i: wrongI(t) });
  const g = t.room.game;
  assert.strictEqual(g.scores.p1, -800);
  assert.deepStrictEqual(t.drinks(), [0, 0, 0], 'money only');
  assert.ok(!t.events.some((e) => e.event === 'drink'), 'no drink alert');
  assert.strictEqual(g.debts, undefined, 'no tabs');
  assert.strictEqual(g.stage, 'open', 'the others can buzz again');
  assert.deepStrictEqual(t.view(0).clue.wrong, [wrongI(t)]);
  t.act(1, 'buzz');
  assert.strictEqual(g.buzzerId, null, 'locked out');
  t.act(2, 'buzz');
  t.act(2, 'answer', { i: wrongI(t) });
  assert.strictEqual(g.stage, 'answer', 'a crossed-out option can\'t be picked again');
  t.act(2, 'answer', { i: wrongI(t, 1) });
  assert.strictEqual(g.scores.p2, -800);
  t.act(0, 'buzz');
  t.act(0, 'answer', { i: rightI(t) });
  assert.strictEqual(g.scores.p0, 800);
  t.fireTimer();
  assert.strictEqual(g.phase, 'board');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'straight on to the next pick');
  t.act(0, 'pick', { c: 1, r: 1 });
  assert.strictEqual(g.phase, 'clue');
  t.act(1, 'paid'); // (an old phone's "Tab settled": nothing)
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  t.cleanup();
});

test('no drinking options, and no drink words in the rules', () => {
  assert.deepStrictEqual(game.options.map((o) => o.id), ['hard', 'final']);
  assert.doesNotMatch(JSON.stringify([game.description, game.rules, game.options]), /sip|drink|shot|\btabs?\b/i);
  const t = ready(2);
  const v = t.view(0);
  for (const k of ['perShot', 'maxShots', 'cap', 'debts', 'unpaid']) assert.ok(!(k in v), `no ${k}`);
  t.cleanup();
});

test('out of time: counts as wrong; everyone locked out: the answer, same picker', () => {
  const t = ready(2);
  open(t, 0, 0);
  t.act(1, 'buzz');
  t.fireTimer(); // too slow
  const g = t.room.game;
  assert.strictEqual(g.scores.p1, -200);
  assert.deepStrictEqual(t.drinks(), [0, 0]);
  assert.strictEqual(g.stage, 'open');
  t.act(0, 'buzz');
  t.act(0, 'answer', { i: wrongI(t) });
  assert.strictEqual(g.phase, 'reveal', 'nobody left to buzz');
  assert.strictEqual(g.pickerId, 'p0');
  t.cleanup();
});

test('nobody buzzes: the answer is shown, nobody pays, same picker', () => {
  const t = ready(3);
  open(t, 2, 1);
  t.fireTimer();
  const g = t.room.game;
  assert.strictEqual(g.phase, 'reveal');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  assert.deepStrictEqual(Object.values(g.scores), [0, 0, 0]);
  assert.strictEqual(t.view(1).clue.answer, rightI(t));
  t.fireTimer();
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.cleanup();
});

test('Daily Double, right: only the picker plays, wagers $5 up to $1000 (or their score), +the wager', () => {
  const t = ready(3, {}, { dd: true });
  t.act(0, 'pick', { c: 0, r: 2 });
  const g = t.room.game;
  assert.strictEqual(g.phase, 'ddWager');
  assert.strictEqual(t.view(1).clue.q, null, 'the clue stays hidden until the wager is in');
  assert.strictEqual(t.view(1).clue.ddMax, 1000, 'at $0 the most is $1000');
  assert.strictEqual(t.view(1).clue.ddMin, 5);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.act(1, 'wager', { amount: 500 });
  assert.strictEqual(g.phase, 'ddWager', 'only the picker wagers');
  for (const bad of [1001, 4, 0, -100, '12.5', 'all', undefined]) {
    t.act(0, 'wager', { amount: bad });
    assert.strictEqual(g.phase, 'ddWager', `no ${bad}`);
  }
  t.act(0, 'wager', { sips: 3 });
  assert.strictEqual(g.phase, 'ddWager', 'a wager is in $');
  t.act(0, 'wager', { amount: '700' });
  assert.strictEqual(g.phase, 'clue');
  assert.strictEqual(g.clue.wager, 700);
  t.fireTimer();
  assert.strictEqual(g.stage, 'answer');
  assert.strictEqual(g.buzzerId, 'p0');
  t.act(1, 'buzz');
  assert.strictEqual(g.buzzerId, 'p0', 'nobody else buzzes');
  t.act(0, 'answer', { i: rightI(t) });
  assert.strictEqual(g.phase, 'reveal');
  assert.strictEqual(g.scores.p0, 700);
  assert.strictEqual(g.pickerId, 'p0');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0], 'nothing handed out');
  assert.ok(!t.events.some((e) => e.event === 'drink'), 'no drink alert');
  assert.deepStrictEqual(game.waitingOn(t.room), [], 'nobody to wait on: no handing out');
  assert.strictEqual(t.view(0).give, undefined);
  t.act(0, 'give', { targetId: 'p1' });
  t.act(0, 'skipGive');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  t.fireTimer();
  assert.strictEqual(g.phase, 'board');
  t.cleanup();
});

test('Daily Double, wrong or out of time: −the wager; with more than $1000 you can wager it all', () => {
  const t = ready(3, {}, { dd: true });
  t.act(0, 'pick', { c: 0, r: 2 });
  t.act(0, 'wager', { amount: 1000 });
  t.fireTimer();
  t.act(0, 'answer', { i: wrongI(t) });
  const g = t.room.game;
  assert.strictEqual(g.phase, 'reveal');
  assert.strictEqual(g.scores.p0, -1000);
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  assert.ok(!t.events.some((e) => e.event === 'drink'));
  t.fireTimer();
  assert.strictEqual(g.phase, 'board');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);

  // $2500: the most is the score; out of time loses the wager too.
  const u = ready(3, {}, { dd: true });
  const h = u.room.game;
  h.scores.p0 = 2500;
  u.act(0, 'pick', { c: 0, r: 2 });
  assert.strictEqual(u.view(2).clue.ddMax, 2500);
  u.act(0, 'wager', { amount: 2501 });
  assert.strictEqual(h.phase, 'ddWager');
  u.act(0, 'wager', { amount: 2500 });
  assert.strictEqual(h.phase, 'clue');
  u.fireTimer(); // read
  u.fireTimer(); // out of time
  assert.strictEqual(h.phase, 'reveal');
  assert.strictEqual(h.scores.p0, 0);
  assert.strictEqual(h.results[0].timeout, true);
  assert.deepStrictEqual(u.drinks(), [0, 0, 0]);

  // Below $0, the most is still $1000.
  const w = ready(2, {}, { dd: true });
  w.room.game.scores.p0 = -600;
  w.act(0, 'pick', { c: 0, r: 2 });
  assert.strictEqual(w.view(0).clue.ddMax, 1000);
  w.act(0, 'wager', { amount: 5 });
  assert.strictEqual(w.room.game.clue.wager, 5);
  t.cleanup();
  u.cleanup();
  w.cleanup();
});

test('no drinks, ever: bots play whole games, wager in $, and nobody drinks', () => {
  for (let n = 0; n < 6; n++) {
    const t = setup(game, 3, { hard: n % 2 === 1 });
    for (const p of t.room.players) p.bot = 'baller';
    const phases = new Set();
    for (let step = 0; step < 3000 && t.room.game.phase !== 'over'; step++) {
      phases.add(t.room.game.phase);
      let moved = false;
      for (let i = 0; i < 3; i++) {
        const action = t.bot(i, [0.25, 0.6, 0.9][i]);
        if (!action || action.type === '_wait') continue;
        assert.ok(!['give', 'skipGive'].includes(action.type), 'no bot hands anything out');
        if (action.type === 'wager' || action.type === 'finalWager') {
          const max = Math.max(t.room.game.scores[t.room.players[i].id] || 0, 1000);
          const min = action.type === 'wager' ? 5 : 0;
          assert.ok(Number.isInteger(action.amount) && action.amount >= min && action.amount <= max, `a $ wager: ${action.amount}`);
        }
        const { delay, ...move } = action;
        t.act(i, move.type, move);
        moved = true;
      }
      if (!moved) t.fireTimer();
      assert.strictEqual(t.room.game.give, undefined);
    }
    assert.strictEqual(t.room.game.phase, 'over');
    assert.ok(!phases.has('give'));
    assert.ok(!t.events.some((e) => e.event === 'drink'), 'nobody drank');
    assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
    t.cleanup();
  }
});

// Plays out every clue on the board with nobody buzzing.
function clearBoard(t) {
  const g = t.room.game;
  for (let c = 0; c < 5; c++) for (let r = 0; r < 5; r++) {
    if (g.cats[c].clues[r].used) continue;
    t.act(0, 'pick', { c, r });
    t.fireTimer(); // read
    t.fireTimer(); // nobody buzzes
    t.fireTimer(); // reveal
  }
}

test('Final: wagers in $ (up to your score or $1000), then the clue; right +wager, wrong −wager; the most $ wins', () => {
  const t = ready(4);
  const g = t.room.game;
  clearBoard(t);
  assert.strictEqual(g.phase, 'finalWager');
  assert.strictEqual(t.view(0).finalRound.q, null, 'only the category before the wagers');
  g.scores = { p0: 1500, p1: 600, p2: 0, p3: -200 };
  assert.strictEqual(t.view(0).finalRound.max, 1500, 'your score, when it\'s over $1000');
  assert.strictEqual(t.view(1).finalRound.max, 1000);
  assert.strictEqual(t.view(3).finalRound.max, 1000, 'below $0 it\'s still $1000');
  assert.strictEqual(t.view(1).finalRound.min, 0);
  for (const bad of [1001, -1, '12.5', 'all', undefined]) {
    t.act(1, 'finalWager', { amount: bad });
    assert.strictEqual(t.view(1).finalRound.myWager, null, `no ${bad}`);
  }
  t.act(1, 'finalWager', { sips: 3 });
  assert.strictEqual(t.view(1).finalRound.myWager, null, 'a wager is in $');
  t.act(0, 'finalWager', { amount: 1500 });
  t.act(1, 'finalWager', { amount: '1000' });
  t.act(2, 'finalWager', { amount: 0 }); // standing pat is a wager
  t.act(2, 'finalWager', { amount: 500 });
  assert.strictEqual(t.view(2).finalRound.myWager, 0, 'one wager each');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p3']);
  assert.strictEqual(t.view(0).finalRound.myWager, 1500);
  t.act(3, 'finalWager', { amount: 1000 });
  assert.strictEqual(g.phase, 'finalAnswer');
  const a = g.finalClue.answer;
  const w = [0, 1, 2, 3].find((i) => i !== a);
  t.act(0, 'finalAnswer', { i: w }); // 1500 − 1500 = 0
  t.act(1, 'finalAnswer', { i: a }); // 600 + 1000 = 1600: the new leader
  t.act(2, 'finalAnswer', { i: w }); // $0 wagered: still 0
  assert.deepStrictEqual(game.waitingOn(t.room), ['p3']);
  t.fireTimer(); // p3 never answers: wrong
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.scores, { p0: 0, p1: 1600, p2: 0, p3: -1200 });
  assert.deepStrictEqual(g.winners, ['p1']);
  assert.strictEqual(g.winnerId, 'p1');
  assert.deepStrictEqual(g.finalResults.map((r) => r.delta), [-1500, 1000, 0, -1000]);
  assert.deepStrictEqual(t.drinks(), [0, 0, 0, 0], 'money only');
  assert.ok(!t.events.some((e) => e.event === 'drink'));
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  assert.strictEqual(t.view(2).finalRound.answer, a);
  t.cleanup();
});

test('Final: nobody wagers in time: $0 each, and they still answer; no Final: straight to the end', () => {
  const t = ready(2);
  const g = t.room.game;
  clearBoard(t);
  g.scores = { p0: 5000, p1: 0 };
  t.act(0, 'finalWager', { amount: 3000 });
  t.fireTimer(); // p1 never wagers
  assert.strictEqual(g.phase, 'finalAnswer');
  assert.strictEqual(g.finalWagers.p1, 0);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1']);
  const w = [0, 1, 2, 3].find((i) => i !== g.finalClue.answer);
  t.act(0, 'finalAnswer', { i: w });
  t.act(1, 'finalAnswer', { i: w });
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(g.scores, { p0: 2000, p1: 0 });
  assert.deepStrictEqual(g.winners, ['p0']);
  assert.deepStrictEqual(t.drinks(), [0, 0]);

  const u = ready(2, { final: false });
  clearBoard(u);
  assert.strictEqual(u.room.game.phase, 'over');
  t.cleanup();
  u.cleanup();
});

test('a missed last clue goes straight on to the Final', () => {
  const t = ready(2);
  const g = t.room.game;
  clearBoard(t);
  // (Back to the last clue, missed.)
  g.phase = 'board';
  g.cats[4].clues[4].used = false;
  t.act(0, 'pick', { c: 4, r: 4 });
  t.fireTimer();
  t.act(1, 'buzz');
  t.act(1, 'answer', { i: wrongI(t) });
  t.act(0, 'buzz');
  t.act(0, 'answer', { i: wrongI(t, 1) });
  t.fireTimer();
  assert.strictEqual(g.phase, 'finalWager');
  assert.deepStrictEqual(t.drinks(), [0, 0]);
  t.cleanup();
});

test('a buzzer who leaves mid-answer: out of the clue, no $; a picker who leaves is replaced', () => {
  const t = ready(3);
  open(t, 0, 1);
  t.act(1, 'buzz');
  t.disconnect(1);
  const g = t.room.game;
  assert.strictEqual(g.stage, 'open');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  assert.strictEqual(g.scores.p1, 0);
  assert.ok(g.locked.includes('p1'));
  t.act(2, 'buzz');
  t.act(2, 'answer', { i: rightI(t) });
  t.fireTimer();
  assert.strictEqual(g.pickerId, 'p2');
  t.disconnect(2);
  assert.strictEqual(g.pickerId, 'p0');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.cleanup();
});

test('late joiners play from $0', () => {
  const t = ready(2);
  const p = { id: 'p9', name: 'Late', drinks: 0, connected: true };
  t.room.players.push(p);
  game.onJoin(t.room, p, t.ctx);
  assert.strictEqual(t.room.game.scores.p9, 0);
  open(t, 0, 0);
  game.handle(t.room, p, { type: 'buzz' }, t.ctx);
  assert.strictEqual(t.room.game.buzzerId, 'p9');
  t.cleanup();
});

test('pass and play: no clocks on the vote or the Final', () => {
  const { createContext } = require('../lib/context');
  const room = { code: 'X', hostId: 'p0', players: [0, 1].map((i) => ({ id: `p${i}`, name: `P${i}`, drinks: 0, connected: true })), feed: [], game: { type: 'jeopardy' } };
  const ctx = createContext({ emit: () => {}, broadcast: () => {}, giveMs: 0 });
  game.start(room, ctx, {});
  assert.ok(!room.timer);
  assert.deepStrictEqual(game.waitingOn(room), ['p0', 'p1']);
});

test('a room doesn\'t get the same categories again until it has seen the rest', () => {
  const t = setup(game, 2);
  const first = t.room.game.pool.slice();
  t.fireTimer();
  const seen = t.room.jeopardySeen.slice();
  assert.strictEqual(seen.length, 6, 'the board and the Final');
  t.room.game = { type: 'jeopardy' };
  game.start(t.room, t.ctx, {});
  const names = t.room.game.pool.map((i) => CATEGORIES[i].name);
  assert.ok(names.every((n) => !seen.includes(n)), 'fresh ones first');
  assert.ok(first.length === 10);
  t.cleanup();
});

// The same checks for a bank's categories: five clues each, three distinct wrong answers that
// aren't the answer, and no question or category name twice (across both banks).
function checkBank(cats, names, qs) {
  for (const c of cats) {
    assert.ok(c.name && !names.has(c.name), `category name ${c.name}`);
    names.add(c.name);
    assert.strictEqual(c.clues.length, 5, c.name);
    for (const x of c.clues) {
      assert.ok(typeof x.q === 'string' && x.q.length > 5, `${c.name}: question`);
      assert.ok(typeof x.a === 'string' && x.a, `${c.name}: answer`);
      assert.strictEqual(x.wrong.length, 3, `${x.q}: three wrong answers`);
      assert.ok(x.wrong.every((w) => typeof w === 'string' && w), `${x.q}: wrong answers`);
      const all = [x.a, ...x.wrong].map((s) => s.toLowerCase());
      assert.strictEqual(new Set(all).size, 4, `${x.q}: four different options`);
      assert.ok(!qs.has(x.q.toLowerCase()), `duplicate question: ${x.q}`);
      qs.add(x.q.toLowerCase());
    }
  }
}

test('the question banks: 40+ normal and 36+ hard categories of five, three distinct wrong answers each, no repeats across both', () => {
  assert.ok(CATEGORIES.length >= 40, `${CATEGORIES.length} categories`);
  assert.ok(HARD_CATEGORIES.length >= 36, `${HARD_CATEGORIES.length} hard categories`);
  const qs = new Set();
  const names = new Set();
  const venueCats = Object.values(VENUES).flatMap((v) => v.categories);
  assert.ok(venueCats.length >= Object.keys(VENUES).length);
  checkBank([...CATEGORIES, ...venueCats], names, qs);
  const hardVenueCats = Object.values(HARD_VENUES).flatMap((v) => v.categories);
  checkBank([...HARD_CATEGORIES, ...hardVenueCats], names, qs);
});

test('every venue has its own hard house category, with the venue\'s emoji', () => {
  assert.deepStrictEqual(Object.keys(HARD_VENUES).sort(), Object.keys(VENUES).sort());
  for (const [id, v] of Object.entries(HARD_VENUES)) {
    assert.ok(v.categories.length >= 1, `${id}: a hard house category`);
    assert.strictEqual(v.emoji, VENUES[id].emoji, `${id}: its emoji`);
    for (const c of v.categories) assert.ok(!VENUES[id].categories.some((n) => n.name === c.name), `${id}: its own name`);
  }
});

test('Hard: the vote, the house category and the Final all come from the hard bank; nothing else changes', () => {
  const hardNames = new Set(HARD_CATEGORIES.map((c) => c.name));
  const normalNames = new Set(CATEGORIES.map((c) => c.name));
  for (const style of ['pirate', 'classic', 'castle', 'spaceStarship']) {
    const t = setup(game, 3, { hard: true });
    t.room.style = style;
    t.room.game = { type: 'jeopardy' };
    t.ctx.clearTimer(t.room);
    game.start(t.room, t.ctx, { hard: true });
    const g = t.room.game;
    const v = t.view(0);
    assert.strictEqual(v.hard, true);
    assert.strictEqual(v.vote.pool.length, 10);
    assert.ok(v.vote.pool.every((n) => hardNames.has(n) && !normalNames.has(n)), 'a hard vote pool');
    const venue = venueOf(style);
    assert.ok(HARD_VENUES[venue].categories.some((c) => c.name === v.vote.house.name), `${style}: the hard house category`);
    assert.strictEqual(v.vote.house.emoji, VENUES[venue].emoji);
    for (let i = 0; i < 3; i++) t.act(i, 'lockIn', { picks: '0,1,2,3' });
    assert.strictEqual(g.phase, 'voted');
    const hardQs = new Set([...HARD_CATEGORIES, ...HARD_VENUES[venue].categories].flatMap((c) => c.clues.map((x) => x.q)));
    for (const c of g.cats) for (const x of c.clues) assert.ok(hardQs.has(x.q), `a hard clue: ${x.q}`);
    assert.ok(hardNames.has(g.finalClue.cat), 'a hard Final');
    assert.ok(hardQs.has(g.finalClue.q));
    assert.strictEqual(g.cats[4].emoji, VENUES[venue].emoji);
    // Same values and timers as ever.
    assert.deepStrictEqual(g.cats[0].clues.map((x) => x.value), [200, 400, 600, 800, 1000]);
    t.fireTimer();
    for (const c of g.cats) for (const x of c.clues) x.dd = false;
    g.pickerId = 'p0';
    open(t, 0, 3);
    t.act(1, 'buzz');
    t.act(1, 'answer', { i: wrongI(t) });
    assert.strictEqual(g.scores.p1, -800);
    assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
    t.cleanup();
  }
  // Off by default: the normal bank.
  const u = setup(game, 2);
  assert.strictEqual(u.view(0).hard, false);
  assert.ok(u.view(0).vote.pool.every((n) => normalNames.has(n)));
  u.cleanup();
});

test('the room\'s seen list works across Normal and Hard', () => {
  const t = setup(game, 2, { hard: true });
  t.fireTimer();
  const seen = t.room.jeopardySeen.slice();
  assert.strictEqual(seen.length, 6, 'the board and the Final');
  t.room.game = { type: 'jeopardy' };
  game.start(t.room, t.ctx, { hard: true });
  assert.ok(t.view(0).vote.pool.every((n) => !seen.includes(n)), 'fresh hard ones first');
  // A normal game next: its pool is all fresh too (a hard game takes nothing from it).
  t.room.game = { type: 'jeopardy' };
  game.start(t.room, t.ctx, {});
  assert.ok(t.view(0).vote.pool.every((n) => !seen.includes(n) && CATEGORIES.some((c) => c.name === n)));
  t.cleanup();
});

test('every venue has a house category; looks within a room use the room\'s; anything else is bar trivia', () => {
  for (const id of ROOM_STYLES.IDS) {
    const room = ROOM_STYLES.roomOf(id);
    assert.ok(VENUES[room], `${id} (room ${room}) has a house category`);
    // (A room's style is always the room itself: server.js and the pass-and-play page keep the
    // look, a weather or an easter egg, apart from it.)
    assert.strictEqual(venueOf(room), room, `${id} resolves to ${room}`);
    if (id.startsWith(room)) assert.strictEqual(venueOf(id), room, `${id} itself resolves to ${room}`);
    if (room !== 'classic') assert.strictEqual(VENUES[room].emoji, ROOM_STYLES.STYLES[room].emoji, `${room}: its emoji`);
  }
  for (const v of Object.keys(VENUES)) assert.ok(ROOM_STYLES.STYLES[v], `${v} is a room`);
  assert.strictEqual(venueOf(undefined), 'classic');
  assert.strictEqual(venueOf('nowhere'), 'classic');
  assert.strictEqual(VENUES.classic.categories[0].name, 'Bar Trivia');
  // A room with no style gets bar trivia; two categories a venue, so it varies.
  const t = setup(game, 2);
  assert.ok(VENUES.classic.categories.some((c) => c.name === t.view(0).vote.house.name));
  t.cleanup();
  const names = new Set();
  for (let i = 0; i < 40; i++) {
    const u = setup(game, 2);
    u.room.style = 'castle';
    u.room.game = { type: 'jeopardy' };
    u.ctx.clearTimer(u.room);
    game.start(u.room, u.ctx, {});
    names.add(u.view(0).vote.house.name);
    u.cleanup();
  }
  assert.strictEqual(names.size, VENUES.castle.categories.length);
});

test('the secret room: Bool Jeopardy in the club is the game show studio', () => {
  assert.strictEqual(ROOM_STYLES.eggOf('club', 'jeopardy'), 'clubStudio');
  const studio = ROOM_STYLES.STYLES.clubStudio;
  assert.ok(studio.egg && studio.mood && studio.room === 'club' && studio.vars && studio.font);
  assert.strictEqual(ROOM_STYLES.roomOf('clubStudio'), 'club');
  assert.strictEqual(venueOf(ROOM_STYLES.roomOf('clubStudio')), 'club', 'its house category is the club\'s');
  const { ART } = require('../lib/roomArt');
  assert.ok(ART.clubStudio?.bg().includes('data:image/svg+xml'), 'it has its art');
});
