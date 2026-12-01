const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');
const game = require('../games/storm');
const L = require('../lib/siegeLevels');

const { T, H } = L;
const { PAD } = game;

// A game on level 1 with the level cleared out to a flat floor (ground on rows 11 and 12, bedrock
// under it), no soldiers, no pickups, the boss asleep in its arena.
function flat(players = 1) {
  const t = setup(game, players);
  t.act(0, 'start');
  t.cleanup(); // (the tests step the game by hand)
  const g = t.room.game;
  const lv = game.level(g);
  for (let y = 0; y < H; y++) for (let x = 0; x < lv.w; x++) lv.tiles[y * lv.w + x] = y === H - 1 || x === 0 || x === lv.w - 1 ? T.BEDROCK : y >= 11 ? T.GROUND : T.EMPTY;
  g.enemies = [];
  g.items = [];
  g.heroes.forEach((h, i) => Object.assign(h, { x: 3.5 + i, y: 11, vx: 0, vy: 0, inv: 0 }));
  const run = (n = 1) => { for (let i = 0; i < n; i++) game.step(t.room, t.ctx); };
  const set = (x, y, tile) => { lv.tiles[y * lv.w + x] = tile; };
  const at = (x, y) => lv.tiles[y * lv.w + x];
  const pad = (i, ...keys) => t.act(i, 'pad', { b: keys.reduce((b, k) => b | PAD[k], 0) });
  return { t, g, lv, run, set, at, pad, hero: g.heroes[0] };
}

test('heroes fall, land, and run until a wall stops them', () => {
  const { hero, run, pad, set } = flat();
  hero.y = 5;
  run(30);
  assert.strictEqual(hero.y, 11, 'landed on the floor');
  assert.ok(hero.ground);
  for (let y = 8; y < 11; y++) set(12, y, T.BRICK);
  pad(0, 'right');
  run(40);
  assert.ok(Math.abs(hero.x - (12 - 0.3)) < 0.01, `stopped at the wall (${hero.x})`);
  assert.strictEqual(hero.y, 11);
});

test('jumping: up onto a two-tile step, but not a four-tile wall', () => {
  const { hero, run, pad, set } = flat();
  for (let x = 6; x < 14; x++) { set(x, 10, T.BRICK); set(x, 9, T.BRICK); }
  pad(0, 'right', 'jump');
  run(25);
  assert.ok(hero.x > 6 && hero.y === 9, `on top of the step (${hero.x}, ${hero.y})`);
  const b = flat();
  for (let y = 7; y < 11; y++) b.set(6, y, T.BRICK);
  b.pad(0, 'right', 'jump');
  b.run(25);
  assert.ok(b.hero.x < 6, 'four tiles is too high');
});

test('platforms: jump up through, stand on, hold down and jump to drop through', () => {
  const { hero, run, pad, set } = flat();
  for (let x = 2; x <= 6; x++) set(x, 8, T.PLANK);
  pad(0, 'jump');
  run(4);
  pad(0);
  run(30);
  assert.strictEqual(hero.y, 8, 'standing on the plank');
  pad(0, 'down', 'jump');
  run(2);
  pad(0);
  run(25);
  assert.strictEqual(hero.y, 11, 'dropped through to the floor');
});

test('ladders: climb up, stand on top, climb down', () => {
  const { hero, run, pad, set } = flat();
  for (let y = 7; y <= 10; y++) set(3, y, T.LADDER);
  pad(0, 'up');
  run(30);
  pad(0);
  run(10);
  assert.strictEqual(hero.y, 7, `on top of the ladder (${hero.y})`);
  assert.ok(hero.ground);
  pad(0, 'down');
  run(30);
  assert.strictEqual(hero.y, 11, 'back down');
});

test('a swing kills a footman, and blocking stops his spear', () => {
  const f = flat();
  const { g, hero, run, pad } = f;
  g.enemies.push({ id: 900, k: 'footman', x: 4.6, y: 11, vx: 0, vy: 0, face: -1, ground: true, wall: 0, hp: 2, inv: 0, cd: 5, st: 'walk', stT: 0, stun: 0, home: 4.6, awake: true });
  pad(0, 'attack');
  run(1);
  pad(0);
  run(2);
  assert.strictEqual(g.enemies.length, 0, 'the footman is down');
  assert.strictEqual(g.scores.p0.kills, 1);
  // Blocking (hold down) toward a footman's blow: no harm. Not blocking: a heart gone.
  const b = flat();
  b.g.enemies.push({ id: 901, k: 'footman', x: 4.6, y: 11, vx: 0, vy: 0, face: -1, ground: true, wall: 0, hp: 2, inv: 0, cd: 0, st: 'walk', stT: 0, stun: 0, home: 4.6, awake: true });
  b.pad(0, 'down');
  b.run(20);
  assert.strictEqual(b.hero.hp, 4, 'blocked');
  b.pad(0);
  b.run(40);
  assert.ok(b.hero.hp < 4, 'hit when not blocking');
});

