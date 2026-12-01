// Storm the Keep: a co-op castle platformer. One to four heroes (more share the heroes, each in
// their own colour) fight through four levels, from the siege lines outside the walls to the
// keep, each ending in a boss behind a portcullis. Points only, no sips.
//
// The server runs the game (physics, combat, enemies, the castle falling down) on the wall clock,
// like Track Racing: phones are gamepads and send only what changed ({ type: 'pad', b }: a bit
// for each button held), never broadcast; every tick everything that moves goes out to every
// screen with ctx.signal('storm'), and the screens interpolate. The whole state is only re-sent
// when the game moves on (a level cleared, game over) or someone changes hero.
//
// Levels come from lib/siegeLevels.js: the seed travels and every screen builds the same level.
// What's been broken since goes out as changes (`mods` in the view, then per-tick deltas).
//
// Destruction is the heart of it:
// - Hits chip tiles (TOUGH hits each; the axe and flail hit twice as hard). Kegs light a fuse,
//   reinforced walls only give to blasts.
// - Kegs and bombs blow up: tiles round them break (or crack), everyone in range is hurt, kegs
//   nearby go off too, wood catches fire.
// - Fire spreads through wood (planks, crates, hay, timber, carpet, ladders), burns it away and
//   hurts whoever stands in it; it never takes hold next to water; stone doesn't burn.
// - Support: when a tile goes, the solid tiles round it are checked (a flood fill, capped) for a
//   way through solid tiles to an anchor: bedrock, the portcullis, or a platform (planks and
//   carpets hang from brackets: they never fall, only break or burn, and hold up what rests on
//   them). Ladders are fixed to the wall: they don't fall and hold nothing up. A group with no
//   anchor creaks for a moment (longer for a big one) and comes down: each tile a falling block
//   that lands back in the grid (or shatters, if it fell far), crushing whatever it lands on.
// - Some enemies break things too: the oiler's burning oil, the mage's orb, the gatekeeper's
//   slam, the gargoyle diving through masonry, the king's flaming daggers.
//
// Bots sit this one out.

const L = require('../lib/siegeLevels');
const { clamp } = require('../lib/random');

const { T, SOLID, ONE_WAY, TOUGH, FLAMMABLE, ZONES, H } = L;

const TICK_MS = 50;
const DT = TICK_MS / 1000;
const SUB = 3;
const LIVES = 5;
const CLEAR_MS = 6000;

// Bits of the gamepad ({ type: 'pad', b }).
const PAD = { left: 1, right: 2, up: 4, down: 8, jump: 16, attack: 32, bomb: 64 };

// Movement, in tiles and seconds.
const G = 52;
const JUMP = 18.5; // (up three tiles: onto a platform, over a low wall)
const MAXFALL = 18;
const CLIMB = 4.5;
const HW = 0.3; // heroes: half as wide...
const HH = 1.2; // ...and as tall
const LEASH = 20; // the most the heroes can spread out (the TV shows about 25 tiles across)

// The heroes (public/games/siege/art.js draws them, and has their stories).
const HEROES = [
  { id: 'brickwell', name: 'Sir Brickwell', weapon: 'sword', hearts: 4, speed: 2, reflect: true },
  { id: 'hilda', name: 'Hilda Gorehorn', weapon: 'axe', hearts: 3, speed: 3 },
  { id: 'thunk', name: 'Brother Thunk', weapon: 'flail', hearts: 3, speed: 2 },
  { id: 'nim', name: 'Nim Quickfingers', weapon: 'daggers', hearts: 2, speed: 5, doubleJump: true },
];
// dmg to soldiers, tile hits per swing, reach (how far the swing goes), cooldown.
const WEAPONS = {
  sword: { dmg: 2, tile: 1, reach: 1.55, cd: 0.34 },
  axe: { dmg: 2, tile: 2, reach: 1.3, cd: 0.4 },
  flail: { dmg: 3, tile: 2, reach: 1.8, cd: 0.48 },
  daggers: { dmg: 1, tile: 1, reach: 1.05, cd: 0.2 },
};
const runSpeed = (h) => 5.5 + HEROES[h.hero].speed * 0.4;

// The soldiers. melee: { reach, wind, cd }; ranged: { shot, speed, range, keep, wind, cd }.
const KINDS = {
  footman: { hp: 2, speed: 2.2, melee: { reach: 1.1, wind: 0.45, cd: 1.3 } },
  guard: { hp: 4, speed: 2, melee: { reach: 1.7, wind: 0.5, cd: 1.4 } },
  shield: { hp: 3, speed: 1.8, shield: true, melee: { reach: 1.1, wind: 0.45, cd: 1.4 } },
  archer: { hp: 1, speed: 2, ranged: { shot: 'arrow', speed: 11, range: 9, keep: 4, wind: 0.6, cd: 2.2 } },
  crossbow: { hp: 2, speed: 1.6, ranged: { shot: 'bolt', speed: 15, range: 10, keep: 5, wind: 0.8, cd: 3 } },
  hound: { hp: 1, speed: 4.5, lunge: true },
  oiler: { hp: 2, speed: 1.2, ranged: { shot: 'pot', range: 7, keep: 3, wind: 0.7, cd: 3 } },
  mage: { hp: 2, speed: 1.5, ranged: { shot: 'orb', speed: 4, range: 9, keep: 5, wind: 0.8, cd: 3.2 } },
};
const KIND_IDS = Object.keys(KINDS);
const EW = 0.3; // soldiers' half width
const EH = 1.2;

const BOSSES = {
  gatekeeper: { hp: 18, per: 8 },
  marshal: { hp: 22, per: 8 },
  gargoyle: { hp: 20, per: 8 },
  king: { hp: 26, per: 10 },
};
const BW = 1.2; // bosses' half width
const BH = 2.6;

// What burns how long (seconds).
const BURN = { [T.HAY]: 2.5, [T.PLANK]: 3.5, [T.CARPET]: 3.5, [T.LADDER]: 3.5, [T.CRATE]: 4, [T.TIMBER]: 6 };
const SPREAD_AT = [0.8, 2]; // a fire reaches out to its neighbours at these ages
const MAX_FIRES = 250;
const MAX_BODIES = 150;
const CHECK_CAP = 400; // the most tiles one support check looks at
const CHECKS_PER_TICK = 12;

// Screens are told about moments with these (fx in the tick).
const FX = ['spark', 'hit', 'break', 'shatter', 'boom', 'smoke', 'steam', 'free', 'die', 'block', 'creak', 'quake', 'pick', 'down', 'up', 'clang', 'land'];
const SHOTS = ['arrow', 'bolt', 'pot', 'orb', 'fireball', 'dagger', 'bomb'];

const DEV = typeof process !== 'undefined' && process.env && process.env.STORM_DEV === '1';

// ---------- The level ----------
// The tiles live off the state (not saved, not in JSON): rebuilt from the seed and the changes.

function hidden(g, key, make) {
  if (!Object.prototype.hasOwnProperty.call(g, key)) Object.defineProperty(g, key, { value: make(), writable: true, configurable: true, enumerable: false });
  return g[key];
}
function level(g) {
  const want = `${g.zone}:${g.seed}`;
  const lv = hidden(g, '_lv', () => null);
  if (lv && lv.key === want) return lv;
  const made = L.generate(g.zone, g.seed);
  made.key = want;
  for (const [i, t] of Object.entries(g.mods || {})) made.tiles[Number(i)] = t;
  g._lv = made;
  return made;
}
// What happened this tick, for the screens (never saved).
function news(g) {
  hidden(g, '_news', () => null);
  if (!g._news) g._news = { fx: [], delta: [], dmg: [], checks: [], fire: false, items: false, scores: true, crumble: false, shake: 0 };
  return g._news;
}

const tileAt = (lv, x, y) => (x < 0 || x >= lv.w || y >= H ? T.BEDROCK : y < 0 ? T.EMPTY : lv.tiles[y * lv.w + x]);
const blocks = (t) => SOLID.has(t) || t === T.GATE;
const solidAt = (lv, x, y) => blocks(tileAt(lv, Math.floor(x), Math.floor(y)));
const isLadder = (lv, x, y) => tileAt(lv, Math.floor(x), Math.floor(y)) === T.LADDER;
// A platform you can stand on from above: planks, carpets and the top of a ladder.
const ledge = (lv, cx, cy) => {
  const t = tileAt(lv, cx, cy);
  return ONE_WAY.has(t) || (t === T.LADDER && tileAt(lv, cx, cy - 1) !== T.LADDER);
};
const hazardAt = (lv, x, y) => { const t = tileAt(lv, Math.floor(x), Math.floor(y)); return t === T.SPIKES || t === T.WATER; };

function fx(g, kind, x, y, extra = 0) {
  news(g).fx.push([FX.indexOf(kind), Math.round(x * 100), Math.round(y * 100), extra]);
}

function score(g, id, what, points) {
  if (!id || !g.scores[id]) return;
  const s = g.scores[id];
  if (what) s[what] = (s[what] || 0) + 1;
  s.points += points;
  news(g).scores = true;
}

function setTile(g, lv, idx, t) {
  if (lv.tiles[idx] === t) return;
  lv.tiles[idx] = t;
  g.mods[idx] = t;
  if (g.dmg[idx]) { delete g.dmg[idx]; news(g).dmg.push(idx, 0); }
  if (g.fire[idx] != null && !FLAMMABLE.has(t)) { delete g.fire[idx]; news(g).fire = true; }
  news(g).delta.push(idx, t);
  // Whatever it held up has to find another way to the ground.
  if (!SOLID.has(t)) {
    const x = idx % lv.w;
    const y = Math.floor(idx / lv.w);
    for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < lv.w && ny >= 0 && ny < H) news(g).checks.push(ny * lv.w + nx);
    }
  }
}

