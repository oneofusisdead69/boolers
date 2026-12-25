const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const game = require('../games/naughtyOrNice');
const { NAUGHTY, NICE, SPICY_NAUGHTY, SPICY_NICE } = require('../lib/naughtyOrNicePrompts');

// Each player i votes for votes[i] (a player index).
const voteAll = (t, votes) => {
  votes.forEach((to, i) => to !== null && t.act(i, 'vote', { targetId: `p${to}` }));
  settle(t);
};
// Lets the drumroll play out: the verdict lands when the reveal's timer runs out.
function settle(t) {
  if (t.room.game.phase === 'reveal' && !t.room.game.result.settled) t.fireTimer();
}
// Makes round `n` (1-based) a Nice or Naughty one; call before the round starts.
const setKind = (t, n, kind) => { t.room.game.kinds[n - 1] = kind; };
test('80+ festive prompts (naughty and nice) and a spicier set of ~40, with no repeats', () => {
  assert.ok(NAUGHTY.length + NICE.length >= 80, 'at least 80 prompts');
  assert.ok(NICE.length >= 20, 'plenty of Nice ones');
  assert.ok(SPICY_NAUGHTY.length + SPICY_NICE.length >= 38, 'about 40 spicy ones');
  const all = [...NAUGHTY, ...NICE, ...SPICY_NAUGHTY, ...SPICY_NICE];
  assert.strictEqual(new Set(all).size, all.length, 'no duplicates');
  assert.ok(all.every((q) => q.length <= 120));
});

test('the first round is Naughty; Nice rounds come now and then; options set the length', () => {
  for (const rounds of [5, 10, 15]) {
    const t = setup(game, 3, { rounds });
    const g = t.room.game;
    assert.strictEqual(g.kinds.length, rounds);
    assert.strictEqual(g.kinds[0], 'naughty');
    assert.ok(g.kinds.includes('nice'), 'at least one Nice round');
    assert.ok(g.kinds.filter((k) => k === 'nice').length < rounds / 2, 'mostly Naughty');
    t.cleanup();
  }
  const t = setup(game, 3, { nice: 'none' });
  assert.ok(t.room.game.kinds.every((k) => k === 'naughty'));
  t.cleanup();
});

test('votes are secret until everyone has voted, then revealed', () => {
  const t = setup(game, 4);
  assert.strictEqual(t.room.game.phase, 'vote');
  assert.ok(NAUGHTY.includes(t.room.game.prompt));
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0', 'p1', 'p2', 'p3']);
  t.act(0, 'vote', { targetId: 'p1' });
  assert.strictEqual(t.view(0).myVote, 'p1');
  assert.strictEqual(t.view(1).myVote, null);
  assert.strictEqual(t.view(1).result, null, 'nobody sees the votes yet');
  assert.deepStrictEqual(t.view(2).voted, ['p0'], 'only who has voted');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p1', 'p2', 'p3'], 'waiting on who hasn\'t voted');
  t.act(0, 'vote', { targetId: 'p2' }); // changed their mind
  assert.strictEqual(t.room.game.votes.p0, 'p2');
  for (const [i, to] of [[1, 2], [2, 1], [3, 2]]) t.act(i, 'vote', { targetId: `p${to}` });
  assert.strictEqual(t.room.game.phase, 'reveal');
  // The drumroll: the votes are out, but the verdict (and the drink) waits for it.
  assert.strictEqual(t.room.game.result.settled, false);
  assert.deepStrictEqual(t.drinks(), [0, 0, 0, 0], 'nobody drinks before the verdict');
  assert.deepStrictEqual(game.waitingOn(t.room), [], 'on the clock');
  t.act(0, 'next');
  assert.strictEqual(t.room.game.round, 1, 'no moving on mid-drumroll');
  assert.ok(t.room.game.result.timing.verdict > 3);
  settle(t);
  assert.deepStrictEqual(t.drinks(), [0, 0, 3, 0]);
  const r = t.view(3).result;
  assert.strictEqual(r.votes.length, 4);
  assert.deepStrictEqual(Object.fromEntries(r.votes), { p0: 'p2', p1: 'p2', p2: 'p1', p3: 'p2' });
  assert.deepStrictEqual(r.winners, ['p2']);
  // The winner's votes are read out last (the drumroll).
  assert.strictEqual(r.votes[r.votes.length - 1][1], 'p2');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0'], 'then the host moves on');
  t.cleanup();
});