test('crates break with a swing; a cage takes two and frees a prisoner (a life)', () => {
  const { g, hero, run, pad, set, at } = flat();
  set(4, 10, T.CRATE);
  pad(0, 'attack');
  run(1);
  pad(0);
  assert.strictEqual(at(4, 10), T.EMPTY);
  set(4, 10, T.CAGE);
  run(10);
  const lives = g.lives;
  for (let i = 0; i < 2; i++) { pad(0, 'attack'); run(1); pad(0); run(10); }
  assert.strictEqual(at(4, 10), T.EMPTY);
  assert.strictEqual(g.lives, lives + 1);
  assert.strictEqual(g.scores.p0.freed, 1);
  assert.ok(hero.hp > 0);
});

test('spikes cost a life, and the hero comes back', () => {
  const { g, hero, run, pad, set } = flat();
  set(6, 11, T.EMPTY);
  set(6, 12, T.SPIKES);
  hero.x = 6.5;
  run(20);
  assert.ok(hero.dead, 'down on the spikes');
  assert.strictEqual(g.lives, game.LIVES - 1);
  pad(0);
  run(70);
  assert.ok(!hero.dead, 'back on their feet');
  assert.ok(hero.x < 6 || hero.x > 7, 'not back on the spikes');
});

test('out of lives with everyone down: game over, and the host tries again', () => {
  const { t, g, hero, run } = flat(2);
  g.lives = 0;
  for (const h of g.heroes) game.hurtHero(g, game.level(g), h, 9, h.x + 1, { blockable: false });
  run(1);
  assert.strictEqual(g.phase, 'lost');
  assert.deepStrictEqual(game.waitingOn(t.room), ['p0']);
  t.act(1, 'retry');
  assert.strictEqual(g.phase, 'lost', 'only the host');
  t.act(0, 'retry');
  assert.strictEqual(g.phase, 'play');
  assert.strictEqual(g.zone, 0);
  assert.strictEqual(g.lives, game.LIVES);
  assert.ok(g.heroes.every((h) => !h.dead));
  assert.ok(hero);
  t.cleanup();
});

test('beating the boss opens the way to the next level; the king wins it', () => {
  const { t, g, lv, run, pad } = flat();
  game.closeGate(g, lv);
  const b = g.boss;
  assert.ok(b.active);
  const h = g.heroes[0];
  Object.assign(h, { x: b.x - 1.6, y: b.y, face: 1 });
  b.hp = 1;
  pad(0, 'attack');
  run(1);
  assert.strictEqual(g.phase, 'clear');
  assert.strictEqual(g.scores.p0.bosses, 1);
  t.fireTimer();
  assert.strictEqual(g.phase, 'play');
  assert.strictEqual(g.zone, 1);
  // The last level.
  game.startLevel(t.room, t.ctx, 3);
  const lv3 = game.level(g);
  game.closeGate(g, lv3);
  g.boss.hp = 0;
  run(1);
  assert.strictEqual(g.phase, 'over');
  assert.deepStrictEqual(game.waitingOn(t.room), []);
  t.cleanup();
});

test('what is no longer held up falls, and crushes what is under it', () => {
  const { g, lv, run, set, at } = flat();
  // A brick ledge, three wide and two deep, held up by one brick on the floor.
  for (let x = 8; x <= 10; x++) { set(x, 7, T.BRICK); set(x, 8, T.BRICK); }
  set(8, 9, T.BRICK);
  set(8, 10, T.BRICK);
  g.enemies.push({ id: 902, k: 'guard', x: 10.5, y: 11, vx: 0, vy: 0, face: -1, ground: true, wall: 0, hp: 4, inv: 0, cd: 5, st: 'walk', stT: 0, stun: 0, home: 10.5, awake: true });
  const hero = g.heroes[0];
  Object.assign(hero, { x: 9.5, y: 11 });
  game.breakTile(g, lv, 10 * lv.w + 8, null);
  run(1);
  assert.strictEqual(g.crumbles.length, 1, 'it creaks');
  assert.strictEqual(at(9, 7), T.BRICK, 'still up while it creaks');
  run(40);
  assert.strictEqual(at(9, 7), T.EMPTY, 'down it came');
  let landed = 0;
  for (let x = 8; x <= 10; x++) for (let y = 8; y <= 10; y++) if (at(x, y) === T.BRICK) landed++;
  assert.ok(landed >= 4, `the blocks landed back in the grid (${landed})`);
  assert.strictEqual(g.bodies.length, 0);
  assert.strictEqual(g.enemies.length, 0, 'the guard was crushed');
  assert.ok(hero.hp < 4, 'the hero took a hit');
  assert.ok(!hero.dead);
  // And a hanging pillar cut from its ceiling.
  const f = flat();
  for (let y = 0; y < 8; y++) f.set(20, y, T.PILLAR);
  f.set(20, 0, T.BEDROCK);
  game.breakTile(f.g, f.lv, 1 * f.lv.w + 20, null);
  f.run(40);
  assert.strictEqual(f.at(20, 2), T.EMPTY);
  assert.strictEqual(f.at(20, 10), T.PILLAR, 'the stub fell to the floor');
});