// A tile broken (by a hit, a blast, a fire, a fall). `by`: the hero to thank.
function breakTile(g, lv, idx, by, how = 'hit') {
  const t = lv.tiles[idx];
  if (t === T.EMPTY || t === T.BEDROCK || t === T.GATE) return;
  const x = idx % lv.w;
  const y = Math.floor(idx / lv.w);
  setTile(g, lv, idx, T.EMPTY);
  fx(g, how === 'burn' ? 'smoke' : 'break', x + 0.5, y + 0.5, t);
  if (t === T.CAGE) freePrisoner(g, x + 0.5, y + 1, by);
  else if (t === T.KEG) explode(g, lv, x + 0.5, y + 0.5, by);
  else if (t === T.CRATE) {
    score(g, by, null, 2);
    // Every so often there's a bomb in a crate.
    if ((x * 7 + y * 3 + g.seed) % 5 === 0) addItem(g, 'bomb', x + 0.5, y + 1);
  }
}

// A hit (or a crack from a blast or a slam) on a tile: n hits of its TOUGH.
function hitTile(g, lv, idx, n, by, how = 'hit') {
  const t = lv.tiles[idx];
  if (t === T.KEG) return lightKeg(g, lv, idx, how === 'blast' ? 0.15 : 1.2, by);
  if (!TOUGH[t]) {
    if (t === T.BLAST || t === T.BEDROCK || t === T.GATE) fx(g, 'clang', (idx % lv.w) + 0.5, Math.floor(idx / lv.w) + 0.5);
    return;
  }
  const hits = (g.dmg[idx] || 0) + n;
  if (hits >= TOUGH[t]) breakTile(g, lv, idx, by, how);
  else {
    g.dmg[idx] = hits;
    news(g).dmg.push(idx, hits);
    fx(g, 'hit', (idx % lv.w) + 0.5, Math.floor(idx / lv.w) + 0.5, t);
  }
}

function freePrisoner(g, x, y, by) {
  g.lives += 1;
  g.freed += 1;
  score(g, by, 'freed', 50);
  fx(g, 'free', x, y);
}

function addItem(g, k, x, y) {
  g.items.push({ id: ++g.nextId, k, x, y, vy: 0 });
  news(g).items = true;
}

// ---------- Kegs, bombs, blasts ----------

function lightKeg(g, lv, idx, fuse, by) {
  const lit = g.kegs.find((k) => k.idx === idx);
  if (lit) { lit.t = Math.min(lit.t, fuse); return; }
  g.kegs.push({ idx, t: fuse, by: by || null });
  fx(g, 'spark', (idx % lv.w) + 0.5, Math.floor(idx / lv.w) + 0.3);
}

function explode(g, lv, x, y, by) {
  fx(g, 'boom', x, y);
  news(g).shake = Math.max(news(g).shake, 1);
  const cx = Math.floor(x);
  const cy = Math.floor(y);
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (tx < 0 || tx >= lv.w || ty < 0 || ty >= H) continue;
      const d = Math.hypot(tx + 0.5 - x, ty + 0.5 - y);
      if (d > 2.7) continue;
      const idx = ty * lv.w + tx;
      const t = lv.tiles[idx];
      if (t === T.KEG) lightKeg(g, lv, idx, 0.15, by);
      else if (t === T.BLAST) { if (d <= 2.3) breakTile(g, lv, idx, by, 'blast'); }
      else if (TOUGH[t]) {
        if (d <= 1.8) breakTile(g, lv, idx, by, 'blast');
        else hitTile(g, lv, idx, 2, by, 'blast');
      }
      if (d <= 2.3) ignite(g, lv, idx);
    }
  }
  for (const h of g.heroes) {
    if (h.dead) continue;
    const d = Math.hypot(h.x - x, h.y - HH / 2 - y);
    if (d < 3) hurtHero(g, lv, h, d < 1.6 ? 2 : 1, x, { blockable: false, kb: 9 });
  }
  for (const e of g.enemies) {
    if (e.hp > 0 && Math.hypot(e.x - x, e.y - EH / 2 - y) < 3) hurtEnemy(g, lv, e, 5, x, by, { kb: 9 });
  }
  const b = g.boss;
  if (b && b.hp > 0 && Math.hypot(b.x - x, b.y - BH / 2 - y) < 3.4) hurtBoss(g, lv, b, 4, by);
}

// ---------- Fire ----------

const wet = (lv, idx) => {
  const x = idx % lv.w;
  const y = Math.floor(idx / lv.w);
  return [[0, -1], [-1, 0], [1, 0], [0, 1]].some(([dx, dy]) => tileAt(lv, x + dx, y + dy) === T.WATER);
};

function ignite(g, lv, idx) {
  const t = lv.tiles[idx];
  if (!FLAMMABLE.has(t) || g.fire[idx] != null || wet(lv, idx)) return;
  if (t === T.KEG) return lightKeg(g, lv, idx, 0.6, null);
  if (Object.keys(g.fire).length >= MAX_FIRES) return;
  g.fire[idx] = 0;
  news(g).fire = true;
}
// Fire on the floor where a pot of oil broke (or a fireball landed), wherever it's not wood.
function flame(g, lv, x, y) {
  const cx = Math.floor(x);
  let cy = Math.floor(y);
  if (blocks(tileAt(lv, cx, cy))) cy -= 1;
  // Down to the floor.
  while (cy < H - 1 && !blocks(tileAt(lv, cx, cy + 1)) && !ledge(lv, cx, cy + 1)) cy++;
  for (const idx of [cy * lv.w + cx, (cy + 1) * lv.w + cx]) ignite(g, lv, idx);
  if (tileAt(lv, cx, cy) === T.WATER) return fx(g, 'steam', cx + 0.5, cy + 0.5);
  if (g.flames.length < 30) g.flames.push({ x: cx, y: cy, t: 3 });
  news(g).fire = true;
}

function burn(g, lv) {
  for (const key of Object.keys(g.fire)) {
    const idx = Number(key);
    const t = lv.tiles[idx];
    if (!FLAMMABLE.has(t)) { delete g.fire[key]; news(g).fire = true; continue; }
    if (wet(lv, idx)) { delete g.fire[key]; news(g).fire = true; fx(g, 'steam', (idx % lv.w) + 0.5, Math.floor(idx / lv.w) + 0.5); continue; }
    const was = g.fire[key];
    const now = was + DT;
    g.fire[key] = Math.round(now * 1000) / 1000;
    if (SPREAD_AT.some((s) => was < s && now >= s)) {
      const x = idx % lv.w;
      const y = Math.floor(idx / lv.w);
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && nx < lv.w && ny >= 0 && ny < H) ignite(g, lv, ny * lv.w + nx);
      }
    }
    if (now >= (BURN[t] || 3)) breakTile(g, lv, idx, null, 'burn');
  }
  for (const f of g.flames) {
    f.t -= DT;
    if (Math.abs(f.t - 1.5) < DT / 2) for (const [dx, dy] of [[-1, 0], [1, 0], [0, 1]]) { const nx = f.x + dx; const ny = f.y + dy; if (nx >= 0 && nx < lv.w && ny < H) ignite(g, lv, ny * lv.w + nx); }
  }
  if (g.flames.some((f) => f.t <= 0)) { g.flames = g.flames.filter((f) => f.t > 0); news(g).fire = true; }
}

// Whether a box (x ± hw, from y - hh to y) is in a fire (or standing on one).
function inFire(g, lv, x, y, hw, hh) {
  const x0 = Math.floor(x - hw);
  const x1 = Math.floor(x + hw - 1e-6);
  const y0 = Math.floor(y - hh);
  const y1 = Math.floor(y + 0.05);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (g.fire[cy * lv.w + cx] != null && g.fire[cy * lv.w + cx] > 0.2) return true;
    }
  }
  return g.flames.some((f) => f.x >= x0 && f.x <= x1 && f.y >= y0 && f.y <= Math.floor(y - 0.01));
}

// ---------- Support: what's no longer held up comes down ----------

const ANCHOR = new Set([T.BEDROCK, T.GATE, T.PLANK, T.CARPET]);

function crumbling(g) {
  const set = new Set();
  for (const c of g.crumbles) for (const i of c.tiles) set.add(i);
  return set;
}

function supportCheck(g, lv, start, busy) {
  const t0 = lv.tiles[start];
  if (!SOLID.has(t0) || ANCHOR.has(t0) || busy.has(start)) return;
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const i = stack.pop();
    const x = i % lv.w;
    const y = Math.floor(i / lv.w);
    for (const [dx, dy] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= lv.w || ny >= H) return; // the edge of the world holds
      if (ny < 0) continue;
      const n = ny * lv.w + nx;
      const t = lv.tiles[n];
      if (ANCHOR.has(t)) return;
      if (SOLID.has(t) && !seen.has(n) && !busy.has(n)) {
        seen.add(n);
        if (seen.size > CHECK_CAP) return; // (a big mass: call it held)
        stack.push(n);
      }
    }
  }
  const tiles = [...seen];
  for (const i of tiles) busy.add(i);
  // A big lump creaks a while first (fair warning); a loose block or two just drops.
  const t = tiles.length >= 4 ? 0.8 : 0.25;
  g.crumbles.push({ tiles, t });
  news(g).crumble = true;
  const mid = tiles.reduce((a, i) => [a[0] + (i % lv.w), a[1] + Math.floor(i / lv.w)], [0, 0]);
  fx(g, 'creak', mid[0] / tiles.length + 0.5, mid[1] / tiles.length + 0.5, tiles.length);
}

function settle(g, lv) {
  const n = news(g);
  if (n.checks.length) {
    const busy = crumbling(g);
    const todo = [...new Set(n.checks)];
    n.checks = todo.slice(CHECKS_PER_TICK); // (the rest wait for the next tick)
    for (const i of todo.slice(0, CHECKS_PER_TICK)) supportCheck(g, lv, i, busy);
  }
  for (const c of g.crumbles) {
    c.t -= DT;
    if (c.t > 0) continue;
    // Down it comes: lowest first, so the ones above land on them.
    const tiles = c.tiles.filter((i) => SOLID.has(lv.tiles[i]) && !ANCHOR.has(lv.tiles[i])).sort((a, b) => b - a);
    for (const i of tiles) {
      const t = lv.tiles[i];
      const x = i % lv.w;
      const y = Math.floor(i / lv.w);
      setTile(g, lv, i, T.EMPTY);
      if (g.fire[i] != null) delete g.fire[i];
      if (g.bodies.length >= MAX_BODIES) { fx(g, 'shatter', x + 0.5, y + 0.5, t); continue; }
      g.bodies.push({ x, y, y0: y, vy: 0, t, hit: [] });
    }
  }
  if (g.crumbles.some((c) => c.t <= 0)) { g.crumbles = g.crumbles.filter((c) => c.t > 0); n.crumble = true; }
}

