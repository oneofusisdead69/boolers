// Whose birthday it is, at the Birthday venue (lib/birthday.js): the host picks one of the players
// (or nobody), it's kept with the room, and in the Bool Games (not the (Not) Bool Games) the
// birthday person hands out one more sip.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setup, makeRoom } = require('./helpers');
const birthday = require('../lib/birthday');
const giving = require('../lib/give');
const { createRoomStore } = require('../lib/roomStore');
const ROOM_STYLES = require('../lib/roomStyles');

test('the Birthday venue: seasonal (never Random), with its look', () => {
  const st = ROOM_STYLES.STYLES.birthday;
  assert.ok(st.seasonal && st.label === 'Birthday' && st.emoji === '🎂' && st.font);
  assert.ok(ROOM_STYLES.PICKABLE.includes('birthday'));
  assert.ok(!ROOM_STYLES.RANDOM_FROM.includes('birthday'));
});

test('the host picks whose birthday it is: one of the players, or nobody', () => {
  const room = makeRoom(3);
  room.style = 'birthday';
  assert.strictEqual(birthday.set(room, 'p1', 'p2'), false, 'only the host');
  assert.strictEqual(room.birthday, undefined);
  assert.strictEqual(birthday.set(room, 'p0', 'nobody'), false, 'only someone in the room');
  assert.strictEqual(birthday.set(room, 'p0', 'p2'), true);
  assert.strictEqual(birthday.id(room), 'p2');
  assert.deepStrictEqual(birthday.view(room), { id: 'p2', name: 'Player2' });
  // The host can pick themselves, change it, and clear it.
  assert.strictEqual(birthday.set(room, 'p0', 'p0'), true);
  assert.strictEqual(birthday.id(room), 'p0');
  assert.strictEqual(birthday.set(room, 'p1', ''), false, 'only the host clears it');
  assert.strictEqual(birthday.set(room, 'p0', ''), true);
  assert.strictEqual(birthday.view(room), null);
  assert.strictEqual(birthday.set(room, 'p0', 'p1'), true);
  assert.strictEqual(birthday.set(room, 'p0', null), true);
  assert.strictEqual(room.birthday, undefined);
});

test('it\'s only on at the Birthday venue, and goes when they leave for good', () => {
  const room = makeRoom(3);
  room.style = 'tavern';
  assert.strictEqual(birthday.set(room, 'p0', 'p1'), false, 'not at the tavern');
  room.style = 'birthday';
  birthday.set(room, 'p0', 'p1');
  // Off to another venue and back: still their birthday.
  room.style = 'tavern';
  assert.strictEqual(birthday.view(room), null);
  room.style = 'birthday';
  assert.strictEqual(birthday.id(room), 'p1');
  // Away for a game (off the list, their tab kept): it waits for them.
  const [p1] = room.players.splice(1, 1);
  assert.strictEqual(birthday.view(room), null);
  room.players.push(p1);
  assert.strictEqual(birthday.id(room), 'p1');
  // Gone for good.
  birthday.forget(room, 'p2');
  assert.strictEqual(birthday.id(room), 'p1', 'someone else leaving changes nothing');
  birthday.forget(room, 'p1');
  assert.strictEqual(room.birthday, undefined);
});

test('it\'s kept with the room through a restart', async () => {
  const file = path.join(os.tmpdir(), `rooms-bday-${process.pid}.json`);
  const store = createRoomStore({ kind: 'file', file });
  const room = { ...makeRoom(2), selectedGame: 'kingsCup', options: {}, style: 'birthday', birthday: 'p1', updatedAt: Date.now() };
  store.save(room);
  await store.flush();
  const [back] = await createRoomStore({ kind: 'file', file }).load({ games: { kingsCup: { name: 'Kings Cup' } }, log() {} });
  assert.strictEqual(back.birthday, 'p1');
  assert.deepStrictEqual(birthday.view(back), { id: 'p1', name: 'Player1' });
  // (Nobody's: nothing saved. A store's finished with once it's flushed: a new one.)
  const again = createRoomStore({ kind: 'file', file });
  again.save({ ...room, birthday: undefined });
  await again.flush();
  const [none] = await createRoomStore({ kind: 'file', file }).load({ games: { kingsCup: { name: 'Kings Cup' } }, log() {} });
  assert.ok(!('birthday' in none));
  await store.remove(room.code);
  fs.rmSync(file, { force: true });
});

// A give in a game, with player 0 handing out `sips` (all to player 1), at the Birthday venue
// with `who`'s birthday.
function giveIn(gameId, who, { style = 'birthday', alloc = null } = {}) {
  const game = require(`../games/${gameId}`);
  const t = setup(game, 3, gameId === 'quarters' ? { sips: 2 } : {});
  t.room.style = style;
  if (who) t.room.birthday = who;
  const g = t.room.game;
  if (gameId === 'quarters') {
    g.phase = 'give'; // (as after a sink)
    t.act(0, 'give', alloc ? { alloc: JSON.stringify(alloc) } : { targetId: 'p1' });
  } else {
    // Darts: the winner's banked sips, handed out at the end.
    g.phase = 'give';
    g.give = { from: 'p0', sips: 2, reason: 'banked' };
    g.gives = [];
    t.act(0, 'give', alloc ? { alloc: JSON.stringify(alloc) } : { targetId: 'p1' });
  }
  t.cleanup();
  return t;
}

test('the birthday perk: one more sip to hand out, in the Bool Games only', () => {
  // Quarters is a Bool game: the birthday person's 2 sips go out as 3.
  let t = giveIn('quarters', 'p0');
  assert.deepStrictEqual(t.drinks(), [0, 3, 0]);
  assert.ok(t.room.feed.some((f) => f.text === '🎂 Birthday perk: Player0 hands out 1 extra sip'));
  // Split, it goes to whoever got the most (the first of them, on a tie).
  t = giveIn('quarters', 'p0', { alloc: { p1: 1, p2: 1 } });
  assert.deepStrictEqual(t.drinks(), [0, 2, 1]);
  // Not their birthday, or not the Birthday venue: as it was.
  assert.deepStrictEqual(giveIn('quarters', 'p2').drinks(), [0, 2, 0]);
  assert.deepStrictEqual(giveIn('quarters', null).drinks(), [0, 2, 0]);
  assert.deepStrictEqual(giveIn('quarters', 'p0', { style: 'tavern' }).drinks(), [0, 2, 0]);
  // Darts is a (Not) Bool game: no sips handed out at all there, so no perk either.
  assert.strictEqual(require('../games/darts').menu, 'notBool');
  t = giveIn('darts', 'p0');
  assert.deepStrictEqual(t.drinks(), [0, 0, 0]);
  assert.ok(!t.room.feed.some((f) => f.text.startsWith('🎂')));
});

test('the perk goes through ctx.giveTo and a give that goes out at random too', () => {
  const t = setup(require('../games/kingsCup'), 3);
  t.room.style = 'birthday';
  t.room.birthday = 'p0';
  assert.strictEqual(t.ctx.giveTo(t.room, 'p0', 'p1', 2, 'x'), true);
  assert.strictEqual(t.room.players[1].drinks, 3);
  assert.strictEqual(t.ctx.giveTo(t.room, 'p1', 'p2', 2, 'x'), true);
  assert.strictEqual(t.room.players[2].drinks, 2, 'only the birthday person');
  const before = t.room.players.reduce((n, p) => n + p.drinks, 0);
  assert.ok(giving.auto(t.room, t.ctx, 'p0', 2, 'at random'));
  assert.strictEqual(t.room.players.reduce((n, p) => n + p.drinks, 0) - before, 3);
  t.cleanup();
});