test('you can\'t vote for yourself, or for someone who has left', () => {
  const t = setup(game, 4);
  t.act(1, 'vote', { targetId: 'p1' });
  assert.strictEqual(t.room.game.votes.p1, undefined);
  t.act(1, 'vote', { targetId: 'nobody' });
  assert.strictEqual(t.room.game.votes.p1, undefined);
  t.room.players[3].connected = false;
  t.act(1, 'vote', { targetId: 'p3' });
  assert.strictEqual(t.room.game.votes.p1, undefined);
  t.cleanup();
});

test('the most-voted goes on the Naughty list and drinks a sip per vote', () => {
  const t = setup(game, 5);
  voteAll(t, [1, 0, 1, 1, 1]);
  assert.deepStrictEqual(t.drinks(), [0, 4, 0, 0, 0]);
  assert.strictEqual(t.room.game.tally.naughty.p1, 4);
  assert.strictEqual(t.room.game.tally.naughty.p0, 1, 'every vote goes on the tally');
  t.cleanup();
});

test('the cap limits the sips', () => {
  const t = setup(game, 5, { cap: 3 });
  voteAll(t, [1, 0, 1, 1, 1]);
  assert.deepStrictEqual(t.drinks(), [0, 3, 0, 0, 0]);
  assert.strictEqual(t.view(0).result.top, 4);
  assert.strictEqual(t.view(0).result.sips, 3);
  t.cleanup();
});

test('a tie: everyone on top drinks their count', () => {
  const t = setup(game, 4);
  voteAll(t, [1, 0, 1, 0]);
  assert.deepStrictEqual(t.room.game.result.winners.sort(), ['p0', 'p1']);
  assert.deepStrictEqual(t.drinks(), [2, 2, 0, 0]);
  t.cleanup();
});

test('a Nice round: the most-voted hands out a sip per vote (ties: each of them)', () => {
  const t = setup(game, 4, { nice: 'some' });
  setKind(t, 2, 'nice');
  voteAll(t, [1, 0, 0, 0]);
  t.act(0, 'next');
  assert.strictEqual(t.room.game.kind, 'nice');
  assert.ok(NICE.includes(t.room.game.prompt));
  const before = t.drinks();
  voteAll(t, [1, 0, 1, 0]); // p0 and p1, 2 each
  assert.deepStrictEqual(t.drinks(), before, 'nobody drinks on the vote itself');
  assert.deepStrictEqual(game.waitingOn(t.room).sort(), ['p0', 'p1'], 'waiting on the givers');
  t.act(0, 'next');
  assert.strictEqual(t.room.game.phase, 'reveal', 'can\'t move on while sips are owed');
  t.act(0, 'give', { targetId: 'p0' });
  assert.strictEqual(t.room.game.payout.p0.done, false, 'not to yourself');
  t.act(0, 'give', { targetId: 'p2' });
  t.act(1, 'give', { alloc: JSON.stringify({ p2: 1, p3: 1 }) });
  const after = t.drinks();
  assert.deepStrictEqual(after.map((n, i) => n - before[i]), [0, 0, 3, 1]);
  assert.strictEqual(t.room.game.handed.p0, 2);
  assert.strictEqual(t.room.game.tally.nice.p0, 2);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.act(0, 'next');
  assert.strictEqual(t.room.game.round, 3);
  t.cleanup();
});

test('a Nice giver who goes quiet: their sips go out at random when the clock runs out', () => {
  const t = setup(game, 3);
  setKind(t, 2, 'nice');
  voteAll(t, [1, 0, 0]);
  t.act(0, 'next');
  voteAll(t, [2, 2, 0]);
  const before = t.drinks();
  t.fireTimer();
  assert.strictEqual(t.drinks().reduce((a, b) => a + b, 0) - before.reduce((a, b) => a + b, 0), 2);
  assert.strictEqual(t.drinks()[2], before[2], 'not to themselves');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.cleanup();
});

test('the vote is on the clock: those who voted count', () => {
  const t = setup(game, 4);
  voteAll(t, [1, 2, 1, null]);
  t.fireTimer();
  settle(t);
  assert.strictEqual(t.room.game.phase, 'reveal');
  assert.deepStrictEqual(t.drinks(), [0, 2, 0, 0]);
  t.cleanup();
});

test('a player leaving mid-vote doesn\'t hold it up, and votes for them don\'t count', () => {
  const t = setup(game, 4);
  voteAll(t, [3, 3, 1, null]);
  assert.deepStrictEqual(game.waitingOn(t.room), ['p3']);
  t.disconnect(3);
  assert.strictEqual(t.room.game.phase, 'reveal');
  settle(t);
  assert.deepStrictEqual(t.room.game.result.winners, ['p1']);
  assert.deepStrictEqual(t.drinks(), [0, 1, 0, 0]);
  t.cleanup();
});