// The falling blocks, one step.
function fallStep(g, lv, dt) {
  if (!g.bodies.length) return;
  g.bodies.sort((a, b) => b.y - a.y);
  const keep = [];
  for (const b of g.bodies) {
    b.vy = Math.min(20, b.vy + 40 * dt);
    const ny = b.y + b.vy * dt;
    const below = Math.floor(ny) + 1;
    const tb = tileAt(lv, b.x, below);
    // Crushing whatever it falls on.
    if (b.vy > 3) crush(g, lv, b, ny);
    if (below >= H || blocks(tb) || ONE_WAY.has(tb)) {
      const row = Math.floor(ny);
      const idx = row * lv.w + b.x;
      if (row < 0 || row - b.y0 > 4) {
        // Too far: it shatters (a cage lets its prisoner out, a keg goes up).
        fx(g, 'shatter', b.x + 0.5, row + 0.5, b.t);
        if (b.t === T.CAGE) freePrisoner(g, b.x + 0.5, row + 1, null);
        if (b.t === T.KEG) explode(g, lv, b.x + 0.5, row + 0.5, null);
        continue;
      }
      setTile(g, lv, idx, b.t);
      news(g).checks.push(idx);
      fx(g, 'land', b.x + 0.5, row + 1, b.t);
      if (b.t === T.KEG && row - b.y0 >= 2) lightKeg(g, lv, idx, 0.15, null);
      continue;
    }
    b.y = ny;
    keep.push(b);
  }
  g.bodies = keep;
}

function crush(g, lv, b, ny) {
  const overlaps = (x, y, hw, hh) => x + hw > b.x && x - hw < b.x + 1 && y > ny && y - hh < ny + 1;
  for (const h of g.heroes) {
    if (h.dead || b.hit.includes(h.id) || !overlaps(h.x, h.y, HW, HH)) continue;
    b.hit.push(h.id);
    hurtHero(g, lv, h, 2, b.x + 0.5, { blockable: false, kb: 3 });
  }
  for (const e of g.enemies) {
    if (e.hp <= 0 || b.hit.includes(e.id) || !overlaps(e.x, e.y, EW, EH)) continue;
    b.hit.push(e.id);
    hurtEnemy(g, lv, e, 6, b.x + 0.5, null, { kb: 3 });
  }
  const boss = g.boss;
  if (boss && boss.hp > 0 && !b.hit.includes('boss') && overlaps(boss.x, boss.y, BW, BH)) {
    b.hit.push('boss');
    hurtBoss(g, lv, boss, 4, null);
  }
}

// ---------- Moving things about ----------

// Moves a box (x ± hw, feet at y, hh tall) by its velocity against the tiles. Sets e.ground and
// e.wall (which way it bumped into one).
function move(lv, e, dt, hw, hh, oneWay) {
  e.wall = 0;
  let nx = e.x + e.vx * dt;
  const r0 = Math.floor(e.y - hh + 0.02);
  const r1 = Math.floor(e.y - 0.02);
  if (e.vx > 0) {
    const c = Math.floor(nx + hw);
    for (let r = r0; r <= r1; r++) if (blocks(tileAt(lv, c, r))) { nx = c - hw - 1e-4; e.vx = 0; e.wall = 1; break; }
  } else if (e.vx < 0) {
    const c = Math.floor(nx - hw);
    for (let r = r0; r <= r1; r++) if (blocks(tileAt(lv, c, r))) { nx = c + 1 + hw + 1e-4; e.vx = 0; e.wall = -1; break; }
  }
  e.x = nx;
  let ny = e.y + e.vy * dt;
  const c0 = Math.floor(e.x - hw);
  const c1 = Math.floor(e.x + hw - 1e-6);
  e.ground = false;
  e.onLedge = false;
  if (e.vy >= 0) {
    for (let r = Math.ceil(e.y - 1e-6); r <= Math.floor(ny); r++) {
      let hit = false;
      let soft = true;
      for (let c = c0; c <= c1; c++) {
        const t = tileAt(lv, c, r);
        if (blocks(t)) { hit = true; soft = false; } else if (oneWay && ledge(lv, c, r) && e.y <= r + 1e-3) hit = true;
      }
      if (hit) { ny = r; e.vy = 0; e.ground = true; e.onLedge = soft; break; }
    }
  } else {
    for (let r = Math.floor(e.y - hh) - 1; r >= Math.floor(ny - hh); r--) {
      let hit = false;
      for (let c = c0; c <= c1; c++) if (blocks(tileAt(lv, c, r))) hit = true;
      if (hit) { ny = r + 1 + hh; e.vy = 0; break; }
    }
  }
  e.y = ny;
}

const boxFree = (lv, x, y, hw, hh) => {
  for (let r = Math.floor(y - hh + 0.02); r <= Math.floor(y - 0.02); r++) {
    for (let c = Math.floor(x - hw); c <= Math.floor(x + hw - 1e-6); c++) if (blocks(tileAt(lv, c, r))) return false;
  }
  return true;
};
// Something solid landed (or settled) where it stands: up it goes, or out to the side.
function unstick(lv, e, hw, hh) {
  if (boxFree(lv, e.x, e.y, hw, hh)) return true;
  for (let k = 1; k <= 6; k++) {
    const y = Math.floor(e.y) + 1 - k;
    if (boxFree(lv, e.x, y, hw, hh)) { e.y = y; e.vy = 0; return true; }
  }
  for (const dx of [1, -1, 2, -2]) {
    const x = Math.floor(e.x) + 0.5 + dx;
    if (boxFree(lv, x, e.y, hw, hh)) { e.x = x; return true; }
  }
  return false;
}

// A safe place to stand, at or just behind column x: the first tile from the top you can stand on
// with nothing solid or hurtful over it.
function safeSpot(lv, x) {
  for (let cx = Math.floor(x); cx > 0; cx--) {
    for (let cy = 1; cy < H; cy++) {
      const t = tileAt(lv, cx, cy);
      if (!(blocks(t) || ledge(lv, cx, cy))) continue;
      const a = tileAt(lv, cx, cy - 1);
      const b = tileAt(lv, cx, cy - 2);
      if (!blocks(a) && !blocks(b) && a !== T.SPIKES && a !== T.WATER && t !== T.SPIKES && t !== T.WATER && b !== T.WATER) return { x: cx + 0.5, y: cy };
      break;
    }
  }
  return { x: lv.start.x + 0.5, y: lv.start.y + 1 };
}

// ---------- Heroes ----------

function newHero(g, id, at) {
  const hero = g.picks[id] ?? 0;
  const tint = g.heroes.filter((h) => h.hero === hero).length;
  return {
    id, hero, tint, x: at.x, y: at.y, vx: 0, vy: 0, face: 1, ground: false, onLedge: false, wall: 0, climb: false,
    hp: HEROES[hero].hearts, inv: 1, cd: 0, swing: 0, dir: 0, block: false, stun: 0, dead: false, respawn: 0, out: false,
    pad: 0, pressed: 0, jumpBuf: 0, coyote: 0, air: 0, drop: 0, bombs: 2, burnT: 0, lastGround: { x: at.x, y: at.y },
  };
}

function hurtHero(g, lv, h, dmg, fromX, { blockable = true, kb = 6 } = {}) {
  if (h.dead || h.inv > 0) return 'missed';
  const side = Math.sign(fromX - h.x) || -h.face;
  if (blockable && h.block && side === h.face) {
    fx(g, 'block', h.x + h.face * 0.4, h.y - 0.7);
    h.vx = -side * 3;
    return 'blocked';
  }
  h.hp -= dmg;
  h.inv = 1;
  h.vx = -side * kb;
  h.vy = -Math.min(9, kb * 0.8);
  h.stun = 0.25;
  h.climb = false;
  fx(g, 'hit', h.x, h.y - 0.7);
  if (h.hp <= 0) down(g, h);
  return 'hit';
}

function down(g, h) {
  if (h.dead) return;
  h.dead = true;
  h.hp = 0;
  h.vx = 0;
  h.vy = 0;
  h.climb = false;
  h.block = false;
  h.swing = 0;
  fx(g, 'down', h.x, h.y - 0.6);
  if (g.lives > 0) { g.lives -= 1; h.respawn = 3; h.out = false; } else { h.respawn = 0; h.out = true; }
  news(g).scores = true;
}

function respawn(g, lv, h) {
  // Next to a teammate if one's up, else the last checkpoint.
  const mates = g.heroes.filter((m) => !m.dead);
  let at = g.cp;
  if (mates.length) {
    const xs = mates.map((m) => m.x).sort((a, b) => a - b);
    const mid = xs[Math.floor(xs.length / 2)];
    const m = mates.find((x) => x.x === mid);
    at = m.ground ? { x: m.x, y: m.y } : m.lastGround;
  }
  if (!boxFree(lv, at.x, at.y, HW, HH) || hazardAt(lv, at.x, at.y - 0.3)) at = safeSpot(lv, at.x);
  Object.assign(h, { x: at.x, y: at.y, vx: 0, vy: 0, dead: false, out: false, respawn: 0, hp: HEROES[h.hero].hearts, inv: 2, climb: false, stun: 0 });
  unstick(lv, h, HW, HH);
  fx(g, 'up', h.x, h.y - 0.6);
  news(g).scores = true;
}