test('a keg goes off when hit: it breaks tiles round it and sets off the next keg', () => {
  const { g, lv, hero, run, pad, set, at } = flat();
  set(5, 10, T.KEG);
  set(7, 10, T.KEG);
  set(8, 9, T.BRICK);
  set(8, 10, T.BRICK);
  pad(0, 'attack');
  run(1);
  pad(0, 'left');
  run(10);
  pad(0);
  assert.strictEqual(at(5, 10), T.KEG, 'a fuse first');
  run(40);
  assert.strictEqual(at(5, 10), T.EMPTY, 'boom');
  assert.strictEqual(at(7, 10), T.EMPTY, 'the next keg went too');
  assert.strictEqual(at(8, 10), T.EMPTY, 'and broke the wall beside it');
  assert.ok(g.mods[10 * lv.w + 8] === T.EMPTY);
  assert.ok(hero.hp <= 4);
});

test('a bomb thrown at a reinforced wall breaks it; a sword only clangs', () => {
  const { hero, run, pad, set, at } = flat();
  set(6, 9, T.BLAST);
  set(6, 10, T.BLAST);
  hero.x = 5.2;
  pad(0, 'attack');
  run(1);
  pad(0);
  assert.strictEqual(at(6, 10), T.BLAST);
  hero.x = 3.5;
  const before = hero.bombs;
  pad(0, 'bomb');
  run(1);
  pad(0, 'left');
  run(50);
  assert.strictEqual(hero.bombs, before - 1);
  assert.strictEqual(at(6, 10), T.EMPTY);
  assert.strictEqual(at(6, 9), T.EMPTY);
});

test('fire spreads through wood, burns it away, and stops at stone and water', () => {
  const { g, lv, run, set, at } = flat();
  for (let x = 5; x <= 8; x++) set(x, 10, T.HAY);
  set(9, 10, T.BRICK);
  set(10, 10, T.HAY);
  set(13, 10, T.HAY);
  set(14, 10, T.HAY);
  set(15, 10, T.WATER);
  game.ignite(g, lv, 10 * lv.w + 5);
  game.ignite(g, lv, 10 * lv.w + 13);
  assert.strictEqual(g.fire[10 * lv.w + 14], undefined);
  g.heroes[0].x = 1.5;
  run(200);
  for (let x = 5; x <= 8; x++) assert.strictEqual(at(x, 10), T.EMPTY, `hay at ${x} burnt`);
  assert.strictEqual(at(9, 10), T.BRICK, 'stone does not burn');
  assert.strictEqual(at(10, 10), T.HAY, 'fire does not jump the stone');
  assert.strictEqual(at(13, 10), T.EMPTY);
  assert.strictEqual(at(14, 10), T.HAY, 'next to water, it never caught');
  assert.deepStrictEqual(g.fire, {});
});

test('standing in a fire hurts', () => {
  const { g, lv, hero, run, set } = flat();
  set(3, 11, T.PLANK);
  game.ignite(g, lv, 11 * lv.w + 3);
  run(10);
  assert.ok(hero.hp < 4);
});