test('prompts never repeat within a room\'s night, even across games', () => {
  const t = setup(game, 3, { rounds: 15, nice: 'none' });
  const seen = [];
  for (let n = 0; n < 4; n++) {
    if (n) { t.room.game = { type: game.id }; game.start(t.room, t.ctx, { rounds: 15, nice: 'none' }); }
    for (let r = 0; r < 15; r++) {
      seen.push(t.room.game.prompt);
      voteAll(t, [1, 2, 0]);
      t.act(0, 'next');
    }
    assert.strictEqual(t.room.game.phase, 'over');
  }
  assert.strictEqual(new Set(seen).size, 60, 'all 60 different');
  // Once they've all been, they come round again (and the game still runs).
  t.room.game = { type: game.id };
  game.start(t.room, t.ctx, { rounds: 15, nice: 'none' });
  for (let r = 0; r < 15; r++) {
    assert.ok(t.room.game.prompt);
    seen.push(t.room.game.prompt);
    voteAll(t, [1, 2, 0]);
    t.act(0, 'next');
  }
  assert.ok(new Set(seen.slice(60)).size === 15, 'no repeats within a game');
  t.cleanup();
});

test('the host\'s own prompts come up (Naughty and Nice)', () => {
  const custom = { naughty: ['Most likely to eat all the stuffing', 'Most likely to nap under the tree'], nice: ['Most likely to bring mince pies'] };
  const t = setup(game, 3, { rounds: 5, custom });
  const asked = [];
  for (let r = 0; r < 5; r++) {
    asked.push(t.room.game.prompt);
    voteAll(t, [1, 2, 0]);
    for (const id of game.waitingOn(t.room)) if (t.room.game.payout[id]) t.act(Number(id.slice(1)), 'give', { targetId: id === 'p0' ? 'p1' : 'p0' });
    t.act(0, 'next');
  }
  for (const q of [...custom.naughty, ...custom.nice]) assert.ok(asked.includes(q), `"${q}" came up`);
  t.cleanup();
});

test('the spicy prompts only with the option on', () => {
  const t = setup(game, 3, { rounds: 15, prompts: 'nsfw' });
  const asked = [];
  for (let r = 0; r < 15; r++) {
    asked.push(t.room.game.prompt);
    voteAll(t, [1, 2, 0]);
    for (const id of game.waitingOn(t.room)) if (t.room.game.payout[id]) t.act(Number(id.slice(1)), 'give', { targetId: id === 'p0' ? 'p1' : 'p0' });
    t.act(0, 'next');
  }
  assert.ok(asked.some((q) => SPICY_NAUGHTY.includes(q) || SPICY_NICE.includes(q)));
  const plain = setup(game, 3, { rounds: 15 });
  assert.ok(![...SPICY_NAUGHTY, ...SPICY_NICE].includes(plain.room.game.prompt));
  t.cleanup();
  plain.cleanup();
});

test('the Naughty list at the end: tallies, the Naughtiest and the Nicest', () => {
  const t = setup(game, 3, { rounds: 5 });
  for (let r = 1; r <= 5; r++) setKind(t, r, r === 3 ? 'nice' : 'naughty');
  for (let r = 1; r <= 5; r++) {
    if (r === 3) {
      voteAll(t, [2, 2, 0]); // p2 is nicest
      t.act(2, 'give', { targetId: 'p1' });
    } else voteAll(t, [1, 0, 1]); // p1 is naughtiest
    t.act(0, 'next');
  }
  const g = t.room.game;
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  const f = t.view(0).final;
  assert.deepStrictEqual(f.naughtiest, ['p1']);
  assert.deepStrictEqual(f.nicest, ['p2']);
  assert.strictEqual(f.rows[0].id, 'p1');
  assert.strictEqual(f.rows[0].naughty, 8);
  assert.strictEqual(f.rows.find((r) => r.id === 'p1').drank, 8 + 2);
  // Play again: a fresh game, the tallies gone.
  t.act(0, 'playAgain');
  assert.strictEqual(t.room.game.phase, 'vote');
  assert.strictEqual(t.room.game.round, 1);
  assert.deepStrictEqual(t.room.game.tally, { naughty: {}, nice: {} });
  t.cleanup();
});