function heroStep(g, lv, h, dt, first, lo, hi) {
  if (h.dead) return;
  const pad = h.pad;
  const pr = first ? h.pressed : 0;
  if (first) h.pressed = 0;
  const left = pad & PAD.left;
  const right = pad & PAD.right;
  const up = pad & PAD.up;
  const down_ = pad & PAD.down;
  h.inv = Math.max(0, h.inv - dt);
  h.cd -= dt;
  h.swing = Math.max(0, h.swing - dt);
  h.drop -= dt;
  h.coyote -= dt;
  h.jumpBuf -= dt;
  h.stun -= dt;
  if (pr & PAD.jump) h.jumpBuf = 0.12;
  const onLadder = isLadder(lv, h.x, h.y - 0.1) || isLadder(lv, h.x, h.y - 0.7);
  const ladderBelow = isLadder(lv, h.x, h.y + 0.1);
  if (!h.climb && h.stun <= 0 && ((up && onLadder) || (down_ && ladderBelow && h.ground && !(pad & PAD.jump)))) {
    h.climb = true;
    h.x = Math.floor(h.x) + 0.5;
    h.vx = 0;
    h.vy = 0;
  }
  if (h.climb && !onLadder && !ladderBelow) h.climb = false;
  h.block = !h.climb && h.ground && !!down_ && !ladderBelow && h.stun <= 0 && !(pad & PAD.jump);

  if (h.climb) {
    h.vy = up ? -CLIMB : down_ ? CLIMB : 0;
    h.vx = (right ? 1 : left ? -1 : 0) * 2.5;
    if (left) h.face = -1;
    if (right) h.face = 1;
    if (h.jumpBuf > 0) { h.climb = false; h.jumpBuf = 0; h.vy = -JUMP * 0.7; }
  } else {
    const want = h.block ? 0 : (right ? 1 : left ? -1 : 0) * runSpeed(h);
    if (h.stun <= 0) {
      const accel = h.ground ? 70 : 40;
      h.vx += clamp(want - h.vx, -accel * dt, accel * dt);
      if (right) h.face = 1;
      if (left) h.face = -1;
    }
    h.vy = Math.min(MAXFALL, h.vy + G * dt);
    if (h.jumpBuf > 0) {
      if (down_ && h.ground && h.onLedge) { h.drop = 0.3; h.ground = false; h.jumpBuf = 0; h.block = false; h.y += 0.05; }
      else if (h.ground || h.coyote > 0) { h.vy = -JUMP; h.ground = false; h.coyote = 0; h.jumpBuf = 0; h.block = false; }
      else if (HEROES[h.hero].doubleJump && h.air < 1) { h.vy = -JUMP * 0.85; h.air += 1; h.jumpBuf = 0; }
    }
    // Let go of jump on the way up: a shorter hop.
    if (!(pad & PAD.jump) && h.vy < -7 && h.stun <= 0) h.vy = -7;
  }
  const px = h.x;
  move(lv, h, dt, HW, HH, !h.climb && h.drop <= 0);
  if (h.climb) h.ground = false;
  if (h.ground) { h.coyote = 0.08; h.air = 0; h.lastGround = { x: h.x, y: h.y }; }
  // Held back by the leash (the rest of the team).
  if (h.x > hi && h.x > px) { h.x = Math.max(hi, px); h.vx = 0; }
  if (h.x < lo && h.x < px) { h.x = Math.min(lo, px); h.vx = 0; }
  if (first) {
    if ((pr & PAD.attack) && h.cd <= 0 && !h.climb) attack(g, lv, h, up ? 1 : down_ ? 2 : 0);
    if ((pr & PAD.bomb) && h.bombs > 0 && !h.climb) throwBomb(g, h);
  }
  // Spikes, the moat, and falling out of the world.
  if (h.y > H + 0.5 || hazardAt(lv, h.x, h.y - 0.3) || hazardAt(lv, h.x - HW + 0.05, h.y - 0.3) || hazardAt(lv, h.x + HW - 0.05, h.y - 0.3)) down(g, h);
}

// The swing's box: 0 in front, 1 overhead, 2 down at your feet (dig).
function swingBox(h) {
  const w = WEAPONS[HEROES[h.hero].weapon];
  if (h.dir === 1) return [h.x - 0.7, h.y - HH - 1.1, h.x + 0.7, h.y - HH + 0.3];
  if (h.dir === 2) return [h.x - 0.6, h.y - 0.4, h.x + 0.6, h.y + 1.1];
  return h.face > 0 ? [h.x, h.y - HH - 0.05, h.x + HW + w.reach, h.y - 0.1] : [h.x - HW - w.reach, h.y - HH - 0.05, h.x, h.y - 0.1];
}
const overlap = (b, x, y, hw, hh) => x + hw > b[0] && x - hw < b[2] && y > b[1] && y - hh < b[3];

function attack(g, lv, h, dir) {
  const w = WEAPONS[HEROES[h.hero].weapon];
  h.swing = 0.22;
  h.cd = w.cd;
  h.dir = dir;
  const box = swingBox(h);
  for (const e of g.enemies) {
    if (e.hp > 0 && overlap(box, e.x, e.y, EW, EH)) {
      // A shieldbearer turns aside a blow from the front (from above gets past it).
      if (KINDS[e.k].shield && dir !== 2 && Math.sign(h.x - e.x) === e.face) {
        fx(g, 'block', e.x + e.face * 0.4, e.y - 0.7);
        e.vx = -e.face * 3;
        continue;
      }
      hurtEnemy(g, lv, e, w.dmg, h.x, h.id);
    }
  }
  const b = g.boss;
  if (b && b.hp > 0 && b.active && overlap(box, b.x, b.y, BW, BH)) hurtBoss(g, lv, b, w.dmg, h.id);
  // The tiles in the swing: the nearest one in each row it covers (in front, two rows: you dig a
  // tunnel you can walk through).
  const cx = (box[0] + box[2]) / 2;
  const cy = (box[1] + box[3]) / 2;
  const picked = new Map(); // row (or column) -> [dist, idx]
  for (let r = Math.floor(box[1]); r <= Math.floor(box[3] - 1e-6); r++) {
    for (let c = Math.floor(box[0]); c <= Math.floor(box[2] - 1e-6); c++) {
      if (c < 0 || c >= lv.w || r < 0 || r >= H) continue;
      const t = lv.tiles[r * lv.w + c];
      if (!(TOUGH[t] || t === T.BLAST)) continue;
      // (Not the floor under your feet when you swing in front.)
      if (dir === 0 && r >= Math.floor(h.y + 0.01)) continue;
      const key = dir === 0 ? r : 0;
      const d = Math.abs(c + 0.5 - h.x) + Math.abs(r + 0.5 - cy) * 0.1 + Math.abs(c + 0.5 - cx) * 0.01;
      if (!picked.has(key) || picked.get(key)[0] > d) picked.set(key, [d, r * lv.w + c]);
    }
  }
  for (const [, [, idx]] of picked) hitTile(g, lv, idx, w.tile, h.id);
}

function throwBomb(g, h) {
  h.bombs -= 1;
  g.shots.push({ id: ++g.nextId, k: 'bomb', x: h.x + h.face * 0.3, y: h.y - 1, vx: h.face * 7 + h.vx * 0.3, vy: -7, t: 0, fuse: 1.6, team: 'h', by: h.id });
  news(g).scores = true;
}

// ---------- Soldiers ----------

function spawnEnemy(g, k, x, y, extra = {}) {
  const e = { id: ++g.nextId, k, x, y, vx: 0, vy: 0, face: -1, ground: false, wall: 0, hp: KINDS[k].hp, inv: 0, cd: 1, st: 'walk', stT: 0, stun: 0, home: x, awake: false, ...extra };
  g.enemies.push(e);
  return e;
}

function hurtEnemy(g, lv, e, dmg, fromX, by, { kb = 5 } = {}) {
  if (e.hp <= 0 || e.inv > 0) return;
  e.hp -= dmg;
  e.inv = 0.25;
  const side = Math.sign(e.x - fromX) || 1;
  e.vx = side * kb;
  e.vy = -Math.min(8, kb * 0.8);
  e.st = 'walk';
  e.stun = 0.3;
  fx(g, 'hit', e.x, e.y - 0.7);
  if (e.hp <= 0) {
    fx(g, 'die', e.x, e.y - 0.6, KIND_IDS.indexOf(e.k));
    score(g, by, 'kills', 10);
  }
}

const nearestHero = (g, x, y) => {
  let best = null;
  let bd = Infinity;
  for (const h of g.heroes) {
    if (h.dead) continue;
    const d = Math.abs(h.x - x) + Math.abs(h.y - y) * 1.5;
    if (d < bd) { bd = d; best = h; }
  }
  return best;
};

// Whether there's ground ahead to walk on (soldiers don't walk off ledges into pits).
function groundAhead(lv, e, dir) {
  const ax = e.x + dir * (EW + 0.15);
  for (let k = 0; k < 3; k++) {
    const t = tileAt(lv, Math.floor(ax), Math.floor(e.y + 0.05) + k);
    if (t === T.SPIKES || t === T.WATER) return false;
    if (blocks(t) || ledge(lv, Math.floor(ax), Math.floor(e.y + 0.05) + k)) return true;
  }
  return false;
}