test('every level has secret rooms you can dig into', () => {
  let found = 0;
  for (let z = 0; z < 4; z++) {
    for (let seed = 1; seed <= 25; seed++) {
      const lv = L.generate(z, seed);
      for (const s of lv.secrets) {
        found++;
        const at = (x, y) => lv.tiles[y * lv.w + x];
        for (let x = s.x; x < s.x + s.w; x++) for (let y = s.y; y < s.y + s.h; y++) assert.strictEqual(at(x, y), T.EMPTY);
        // Sealed all round, by tiles a hero can break.
        for (let x = s.x - 1; x <= s.x + s.w; x++) {
          assert.ok(L.TOUGH[at(x, s.y - 1)], 'roof');
          assert.ok(at(x, s.y + s.h) === T.BEDROCK || L.TOUGH[at(x, s.y + s.h)], 'floor');
        }
        for (let y = s.y; y < s.y + s.h; y++) assert.ok(L.TOUGH[at(s.x - 1, y)] && L.TOUGH[at(s.x + s.w, y)], 'walls');
        assert.ok(lv.items.some((it) => it.x >= s.x && it.x < s.x + s.w && it.y >= s.y && it.y < s.y + s.h), 'treasure inside');
      }
    }
  }
  assert.ok(found > 40, `secret rooms (${found})`);
  // In the game: dig down into one and take the treasure.
  const t = setup(game, 1);
  let g;
  let room;
  for (let tries = 0; tries < 20; tries++) {
    t.act(0, tries ? 'retry' : 'start');
    g = t.room.game;
    room = game.level(g).secrets[0];
    if (room) break;
    g.phase = 'lost';
  }
  t.cleanup();
  const lv = game.level(g);
  g.enemies = [];
  const hero = g.heroes[0];
  Object.assign(hero, { x: room.x + 0.5, y: room.y - 1, vx: 0, vy: 0, inv: 9 });
  const gold = g.scores.p0.gold;
  for (let n = 0; n < 40 && hero.y < room.y + 2; n++) {
    t.act(0, 'pad', { b: PAD.down | PAD.attack }); // (hold down and swing: dig)
    game.step(t.room, t.ctx);
    t.act(0, 'pad', { b: 0 });
    for (let k = 0; k < 10; k++) game.step(t.room, t.ctx);
  }
  assert.strictEqual(hero.y, room.y + 2, `dug down into the room (${hero.y})`);
  for (let k = 0; k < 40; k++) { t.act(0, 'pad', { b: PAD.right }); game.step(t.room, t.ctx); }
  assert.ok(g.scores.p0.gold > gold || hero.bombs > 2, 'found the treasure');
  assert.ok(lv);
});

test('each level has two or three spots you must break through, and can be finished once they are', () => {
  for (let z = 0; z < 4; z++) {
    for (let seed = 1; seed <= 60; seed++) {
      const lv = L.generate(z, seed);
      assert.ok(lv.required.length >= 2 && lv.required.length <= 3, `zone ${z} seed ${seed}: ${lv.required.length} spots`);
      assert.strictEqual(L.reachable(lv), false, `zone ${z} seed ${seed}: no way through without breaking them`);
      const broken = lv.tiles.slice();
      for (const r of lv.required) {
        for (const i of r.tiles) {
          // Breakable with what's there: a weapon (rubble, a door), or the keg beside a blast wall.
          if (r.kind === 'blast') {
            assert.strictEqual(lv.tiles[i], T.BLAST);
            assert.strictEqual(lv.tiles[r.tiles[1] - 1], T.KEG, 'a keg beside it');
          } else assert.ok(L.TOUGH[lv.tiles[i]], `${r.kind} breaks under a weapon`);
          broken[i] = T.EMPTY;
        }
        if (r.kind === 'blast') broken[r.tiles[1] - 1] = T.EMPTY;
      }
      assert.strictEqual(L.reachable(lv, broken), true, `zone ${z} seed ${seed}: through once they're broken`);
      // The same level from the same seed.
      assert.deepStrictEqual(L.generate(z, seed).tiles, lv.tiles);
    }
  }
});

test('the gamepad only sends what changed, quietly; taps between ticks still count', () => {
  const { t, hero, run } = flat();
  assert.strictEqual(game.handle(t.room, t.room.players[0], { type: 'pad', b: PAD.jump }, t.ctx), 'quiet');
  game.handle(t.room, t.room.players[0], { type: 'pad', b: 0 }, t.ctx);
  run(3);
  assert.ok(hero.vy < 0 || hero.y < 11, 'the tap jumped');
});

test('a tick streams positions and changes, and the view carries the level', () => {
  const t = setup(game, 2);
  const sent = [];
  t.ctx.signal = (room, ev, d) => sent.push([ev, d]);
  t.act(0, 'pick', { hero: 3 });
  t.act(1, 'pick', { hero: 3 });
  t.act(0, 'start');
  const g = t.room.game;
  assert.deepStrictEqual(g.heroes.map((h) => [h.hero, h.tint]), [[3, 0], [3, 1]], 'the same hero, a second colour');
  g.clock = Date.now();
  t.fireTimer();
  assert.strictEqual(sent.length, 1);
  const [ev, d] = sent[0];
  assert.strictEqual(ev, 'storm');
  assert.strictEqual(d.h.length, 2);
  assert.ok(Array.isArray(d.e) && Array.isArray(d.p));
  const v = game.view(t.room, t.room.players[1]);
  assert.strictEqual(v.me, 1);
  assert.strictEqual(v.seed, g.seed);
  assert.ok(v.snap && v.snap.h.length === 2);
  assert.ok(JSON.stringify(v).length < 20000, 'a small view');
  assert.ok(!JSON.stringify(g).includes('"tiles"'), 'the level is not in the saved state');
  t.cleanup();
});