test('with no Nice rounds, the Nicest is whoever got the fewest Naughty votes', () => {
  const t = setup(game, 4, { rounds: 5, nice: 'none' });
  for (let r = 0; r < 5; r++) {
    voteAll(t, [1, 0, 1, r % 2 ? 0 : 1]);
    t.act(0, 'next');
  }
  const f = t.view(0).final;
  assert.strictEqual(f.niceBy, 'fewest');
  assert.deepStrictEqual(f.nicest.sort(), ['p2', 'p3']);
  t.cleanup();
});

test('pass and play: no clock on the vote', () => {
  const { createContext } = require('../lib/context');
  const { makeRoom } = require('./helpers');
  const room = makeRoom(3);
  const ctx = createContext({ emit: () => {}, broadcast: () => {}, giveMs: 0 });
  room.game = { type: game.id };
  game.start(room, ctx, {});
  assert.strictEqual(room.timerFn ?? null, null);
  // The phone goes round: waitingOn hands it to each voter in turn.
  for (const p of room.players.slice()) {
    const next = game.waitingOn(room)[0];
    game.handle(room, room.players.find((x) => x.id === next), { type: 'vote', targetId: next === 'p0' ? 'p1' : 'p0' }, ctx);
  }
  assert.strictEqual(room.game.phase, 'reveal');
  room.timerFn(); // (the drumroll)
  assert.ok(room.game.result.settled);
  ctx.clearTimer(room);
});

test('bots never vote for themselves, and finish a game', () => {
  for (const players of [3, 6]) {
    const t = setup(game, players, { rounds: 10, nice: 'lots' });
    for (const p of t.room.players) p.bot = 'baller';
    let steps = 0;
    while (t.room.game.phase !== 'over' && steps++ < 2000) {
      let moved = false;
      for (let i = 0; i < players; i++) {
        const a = t.bot(i, i % 2 ? 0.9 : 0.25);
        if (!a) continue;
        const { delay, ...move } = a;
        if (move.type === 'vote') assert.notStrictEqual(move.targetId, `p${i}`);
        assert.ok(game.waitingOn(t.room).includes(`p${i}`), `p${i} is waited on to ${move.type}`);
        game.handle(t.room, t.room.players[i], move, t.ctx);
        moved = true;
      }
      if (!moved && t.room.timerFn) t.fireTimer();
    }
    assert.strictEqual(t.room.game.phase, 'over');
    assert.strictEqual(t.room.game.history.length, 10);
    assert.ok(t.drinks().reduce((a, b) => a + b, 0) > 0);
    t.cleanup();
  }
});

test('a tie for the Nicest goes to whoever has fewer Naughty votes', () => {
  const t = setup(game, 3, { rounds: 5 });
  ['naughty', 'nice', 'nice', 'naughty', 'naughty'].forEach((k, i) => setKind(t, i + 1, k));
  const giveOut = () => {
    for (const id of game.waitingOn(t.room)) if (t.room.game.payout[id]) t.act(Number(id.slice(1)), 'give', { targetId: id === 'p0' ? 'p1' : 'p0' });
  };
  for (const votes of [[1, 0, 1], [2, 2, 1], [1, 2, 1], [1, 0, 1], [1, 0, 1]]) {
    voteAll(t, votes);
    giveOut();
    t.act(0, 'next');
  }
  const f = t.view(0).final;
  assert.strictEqual(t.room.game.tally.nice.p1, 3);
  assert.strictEqual(t.room.game.tally.nice.p2, 3);
  assert.deepStrictEqual(f.naughtiest, ['p1']);
  assert.deepStrictEqual(f.nicest, ['p2'], 'not the Naughtiest as well');
  t.cleanup();
});

test('whoever leads both tallies is only the Naughtiest; the Nicest goes to the next nicest', () => {
  const t = setup(game, 3, { rounds: 5 });
  ['naughty', 'nice', 'nice', 'naughty', 'naughty'].forEach((k, i) => setKind(t, i + 1, k));
  const giveOut = () => {
    for (const id of game.waitingOn(t.room)) if (t.room.game.payout[id]) t.act(Number(id.slice(1)), 'give', { targetId: id === 'p0' ? 'p1' : 'p0' });
  };
  // p1 gets every Naughty vote and most Nice votes; p2 gets the rest of the Nice votes.
  for (const votes of [[1, 0, 1], [1, 2, 1], [1, 2, 1], [1, 0, 1], [1, 0, 1]]) {
    voteAll(t, votes);
    giveOut();
    t.act(0, 'next');
  }
  const f = t.view(0).final;
  assert.ok(t.room.game.tally.nice.p1 > t.room.game.tally.nice.p2);
  assert.deepStrictEqual(f.naughtiest, ['p1']);
  assert.deepStrictEqual(f.nicest, ['p2']);
  t.cleanup();
});