function enemyThink(g, lv, e) {
  const def = KINDS[e.k];
  e.cd -= DT;
  e.inv = Math.max(0, e.inv - DT);
  e.stun = (e.stun || 0) - DT;
  const h = nearestHero(g, e.x, e.y);
  if (e.stun > 0) return;
  if (e.st === 'wind') {
    e.vx = 0;
    e.stT -= DT;
    if (e.stT <= 0) { strike(g, lv, e, h); e.st = 'walk'; e.cd = (def.melee || def.ranged).cd; }
    return;
  }
  if (e.st === 'lunge') { if (e.ground && e.vy >= 0) e.st = 'walk'; return; }
  const dx = h ? h.x - e.x : 99;
  const dy = h ? h.y - e.y : 99;
  const sees = h && Math.abs(dx) < 8 && Math.abs(dy) < 3.5;
  let want = 0;
  if (sees) {
    e.face = Math.sign(dx) || e.face;
    if (def.melee) {
      if (Math.abs(dx) < def.melee.reach + 0.35 && Math.abs(dy) < 1.5) {
        if (e.cd <= 0) { e.st = 'wind'; e.stT = def.melee.wind; }
      } else want = e.face;
    } else if (def.ranged) {
      const r = def.ranged;
      if (Math.abs(dx) < r.keep) want = -e.face;
      else if (Math.abs(dx) > r.range - 1) want = e.face;
      if (Math.abs(dx) < r.range && e.cd <= 0) { e.st = 'wind'; e.stT = r.wind; want = 0; }
    } else if (def.lunge) {
      if (Math.abs(dx) < 4 && e.ground && e.cd <= 0) {
        e.st = 'lunge';
        e.vx = e.face * 9;
        e.vy = -7;
        e.cd = 1.6;
        return;
      }
      want = e.face;
    }
  } else {
    // Pacing about its post.
    if (Math.abs(e.x - e.home) > 3) e.face = Math.sign(e.home - e.x);
    want = e.face * 0.5;
  }
  if (want && e.ground) {
    const dir = Math.sign(want);
    if (!groundAhead(lv, e, dir)) { want = 0; if (!sees) e.face = -e.face; }
    else if (e.wall === dir) {
      // A step: hop it (one or two tiles), else turn round.
      const c = Math.floor(e.x + dir * (EW + 0.2));
      if (!blocks(tileAt(lv, c, Math.floor(e.y) - 2)) && !blocks(tileAt(lv, c, Math.floor(e.y) - 3))) e.vy = -14;
      else if (!sees) e.face = -e.face;
    }
  }
  e.vx = want * def.speed;
}

// A soldier's blow, or its shot.
function strike(g, lv, e, h) {
  const def = KINDS[e.k];
  if (def.melee) {
    const box = e.face > 0 ? [e.x, e.y - EH, e.x + EW + def.melee.reach, e.y - 0.1] : [e.x - EW - def.melee.reach, e.y - EH, e.x, e.y - 0.1];
    for (const m of g.heroes) if (!m.dead && overlap(box, m.x, m.y, HW, HH)) hurtHero(g, lv, m, 1, e.x);
    return;
  }
  if (!h) return;
  const r = def.ranged;
  const sx = e.x + e.face * 0.4;
  const sy = e.y - 0.9;
  const tx = h.x;
  const ty = h.y - 0.6;
  if (r.shot === 'pot') {
    const t = 0.9;
    g.shots.push({ id: ++g.nextId, k: 'pot', x: sx, y: sy, vx: (tx - sx) / t, vy: (ty - sy - 0.5 * 25 * t * t) / t, t: 0, team: 'e' });
  } else if (r.shot === 'orb') {
    const d = Math.hypot(tx - sx, ty - sy) || 1;
    g.shots.push({ id: ++g.nextId, k: 'orb', x: sx, y: sy, vx: ((tx - sx) / d) * r.speed, vy: ((ty - sy) / d) * r.speed, t: 0, team: 'e' });
  } else {
    const time = Math.abs(tx - sx) / r.speed || 1;
    g.shots.push({ id: ++g.nextId, k: r.shot, x: sx, y: sy, vx: e.face * r.speed, vy: clamp((ty - sy) / time, -4, 4), t: 0, team: 'e' });
  }
}

function enemyStep(g, lv, e, dt) {
  if (e.st !== 'lunge' && e.stun <= 0 && e.st !== 'walk') e.vx = 0;
  if (e.stun > 0) e.vx *= 0.9;
  e.vy = Math.min(MAXFALL, e.vy + G * dt);
  move(lv, e, dt, EW, EH, true);
  if (e.st === 'lunge') {
    for (const h of g.heroes) if (!h.dead && Math.abs(h.x - e.x) < HW + EW && h.y > e.y - EH && h.y - HH < e.y) hurtHero(g, lv, h, 1, e.x);
  }
  if (e.y > H + 0.5 || hazardAt(lv, e.x, e.y - 0.3)) { e.hp = 0; fx(g, 'die', e.x, Math.min(e.y, H) - 0.6, KIND_IDS.indexOf(e.k)); }
}

// ---------- Bosses ----------

function makeBoss(g, lv) {
  const def = BOSSES[lv.boss.kind];
  const n = Math.max(1, g.heroes.length);
  const hp = def.hp + def.per * (n - 1);
  return { k: lv.boss.kind, x: lv.boss.x + 0.5, y: lv.boss.y + 1, vx: 0, vy: 0, face: -1, ground: false, wall: 0, hp, max: hp, st: 'idle', stT: 0, inv: 0, active: false, n: 0, cd: 1, throwT: 2, summonT: 5, fly: false };
}

function hurtBoss(g, lv, b, dmg, by) {
  if (b.hp <= 0 || b.inv > 0 || !b.active) return;
  b.hp -= dmg;
  b.inv = 0.15;
  fx(g, 'hit', b.x, b.y - BH / 2);
  if (b.hp <= 0) {
    b.hp = 0;
    fx(g, 'die', b.x, b.y - BH / 2, 99);
    score(g, by, 'bosses', 100);
    g.bossBy = by || null;
  }
}

function bossThink(g, lv, b) {
  b.inv = Math.max(0, b.inv - DT);
  b.cd -= DT;
  if (!b.active || b.hp <= 0) return;
  const h = nearestHero(g, b.x, b.y);
  if (!h) return;
  const dx = h.x - b.x;
  b.stT -= DT;
  const turn = () => { b.face = Math.sign(dx) || b.face; };
  const meleeBox = (reach) => (b.face > 0 ? [b.x, b.y - BH, b.x + BW + reach, b.y - 0.1] : [b.x - BW - reach, b.y - BH, b.x, b.y - 0.1]);
  const swing = (reach) => { const box = meleeBox(reach); for (const m of g.heroes) if (!m.dead && overlap(box, m.x, m.y, HW, HH)) hurtHero(g, lv, m, 1, b.x, { kb: 8 }); };
  if (b.k === 'gatekeeper') {
    if (b.st === 'idle' || (b.st === 'walk' && b.stT <= 0)) {
      b.n += 1;
      b.st = b.n % 2 ? 'windCharge' : 'windSlam';
      b.stT = 0.7;
      turn();
    } else if (b.st === 'walk') { turn(); b.vx = b.face * 2; }
    else if (b.st === 'windCharge') { b.vx = 0; if (b.stT <= 0) { b.st = 'charge'; b.stT = 1.4; } }
    else if (b.st === 'charge') {
      b.vx = b.face * 9;
      for (const m of g.heroes) if (!m.dead && overlap([b.x - BW, b.y - BH, b.x + BW, b.y], m.x, m.y, HW, HH)) hurtHero(g, lv, m, 1, b.x, { kb: 10 });
      if (b.wall || b.stT <= 0) { b.st = 'walk'; b.stT = b.wall ? 2.6 : 2; b.vx = 0; if (b.wall) fx(g, 'quake', b.x + b.face * BW, b.y - 1); }
    } else if (b.st === 'windSlam') { b.vx = 0; if (b.stT <= 0) { b.vy = -15; b.st = 'air'; b.stT = 3; } }
    else if (b.st === 'air' && b.ground) {
      // The slam: a shockwave along the ground (jump it), and the floor cracks.
      fx(g, 'quake', b.x, b.y);
      news(g).shake = Math.max(news(g).shake, 0.7);
      for (const m of g.heroes) if (!m.dead && m.ground && Math.abs(m.x - b.x) < 7 && Math.abs(m.y - b.y) < 1.5) hurtHero(g, lv, m, 1, b.x, { blockable: false, kb: 5 });
      for (let k = -3; k <= 3; k++) { const c = Math.floor(b.x) + k; const r = Math.floor(b.y + 0.05); if (c >= 0 && c < lv.w && r < H) hitTile(g, lv, r * lv.w + c, 1, null, 'blast'); }
      b.st = 'walk';
      b.stT = 2;
    }
  } else if (b.k === 'marshal') {
    if (b.st === 'idle' || (b.st === 'rest' && b.stT <= 0)) { b.st = 'walk'; }
    if (b.st === 'walk') {
      turn();
      b.vx = b.face * 2.5;
      if (Math.abs(dx) < 2.8) { b.st = 'wind'; b.stT = 0.4; b.n = 3; b.vx = 0; }
    } else if (b.st === 'wind') {
      b.vx = 0;
      if (b.stT <= 0) {
        swing(1.8);
        b.n -= 1;
        if (b.n > 0) { b.st = 'wind'; b.stT = 0.35; turn(); } else { b.st = 'rest'; b.stT = 1.4; }
      }
    } else b.vx = 0;
  } else if (b.k === 'gargoyle') {
    if (b.st === 'idle') { b.st = 'perch'; b.stT = 2.5; }
    if (b.st === 'perch') {
      b.fly = false;
      b.vx = 0;
      turn();
      if (b.stT < 1.2 && b.n === 0) { b.n = 1; shootAt(g, b.x + b.face * 1, b.y - 2, h, 'fireball', 7); }
      if (b.stT <= 0) { b.st = 'rise'; b.fly = true; b.n = 0; }
    } else if (b.st === 'rise') {
      b.vx = 0;
      b.vy = -6;
      if (b.y <= 5) { b.st = 'hover'; b.stT = 0.6; b.vy = 0; }
    } else if (b.st === 'hover') {
      turn();
      if (b.stT <= 0) {
        const tx = h.x - b.x;
        const ty = h.y - 0.6 - (b.y - BH / 2);
        const d = Math.hypot(tx, ty) || 1;
        b.vx = (tx / d) * 11;
        b.vy = (ty / d) * 11;
        b.st = 'swoop';
        b.stT = 1.6;
      }
    } else if (b.st === 'swoop') {
      for (const m of g.heroes) if (!m.dead && overlap([b.x - BW, b.y - BH, b.x + BW, b.y], m.x, m.y, HW, HH)) hurtHero(g, lv, m, 1, b.x, { blockable: false, kb: 8 });
      if (b.stT <= 0 || b.ground) { b.st = 'perch'; b.stT = 2.5; b.fly = false; }
    }
  } else if (b.k === 'king') {
    const fast = b.hp < b.max / 2 ? 1.6 : 1;
    b.throwT -= DT;
    b.summonT -= DT;
    if (b.st === 'idle') b.st = 'walk';
    if (b.st === 'walk') {
      turn();
      b.vx = b.face * 2 * fast;
      if (Math.abs(dx) < 2.4 && b.cd <= 0) { b.st = 'wind'; b.stT = 0.45 / fast; b.vx = 0; }
      else if (b.throwT <= 0 && Math.abs(dx) > 2.5) { b.st = 'windThrow'; b.stT = 0.4; b.vx = 0; }
      else if (b.summonT <= 0) {
        b.summonT = 8;
        const guards = g.enemies.filter((e) => e.summoned && e.hp > 0).length;
        for (let k = 0; k < Math.min(2, 3 - guards); k++) {
          const sx = k ? lv.arena.from + 4 : lv.w - 3;
          spawnEnemy(g, 'guard', sx + 0.5, H - 3, { summoned: true, awake: true });
          fx(g, 'up', sx + 0.5, H - 4);
        }
      }
    } else if (b.st === 'wind') { b.vx = 0; if (b.stT <= 0) { swing(1.4); b.cd = 1.2 / fast; b.st = 'walk'; } }
    else if (b.st === 'windThrow') { b.vx = 0; if (b.stT <= 0) { shootAt(g, b.x + b.face, b.y - 2, h, 'dagger', 10); b.throwT = 2.2 / fast; b.st = 'walk'; } }
  }
}

function shootAt(g, x, y, h, k, speed) {
  const tx = h.x - x;
  const ty = h.y - 0.6 - y;
  const d = Math.hypot(tx, ty) || 1;
  g.shots.push({ id: ++g.nextId, k, x, y, vx: (tx / d) * speed, vy: (ty / d) * speed, t: 0, team: 'e' });
}

function bossStep(g, lv, b, dt) {
  if (b.fly) {
    // Flying: straight through the air, smashing what it hits (not bedrock, nor the walls round
    // the arena).
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.x = clamp(b.x, lv.arena.from + 2.5, lv.w - 2.5);
    b.y = clamp(b.y, BH + 0.2, H - 3);
    b.ground = false;
    for (let r = Math.floor(b.y - BH); r <= Math.floor(b.y - 0.01); r++) {
      for (let c = Math.floor(b.x - BW); c <= Math.floor(b.x + BW - 1e-6); c++) {
        const t = tileAt(lv, c, r);
        if (TOUGH[t] && t !== T.KEG) breakTile(g, lv, r * lv.w + c, null, 'blast');
        else if (t === T.KEG) lightKeg(g, lv, r * lv.w + c, 0.15, null);
        else if (blocks(t) && b.st === 'swoop') { b.ground = true; b.vx = 0; b.vy = 0; }
      }
    }
    if (b.y >= H - 3 - 1e-3) b.ground = true;
    return;
  }
  b.vy = Math.min(MAXFALL, b.vy + G * dt);
  move(lv, b, dt, BW, BH, true);
}

// ---------- Shots ----------

function shotStep(g, lv, s, dt) {
  s.t += dt;
  if (s.k === 'pot') s.vy += 25 * dt;
  if (s.k === 'bomb') s.vy += 30 * dt;
  if (s.k === 'orb' && s.team === 'e') {
    // It drifts after whoever's nearest.
    const h = nearestHero(g, s.x, s.y);
    if (h) {
      const tx = h.x - s.x;
      const ty = h.y - 0.6 - s.y;
      const d = Math.hypot(tx, ty) || 1;
      s.vx += ((tx / d) * 4 - s.vx) * dt * 0.8;
      s.vy += ((ty / d) * 4 - s.vy) * dt * 0.8;
    }
  }
  const nx = s.x + s.vx * dt;
  const ny = s.y + s.vy * dt;
  const cx = Math.floor(nx);
  const cy = Math.floor(ny);
  const t = tileAt(lv, cx, cy);
  if (s.k === 'bomb') {
    s.fuse -= dt;
    if (blocks(tileAt(lv, cx, Math.floor(s.y)))) { s.vx *= -0.4; } else s.x = nx;
    if (blocks(tileAt(lv, Math.floor(s.x), cy)) || (s.vy > 0 && ledge(lv, Math.floor(s.x), cy) && s.y <= cy)) { s.vy = s.vy > 0 ? -s.vy * 0.3 : 0; s.vx *= 0.6; if (Math.abs(s.vy) < 1.5) s.vy = 0; } else s.y = ny;
    if (s.fuse <= 0) { s.dead = true; explode(g, lv, s.x, s.y - 0.1, s.by); }
    return;
  }
  s.x = nx;
  s.y = ny;
  if (s.t > 5 || s.x < 0 || s.x > lv.w || s.y > H + 1 || s.y < -4) { s.dead = true; return; }
  if (blocks(t)) {
    s.dead = true;
    const idx = cy * lv.w + cx;
    if (s.k === 'orb') hitTile(g, lv, idx, 2, null, 'blast');
    else if (s.k === 'pot' || s.k === 'fireball' || s.k === 'dagger') { if (t === T.KEG) lightKeg(g, lv, idx, 0.15, null); else ignite(g, lv, idx); flame(g, lv, s.x - Math.sign(s.vx) * 0.3, s.y - 0.5); }
    else fx(g, 'spark', s.x, s.y);
    return;
  }
  if (s.team === 'e') {
    for (const h of g.heroes) {
      if (h.dead || !(Math.abs(h.x - s.x) < HW + 0.15 && s.y < h.y + 0.1 && s.y > h.y - HH - 0.1)) continue;
      const res = hurtHero(g, lv, h, 1, s.x - s.vx, { kb: 5 });
      if (res === 'missed') continue;
      if (res === 'blocked' && HEROES[h.hero].reflect && (s.k === 'arrow' || s.k === 'bolt')) {
        // Sir Brickwell's shield sends it back where it came from.
        s.vx = -s.vx;
        s.vy = -s.vy * 0.3;
        s.team = 'h';
        s.by = h.id;
        s.t = 0;
        return;
      }
      s.dead = true;
      if (s.k === 'pot' || s.k === 'fireball' || s.k === 'dagger') flame(g, lv, s.x, s.y);
      return;
    }
  } else {
    for (const e of g.enemies) {
      if (e.hp > 0 && Math.abs(e.x - s.x) < EW + 0.15 && s.y < e.y + 0.1 && s.y > e.y - EH - 0.1) { hurtEnemy(g, lv, e, 2, s.x - s.vx, s.by); s.dead = true; return; }
    }
    const b = g.boss;
    if (b && b.hp > 0 && b.active && Math.abs(b.x - s.x) < BW && s.y < b.y && s.y > b.y - BH) { hurtBoss(g, lv, b, 2, s.by); s.dead = true; }
  }
}

// ---------- The game's flow ----------

function startLevel(room, ctx, zone, { keepSeed = false } = {}) {
  const g = room.game;
  ctx.clearTimer(room);
  g.zone = zone;
  if (!keepSeed) g.seed = Math.floor(Math.random() * 2 ** 31);
  g.levelNo += 1;
  g.mods = {};
  g.dmg = {};
  g.fire = {};
  g.flames = [];
  g.kegs = [];
  g.bodies = [];
  g.crumbles = [];
  g.shots = [];
  hidden(g, '_lv', () => null);
  g._lv = null;
  const lv = level(g);
  g.cp = { x: lv.start.x + 0.5, y: lv.start.y + 1 };
  g.enemies = [];
  for (const s of lv.spawns) spawnEnemy(g, s.kind, s.x + 0.5, s.y + 1);
  g.items = lv.items.map((it) => ({ id: ++g.nextId, k: it.kind, x: it.x + 0.5, y: it.y + 1, vy: 0 }));
  const ids = room.players.filter((p) => !p.bot && g.order.includes(p.id)).map((p) => p.id);
  g.heroes = [];
  ids.forEach((id, i) => g.heroes.push(newHero(g, id, { x: g.cp.x + (i % 4) * 0.5, y: g.cp.y })));
  for (const h of g.heroes) h.bombs = 2;
  g.boss = makeBoss(g, lv);
  g.gateX = lv.arena.from + 1;
  g.gateClosed = false;
  g.levelT = 0;
  g.t = 0;
  g.stray = 0;
  g.bossBy = null;
  g.result = null;
  g.phase = 'play';
  g.clock = Date.now() + TICK_MS;
  hidden(g, '_news', () => null);
  g._news = null;
  ctx.log(room, `⚔️ Level ${zone + 1}: ${ZONES[zone].name}`);
  ctx.setTimer(room, TICK_MS, () => tick(room, ctx));
}

function closeGate(g, lv) {
  g.gateClosed = true;
  for (let y = 0; y < H - 3; y++) {
    const idx = y * lv.w + g.gateX;
    if (lv.tiles[idx] !== T.BEDROCK) setTile(g, lv, idx, T.GATE);
  }
  // Anyone left behind comes through with the rest.
  for (const h of g.heroes) {
    if (h.x < g.gateX + 1) Object.assign(h, { x: g.gateX + 2.5, y: H - 3, vx: 0, vy: 0, climb: false, lastGround: { x: g.gateX + 2.5, y: H - 3 } });
  }
  g.cp = { x: g.gateX + 2.5, y: H - 3 };
  g.boss.active = true;
  fx(g, 'quake', g.gateX + 0.5, H - 3);
}

// One step of everything, on the wall clock (as Track Racing: a late timer catches up).
function tick(room, ctx) {
  const g = room.game;
  if (g.phase !== 'play') return undefined;
  const now = Date.now();
  const due = Math.floor((now - g.clock) / TICK_MS) + 1;
  const steps = clamp(due, 1, 3);
  g.clock = due > 3 ? now + TICK_MS : g.clock + steps * TICK_MS;
  let phase = g.phase;
  for (let n = 0; n < steps && g.phase === 'play'; n++) step(room, ctx);
  ctx.signal(room, 'storm', snapshot(g));
  const nw = news(g);
  nw.fx = [];
  nw.delta = [];
  nw.dmg = [];
  nw.fire = false;
  nw.items = false;
  nw.scores = false;
  nw.crumble = false;
  nw.shake = 0;
  if (g.phase !== phase) return undefined; // (a level won or lost: everyone gets the new state)
  ctx.setTimer(room, Math.max(0, g.clock - Date.now()), () => tick(room, ctx));
  return 'quiet';
}

// One tick of the game (DT), physics in SUB steps.
function step(room, ctx) {
  const g = room.game;
  const lv = level(g);
  g.t += DT;
  g.levelT += DT;
  const alive = g.heroes.filter((h) => !h.dead);
  // The leash: nobody gets further than LEASH from the one furthest behind (or ahead).
  let lo = -Infinity;
  let hi = Infinity;
  if (alive.length > 1) {
    const xs = alive.map((h) => h.x);
    lo = Math.max(...xs) - LEASH;
    hi = Math.min(...xs) + LEASH;
    // Someone stuck at the back that long: brought up to the rest.
    g.stray = Math.max(...xs) - Math.min(...xs) > LEASH - 1 ? g.stray + DT : 0;
    if (g.stray > 4) {
      g.stray = 0;
      const back = alive.reduce((a, b) => (b.x < a.x ? b : a));
      const front = alive.reduce((a, b) => (b.x > a.x ? b : a));
      const at = front.ground ? { x: front.x - 1, y: front.y } : front.lastGround;
      fx(g, 'up', back.x, back.y - 0.6);
      Object.assign(back, { x: at.x, y: at.y, vx: 0, vy: 0, climb: false, inv: 1 });
      unstick(lv, back, HW, HH);
    }
  }
  // Soldiers near anyone wake up; the rest stand still.
  for (const e of g.enemies) {
    e.awake = e.summoned || alive.some((h) => Math.abs(h.x - e.x) < 18);
    if (e.awake && e.hp > 0) enemyThink(g, lv, e);
  }
  const b = g.boss;
  if (b) bossThink(g, lv, b);
  const dt = DT / SUB;
  for (let k = 0; k < SUB; k++) {
    for (const h of g.heroes) heroStep(g, lv, h, dt, k === 0, lo, hi);
    for (const e of g.enemies) if ((e.awake || !e.ground) && e.hp > 0) enemyStep(g, lv, e, dt);
    if (b && b.hp > 0 && b.active) bossStep(g, lv, b, dt);
    for (const s of g.shots) if (!s.dead) shotStep(g, lv, s, dt);
    fallStep(g, lv, dt);
  }
  g.shots = g.shots.filter((s) => !s.dead);
  // Fuses.
  for (const kg of g.kegs) kg.t -= DT;
  const blow = g.kegs.filter((kg) => kg.t <= 0);
  g.kegs = g.kegs.filter((kg) => kg.t > 0);
  for (const kg of blow) if (lv.tiles[kg.idx] === T.KEG) { setTile(g, lv, kg.idx, T.EMPTY); explode(g, lv, (kg.idx % lv.w) + 0.5, Math.floor(kg.idx / lv.w) + 0.5, kg.by); }
  burn(g, lv);
  settle(g, lv);
  // Fire hurts; things that landed on you push you out.
  for (const h of g.heroes) {
    if (h.dead) continue;
    if (inFire(g, lv, h.x, h.y, HW, HH)) hurtHero(g, lv, h, 1, h.x - h.face, { blockable: false, kb: 4 });
    if (!unstick(lv, h, HW, HH)) { const at = safeSpot(lv, h.x); Object.assign(h, { x: at.x, y: at.y, vx: 0, vy: 0 }); }
  }
  for (const e of g.enemies) {
    if (e.hp <= 0) continue;
    if (inFire(g, lv, e.x, e.y, EW, EH)) hurtEnemy(g, lv, e, 1, e.x - e.face, null, { kb: 2 });
    if (!unstick(lv, e, EW, EH)) { e.hp = 0; fx(g, 'die', e.x, e.y - 0.6, KIND_IDS.indexOf(e.k)); }
  }
  if (b && b.hp > 0 && !b.fly) unstick(lv, b, BW, BH);
  if (g.enemies.some((e) => e.hp <= 0)) g.enemies = g.enemies.filter((e) => e.hp > 0);
  // Pickups (they fall if what they're on goes).
  for (const it of g.items) {
    if (!blocks(tileAt(lv, Math.floor(it.x), Math.floor(it.y + 0.02))) && !ledge(lv, Math.floor(it.x), Math.floor(it.y + 0.02)) && it.y < H) {
      it.vy = Math.min(MAXFALL, it.vy + G * DT);
      const ny = it.y + it.vy * DT;
      if (blocks(tileAt(lv, Math.floor(it.x), Math.floor(ny))) || ledge(lv, Math.floor(it.x), Math.floor(ny))) { it.y = Math.floor(ny); it.vy = 0; } else it.y = ny;
      news(g).items = true;
    }
    for (const h of alive) {
      if (it.taken || Math.abs(h.x - it.x) > 0.7 || it.y < h.y - HH - 0.3 || it.y > h.y + 0.3) continue;
      it.taken = true;
      if (it.k === 'bomb') h.bombs += 1;
      else score(g, h.id, 'gold', 25);
      fx(g, 'pick', it.x, it.y - 0.4, it.k === 'bomb' ? 1 : 0);
      news(g).scores = true;
    }
  }
  if (g.items.some((it) => it.taken || it.y > H + 1)) { g.items = g.items.filter((it) => !it.taken && it.y <= H + 1); news(g).items = true; }
  // Checkpoints: the furthest anyone's stood safely.
  for (const h of alive) if (h.ground && !h.dead && h.x > g.cp.x + 1 && !hazardAt(lv, h.x, h.y + 0.5)) g.cp = { x: h.x, y: h.y };
  // The downed come back while there are lives (or as soon as a freed prisoner brings one).
  for (const h of g.heroes) {
    if (!h.dead) continue;
    if (h.out && g.lives > 0) { g.lives -= 1; h.out = false; h.respawn = 1; news(g).scores = true; }
    if (!h.out) { h.respawn -= DT; if (h.respawn <= 0) respawn(g, lv, h); }
  }
  // The arena: in you go, and the portcullis comes down behind you.
  if (!g.gateClosed && g.heroes.some((h) => !h.dead && h.x > g.gateX + 2.5)) closeGate(g, lv);
  if (b && b.hp <= 0 && g.phase === 'play') return levelWon(room, ctx);
  if (g.heroes.length && g.heroes.every((h) => h.dead && h.out)) {
    g.phase = 'lost';
    ctx.log(room, `💀 The heroes fell in ${ZONES[g.zone].name}`);
  }
  return undefined;
}

function levelWon(room, ctx) {
  const g = room.game;
  const boss = g.boss;
  const name = BOSS_NAMES[boss.k];
  g.result = { zone: g.zone, boss: boss.k, by: g.bossBy };
  if (g.zone >= ZONES.length - 1) {
    g.phase = 'over';
    ctx.log(room, `👑 ${name} is beaten: the keep is taken!`);
    const best = Object.entries(g.scores).sort((a, b) => b[1].points - a[1].points)[0];
    if (best) ctx.highlight(room, 'stormBest', best[0], best[1].points, `🏰 ${ctx.name(room, best[0])} scored ${best[1].points} storming the keep`);
    return;
  }
  g.phase = 'clear';
  ctx.log(room, `🏆 ${name} is beaten${g.bossBy ? ` (by ${ctx.name(room, g.bossBy)})` : ''}!`);
  ctx.setTimer(room, CLEAR_MS, () => startLevel(room, ctx, g.zone + 1));
}
const BOSS_NAMES = { gatekeeper: 'Grumbold the Gatekeeper', marshal: 'The Iron Marshal', gargoyle: 'Old Granite', king: 'The Usurper King' };

// ---------- What goes out ----------

const r2 = (v) => Math.round(v * 100);

// Everything that moves, each tick: heroes in g.heroes order [x, y, flags, swing, hp, bombs];
// soldiers [id, kind, x, y, flags]; the boss [x, y, flags, hp, state]; shots [kind, x, y];
// falling blocks [x, y, tile]. Hero flags: 1 facing left, 2 on the ground, 4 climbing, 8 blocking,
// 16 down, 32 hurt (flashing), 64 out of lives, 128 moving; the swing's 4 bits up: its stage
// (0 none) and its way (1 overhead, 2 down). Soldier flags: 1 left, 2 winding up, 4 hurt,
// 8 lunging. Boss flags: 1 left, 2 winding up, 4 hurt, 8 flying, 16 active.
// Changes since last tick: x (tile changes, [idx, tile, ...]), d (cracks, [idx, hits, ...]),
// fx ([kind, x, y, extra]); and, when they change, fi (the fires), cr (what's crumbling), it
// (pickups), s (scores), v (lives).
function snapshot(g, full = false) {
  const nw = news(g);
  const out = {
    n: g.levelNo,
    t: Math.round(g.t * 1000) / 1000,
    h: g.heroes.map((h) => [
      r2(h.x), r2(h.y),
      (h.face < 0 ? 1 : 0) | (h.ground ? 2 : 0) | (h.climb ? 4 : 0) | (h.block ? 8 : 0) | (h.dead ? 16 : 0) | (h.inv > 0 && !h.dead ? 32 : 0) | (h.out ? 64 : 0) | (Math.abs(h.vx) > 0.5 || (h.climb && h.vy) ? 128 : 0),
      h.swing > 0 ? Math.min(4, 1 + Math.floor((1 - h.swing / 0.22) * 4)) | (h.dir << 4) : 0,
      Math.max(0, h.hp), h.bombs,
    ]),
    e: g.enemies.filter((e) => e.awake).map((e) => [e.id, KIND_IDS.indexOf(e.k), r2(e.x), r2(e.y), (e.face < 0 ? 1 : 0) | (e.st === 'wind' ? 2 : 0) | (e.inv > 0 ? 4 : 0) | (e.st === 'lunge' ? 8 : 0)]),
    b: g.boss ? [r2(g.boss.x), r2(g.boss.y), (g.boss.face < 0 ? 1 : 0) | (/wind/.test(g.boss.st) ? 2 : 0) | (g.boss.inv > 0 ? 4 : 0) | (g.boss.fly ? 8 : 0) | (g.boss.active ? 16 : 0), g.boss.hp] : 0,
    p: g.shots.map((s) => [SHOTS.indexOf(s.k), r2(s.x), r2(s.y)]),
    fb: g.bodies.map((b) => [b.x, r2(b.y), b.t]),
  };
  if (full) return { ...out, fi: fireList(g), cr: crumbleList(g), it: itemList(g), s: g.scores, v: g.lives };
  if (nw.delta.length) out.x = nw.delta;
  if (nw.dmg.length) out.d = nw.dmg;
  if (nw.fx.length) out.fx = nw.fx;
  if (nw.shake) out.sh = nw.shake;
  if (nw.fire) out.fi = fireList(g);
  if (nw.crumble) out.cr = crumbleList(g);
  if (nw.items) out.it = itemList(g);
  if (nw.scores) { out.s = g.scores; out.v = g.lives; }
  return out;
}
const fireList = (g) => [...Object.keys(g.fire).map(Number), ...g.flames.map((f) => -1 - (f.y * 10000 + f.x))];
const crumbleList = (g) => g.crumbles.flatMap((c) => c.tiles);
const itemList = (g) => g.items.map((it) => [it.id, it.k === 'bomb' ? 1 : 0, r2(it.x), r2(it.y)]);

// For trying things out (and screenshots): only with STORM_DEV=1. To a level, into its boss fight,
// winning or losing it, or a moment staged by the first hero: a collapse, a blast, a fire.
function devAction(room, ctx, a) {
  const g = room.game;
  const to = Number(a.zone);
  if (Number.isInteger(to) && to >= 0 && to < ZONES.length) startLevel(room, ctx, to);
  if (g.phase !== 'play') return;
  const lv = level(g);
  const h = g.heroes.find((x) => !x.dead) || g.heroes[0];
  if (!h) return;
  const cx = Math.floor(h.x);
  const fy = Math.floor(h.y); // the row under its feet
  const put = (x, y, t) => { if (x > 0 && x < lv.w - 1 && y >= 0 && y < H - 1) setTile(g, lv, y * lv.w + x, t); };
  // (The staged moments clear a flat patch of ground just ahead first.)
  const flatten = () => {
    for (let x = cx + 2; x <= cx + 11; x++) for (let y = 0; y < H - 1; y++) put(x, y, y >= fy ? T.GROUND : T.EMPTY);
    g.enemies = g.enemies.filter((e) => e.x < cx + 2 || e.x > cx + 12);
    news(g).checks.length = 0;
  };
  if (a.do === 'boss') closeGate(g, lv);
  else if (a.do === 'win') { if (!g.gateClosed) closeGate(g, lv); g.boss.hp = 0; }
  else if (a.do === 'lose') { g.lives = 0; for (const m of g.heroes) down(g, m); }
  else if (a.do === 'heal') { for (const m of g.heroes) if (m.dead) respawn(g, lv, m); }
  else if (a.do === 'collapse') {
    // A stone ledge over a guard, on one short pillar: knock the pillar out.
    flatten();
    for (let x = cx + 4; x <= cx + 9; x++) for (const y of [fy - 4, fy - 3]) put(x, y, T.BRICK);
    for (const y of [fy - 2, fy - 1]) put(cx + 4, y, T.BRICK);
    spawnEnemy(g, 'guard', cx + 7.5, fy, { awake: true, cd: 5, stun: 3 });
    news(g).checks.length = 0;
    breakTile(g, lv, (fy - 1) * lv.w + cx + 4, h.id);
  } else if (a.do === 'boom') {
    flatten();
    for (let y = fy - 3; y < fy; y++) { put(cx + 8, y, T.BRICK); put(cx + 9, y, T.BRICK); }
    put(cx + 6, fy - 1, T.KEG);
    put(cx + 7, fy - 1, T.KEG);
    spawnEnemy(g, 'footman', cx + 5.5, fy, { awake: true, cd: 5 });
    lightKeg(g, lv, (fy - 1) * lv.w + cx + 6, 0.6, h.id);
  } else if (a.do === 'fire') {
    flatten();
    for (let x = cx + 3; x <= cx + 10; x++) put(x, fy - 1, x % 3 ? T.HAY : T.CRATE);
    put(cx + 11, fy - 1, T.BRICK);
    for (let x = cx + 4; x <= cx + 10; x++) put(x, fy - 3, T.PLANK);
    for (let y = fy - 3; y < fy; y++) put(cx + 10, y, T.TIMBER);
    ignite(g, lv, (fy - 1) * lv.w + cx + 3);
  }
}

const hostHere = (room) => room.players.some((p) => p.id === room.hostId && p.connected);

module.exports = {
  id: 'storm',
  name: 'Storm the Keep',
  description: '🏰 Co-op castle platformer: your phone is the gamepad, the TV is the castle. Fight, dig and blast your way through four levels and their bosses. Points only, no sips.',
  rules: [
    'Hold your phone sideways: move on the left, Jump and Attack on the right.',
    'Hold down to block (on the ground). Down + Jump drops through a platform. Up and down climb ladders.',
    'Break things! Crates, walls and floors give way; cracked walls block the way on; kegs and bombs (💣) blow holes.',
    'What isn\'t held up falls down, onto whoever is under it. Wood burns.',
    'Free a caged prisoner for an extra life. The team shares its lives.',
    'Beat the boss to open the way on. Beat the king to win.',
  ],
  minPlayers: 1,
  bestWithTv: true,
  order: 10.7,
  menu: 'notBool', // in the (Not) Bool Games menu: points only, nothing to drink
  botsSitOut: true, // the bots watch this one
  HEROES,
  PAD,

  start(room, ctx) {
    const people = room.players.filter((p) => !p.bot);
    Object.assign(room.game, {
      phase: 'pick',
      order: people.map((p) => p.id),
      picks: Object.fromEntries(people.map((p, i) => [p.id, i % HEROES.length])),
      scores: Object.fromEntries(people.map((p) => [p.id, { points: 0, kills: 0, bosses: 0, freed: 0, gold: 0 }])),
      zone: 0,
      seed: 0,
      levelNo: 0,
      lives: LIVES,
      freed: 0,
      nextId: 0,
      heroes: [],
      enemies: [],
      items: [],
      shots: [],
      bodies: [],
      crumbles: [],
      kegs: [],
      fire: {},
      flames: [],
      mods: {},
      dmg: {},
      boss: null,
      result: null,
    });
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    if (action.type === 'pad') {
      const h = g.heroes.find((x) => x.id === me);
      if (!h || g.phase !== 'play') return 'quiet';
      const b = Number(action.b) & 127;
      h.pressed |= b & ~h.pad;
      h.pad = b;
      return 'quiet';
    }
    if (action.type === 'pick') {
      const n = Number(action.hero);
      if (!Number.isInteger(n) || n < 0 || n >= HEROES.length || player.bot || g.phase === 'play' || g.phase === 'over') return 'quiet';
      if (!g.order.includes(me)) { g.order.push(me); g.scores[me] ||= { points: 0, kills: 0, bosses: 0, freed: 0, gold: 0 }; }
      g.picks[me] = n;
      return undefined;
    }
    if (!host) return 'quiet';
    if (action.type === 'start' && g.phase === 'pick') startLevel(room, ctx, 0);
    else if (action.type === 'next' && g.phase === 'clear') startLevel(room, ctx, g.zone + 1);
    else if (action.type === 'retry' && g.phase === 'lost') {
      g.lives = LIVES;
      ctx.log(room, '🔁 Once more unto the breach!');
      startLevel(room, ctx, g.zone);
    } else if (action.type === 'dev' && DEV) devAction(room, ctx, action);
    else return 'quiet';
    return undefined;
  },

  waitingOn(room) {
    const g = room.game;
    if ((g.phase === 'pick' || g.phase === 'lost') && hostHere(room)) return [room.hostId];
    return [];
  },

  onJoin(room, player) {
    const g = room.game;
    if (player.bot || g.order.includes(player.id)) return;
    g.order.push(player.id);
    g.picks[player.id] = (g.order.length - 1) % HEROES.length;
    g.scores[player.id] = { points: 0, kills: 0, bosses: 0, freed: 0, gold: 0 };
    if (g.phase === 'play') {
      const lv = level(g);
      const h = newHero(g, player.id, g.cp);
      g.heroes.push(h);
      respawn(g, lv, h);
    }
  },

  view(room, player) {
    const g = room.game;
    const lv = g.phase === 'pick' ? null : level(g);
    return {
      tickMs: TICK_MS,
      zone: g.zone,
      zoneName: ZONES[g.zone].name,
      seed: g.seed,
      levelNo: g.levelNo,
      lives: g.lives,
      picks: g.picks,
      order: g.order,
      scores: g.scores,
      heroIds: g.heroes.map((h) => [h.id, h.hero, h.tint]),
      me: g.heroes.findIndex((h) => h.id === player.id),
      w: lv ? lv.w : 0,
      mods: Object.entries(g.mods).flatMap(([i, t]) => [Number(i), t]),
      dmg: Object.entries(g.dmg).flatMap(([i, n]) => [Number(i), n]),
      fire: fireList(g),
      crumble: crumbleList(g),
      items: itemList(g),
      boss: g.boss ? { k: g.boss.k, name: BOSS_NAMES[g.boss.k], max: g.boss.max } : null,
      gateX: g.gateX ?? null,
      result: g.result,
      snap: g.phase === 'pick' ? null : snapshot(g, true),
      dev: DEV,
    };
  },

  // For tests.
  tick,
  step,
  level,
  startLevel,
  closeGate,
  explode,
  hitTile,
  breakTile,
  ignite,
  attack,
  hurtHero,
  safeSpot,
  KINDS,
  BOSS_NAMES,
  TICK_MS,
  LIVES,
};
