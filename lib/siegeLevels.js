// Storm the Keep: the level generator. Each level is made from a seed, so every screen (the server,
// the TV, the art sheet) builds the same level from the same number and only the seed has to travel.
//
// A level is a grid of tiles, `w` columns by `h` rows, row 0 at the top. Four zones, from the siege
// lines outside the walls in to the keep itself; each has its own ground, pits and buildings. The
// hero spawn is flat, then the ground walks up and down (never more than 2 tiles at a step, so every
// rise can be jumped), with pits no wider than 3. The level ends in a flat boss arena behind a
// raised portcullis. Everything solid can be smashed except BEDROCK (the floor under the ground, the
// two end walls and the arena floor), so heroes can dig through walls but never fall out of the world.
//
// Then, from a second stream of numbers: a few spots on the way that must be broken through (a
// column of bedrock right up to the sky with a two-tile plug of rubble, a barred door or a
// reinforced wall only a blast breaks, with a powder keg beside it), powder kegs by some of the
// soldiers, bombs to pick up, and secret rooms sealed inside the hills. `reachable` walks a level
// as a hero would without breaking anything; a level is repaired (what's built in the way cleared)
// until it can be walked through with the required spots broken open.
//
// Plain JS with no Node APIs: it runs in the browser too (as window.SiegeLevels).
(function (root) {
  const T = {
    EMPTY: 0,
    GROUND: 1, // earth (zones 1–2) or stone (zones 3–4); its top row is drawn as grass, cobbles…
    BRICK: 2, // castle masonry
    PLANK: 3, // a wooden platform: jump up through it, stand on it, drop down through it
    CRATE: 4,
    LADDER: 5,
    SPIKES: 6,
    WATER: 7, // the moat
    CAGE: 8, // a prisoner: break it open for a life back
    HAY: 9,
    TIMBER: 10, // palisades and house walls
    MERLON: 11, // battlements
    CARPET: 12, // the keep's floating floors (one-way, like planks)
    PILLAR: 13,
    GATE: 14, // the portcullis in front of the boss arena (drawn raised)
    BEDROCK: 15,
    KEG: 16, // a powder keg: hit it (or set it alight) and it blows a hole in everything round it
    RUBBLE: 17, // cracked masonry plugging the way on: a few hits clear it
    BLAST: 18, // a reinforced wall: only a blast (a keg, a bomb) breaks it
  };
  // Tiles you stand on but can jump up through.
  const ONE_WAY = new Set([T.PLANK, T.CARPET]);
  // Tiles that stop you.
  const SOLID = new Set([T.GROUND, T.BRICK, T.CRATE, T.CAGE, T.HAY, T.TIMBER, T.MERLON, T.PILLAR, T.BEDROCK, T.KEG, T.RUBBLE, T.BLAST]);
  // Tiles a hit can break, and how many hits they take.
  const TOUGH = { [T.GROUND]: 3, [T.BRICK]: 4, [T.PLANK]: 1, [T.CRATE]: 1, [T.CAGE]: 2, [T.HAY]: 1, [T.TIMBER]: 2, [T.MERLON]: 3, [T.CARPET]: 1, [T.PILLAR]: 5, [T.KEG]: 1, [T.RUBBLE]: 3 };
  // Tiles that burn (and so carry a fire along), and those only a blast breaks.
  const FLAMMABLE = new Set([T.PLANK, T.CRATE, T.HAY, T.TIMBER, T.CARPET, T.LADDER, T.KEG]);
  const BLAST_ONLY = new Set([T.BLAST]);

  const ZONES = [
    { id: 'siegeLines', name: 'The Siege Lines', ground: T.GROUND, pit: T.WATER, enemies: ['footman', 'archer'], boss: 'gatekeeper', ceiling: false },
    { id: 'bailey', name: 'The Outer Bailey', ground: T.GROUND, pit: T.SPIKES, enemies: ['hound', 'crossbow'], boss: 'marshal', ceiling: false },
    { id: 'ramparts', name: 'The Ramparts', ground: T.BRICK, pit: T.SPIKES, enemies: ['shield', 'oiler'], boss: 'gargoyle', ceiling: false },
    { id: 'keep', name: 'The Keep', ground: T.BRICK, pit: T.SPIKES, enemies: ['guard', 'mage'], boss: 'king', ceiling: true },
  ];

  const H = 14;
  const ARENA = 26;
  const START = 10;

  // mulberry32: a small seeded random number generator, the same on every screen.
  function rng(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)); // lo..hi inclusive
    next.chance = (p) => next() < p;
    next.pick = (list) => list[Math.floor(next() * list.length)];
    return next;
  }

  function generate(zoneIndex, seed) {
    const zone = ZONES[zoneIndex];
    const r = rng((seed * 4 + zoneIndex + 1) >>> 0);
    const w = 150 + zoneIndex * 12;
    const tiles = new Uint8Array(w * H);
    const at = (x, y) => (x < 0 || x >= w || y < 0 || y >= H ? T.BEDROCK : tiles[y * w + x]);
    const set = (x, y, t) => { if (x >= 0 && x < w && y >= 0 && y < H) tiles[y * w + x] = t; };
    const heights = new Array(w).fill(0); // solid rows from the bottom, per column (0 = a pit)
    const decor = []; // { x, y, kind }: torches, banners, tents… (drawn, never solid)
    const spawns = []; // { x, y, kind }: enemies, standing on the tile above (x, y)
    const cages = [];
    const top = zoneIndex === 3 ? 2 : 0; // the keep has a ceiling two rows deep

    // ---- The ground ----
    const column = (x, g) => {
      heights[x] = g;
      for (let y = H - g; y < H; y++) set(x, y, y === H - 1 ? T.BEDROCK : zone.ground);
    };
    let x = 0;
    let g = 3;
    for (; x < START; x++) column(x, g);
    const end = w - ARENA;
    const segments = []; // [from, to, g]: flat stretches, for buildings and enemies
    let pitBefore = false;
    while (x < end) {
      if (!pitBefore && x > START + 4 && r.chance(0.16) && x + 4 < end) {
        pitBefore = true;
        const width = r.int(2, 3);
        for (let i = 0; i < width; i++, x++) {
          heights[x] = 0;
          set(x, H - 1, zone.pit);
          if (zone.pit === T.WATER) set(x, H - 2, T.WATER);
        }
        continue;
      }
      pitBefore = false;
      g = Math.max(2, Math.min(7, g + r.int(-2, 2)));
      const len = Math.min(end - x, r.int(4, 9));
      segments.push([x, x + len, g]);
      for (let i = 0; i < len; i++, x++) column(x, g);
    }
    // The arena: flat and unbreakable underfoot.
    const arenaG = 3;
    for (; x < w; x++) {
      heights[x] = arenaG;
      for (let y = H - arenaG; y < H; y++) set(x, y, T.BEDROCK);
    }
    // A step up or down into the arena is at most two tiles, like everywhere else.
    const lastG = heights[end - 1] || arenaG;
    if (Math.abs(lastG - arenaG) > 2) {
      for (let i = end - 3; i < end; i++) column(i, arenaG + Math.sign(lastG - arenaG) * 2);
    }

    const surface = (cx) => H - heights[cx]; // the first solid row of a column
    const free = (cx, cy) => at(cx, cy) === T.EMPTY;

    // ---- Buildings, one zone at a time ----
    const crates = (cx, s) => {
      const n = r.int(1, 3);
      for (let i = 0; i < n; i++) set(cx + i, s - 1, r.chance(0.3) && zoneIndex === 1 ? T.HAY : T.CRATE);
      if (n === 3 && r.chance(0.6)) set(cx + 1, s - 2, T.CRATE);
    };
    for (const [a, b, sg] of segments) {
      const len = b - a;
      const s = H - sg;
      if (len < 5 || a < START + 3) continue;
      const roll = r();
      if (zoneIndex === 0) {
        if (roll < 0.35 && len >= 6) {
          // A palisade: two logs thick, a ladder on our side.
          const px = a + r.int(2, len - 3);
          const ht = r.int(3, 4);
          for (let y = s - ht; y < s; y++) { set(px, y, T.TIMBER); set(px + 1, y, T.TIMBER); set(px - 1, y, T.LADDER); }
          set(px - 1, s - ht - 1, T.LADDER);
        } else if (roll < 0.65) {
          crates(a + r.int(1, len - 4), s);
        } else if (len >= 7) {
          decor.push({ x: a + 2, y: s - 1, kind: 'tent' });
        }
      } else if (zoneIndex === 1) {
        if (roll < 0.5 && len >= 8) {
          // A timber house: walls with a doorway at the bottom, a roof to stand on, hay inside.
          const hw = Math.min(len - 1, r.int(6, 8));
          const hx = a + Math.floor((len - hw) / 2);
          for (let y = s - 4; y < s - 2; y++) { set(hx, y, T.TIMBER); set(hx + hw - 1, y, T.TIMBER); }
          for (let i = hx; i < hx + hw; i++) set(i, s - 5, T.TIMBER);
          set(hx + 2, s - 1, T.HAY);
          if (r.chance(0.5)) set(hx + 3, s - 1, T.HAY);
          decor.push({ x: hx, y: s - 5, kind: 'house', w: hw });
        } else if (roll < 0.8) {
          crates(a + r.int(1, len - 4), s);
        } else {
          decor.push({ x: a + 1, y: s - 1, kind: 'well' });
        }
      } else if (zoneIndex === 2) {
        if (roll < 0.45 && len >= 6) {
          // A tower: three wide, a ladder up the side, battlements on top, a torch.
          const tx = a + r.int(2, len - 4);
          const ht = r.int(4, 6);
          for (let y = s - ht; y < s; y++) for (let i = 0; i < 3; i++) set(tx + i, y, T.BRICK);
          for (let y = s - ht - 1; y < s; y++) set(tx - 1, y, T.LADDER);
          set(tx, s - ht - 1, T.MERLON);
          set(tx + 2, s - ht - 1, T.MERLON);
          decor.push({ x: tx + 1, y: s - 2, kind: 'slit' });
          decor.push({ x: tx - 2, y: s - 3, kind: 'torch' });
        } else {
          // Battlements along the wall walk.
          for (let i = a + 1; i < b - 1; i += 2) set(i, s - 1, T.MERLON);
          decor.push({ x: a + 2, y: s - 3, kind: 'torch' });
        }
      } else {
        if (roll < 0.4 && len >= 6) {
          // A pillar down from the ceiling, ending in an arch you walk under.
          const cx = a + r.int(2, len - 3);
          for (let y = top; y < s - 4; y++) set(cx, y, T.PILLAR);
          decor.push({ x: cx, y: s - 4, kind: 'arch' });
          decor.push({ x: cx - 1, y: s - 4, kind: 'banner' });
          decor.push({ x: cx + 1, y: s - 4, kind: 'banner' });
        } else if (roll < 0.7) {
          decor.push({ x: a + Math.floor(len / 2), y: top, kind: 'chandelier' });
          decor.push({ x: a + 1, y: s - 5, kind: 'window' });
        } else {
          crates(a + r.int(1, len - 4), s);
        }
      }
      // A floating platform above, now and then.
      if (len >= 6 && r.chance(zoneIndex === 3 ? 0.6 : 0.35)) {
        const py = s - r.int(3, 4);
        const pw = r.int(3, 5);
        const px = a + r.int(0, Math.max(0, len - pw));
        if (py > top + 1) for (let i = px; i < px + pw; i++) if (free(i, py)) set(i, py, zoneIndex === 3 ? T.CARPET : T.PLANK);
      }
    }

    // The keep's ceiling.
    if (zone.ceiling) for (let i = 0; i < w; i++) for (let y = 0; y < top; y++) set(i, y, y === 0 ? T.BEDROCK : T.BRICK);
    // The end walls.
    for (let y = 0; y < H; y++) { set(0, y, T.BEDROCK); set(w - 1, y, T.BEDROCK); }

    // ---- Enemies and cages, on anything you can stand on, away from the spawn ----
    const standing = [];
    for (let cx = START + 4; cx < end; cx++) {
      for (let cy = top + 1; cy < H; cy++) {
        const t = at(cx, cy);
        if ((SOLID.has(t) || ONE_WAY.has(t)) && free(cx, cy - 1) && free(cx, cy - 2) && t !== T.CAGE) { standing.push([cx, cy]); break; }
      }
    }
    const want = 14 + zoneIndex * 4;
    let lastX = -10;
    for (const [cx, cy] of standing) {
      if (spawns.length >= want) break;
      if (cx - lastX < 4 || !r.chance(0.45)) continue;
      spawns.push({ x: cx, y: cy - 1, kind: r.chance(0.6) ? zone.enemies[0] : zone.enemies[1] });
      lastX = cx;
    }
    const cageCount = r.int(1, 3);
    for (let i = 0; i < cageCount; i++) {
      const [cx, cy] = standing[Math.floor(((i + 0.5 + r() * 0.4) / cageCount) * standing.length)] || [];
      if (cx == null || !free(cx, cy - 1)) continue;
      set(cx, cy - 1, T.CAGE);
      cages.push({ x: cx, y: cy - 1 });
    }

    // ---- The boss arena ----
    const gateX = end + 1;
    for (let y = top; y < H - arenaG; y++) if (y < H - arenaG - 4) set(gateX, y, T.GATE);
    decor.push({ x: gateX, y: H - arenaG - 4, kind: 'gate' });
    decor.push({ x: w - 3, y: H - arenaG - 1, kind: 'flag' });
    if (zoneIndex >= 2) { decor.push({ x: end + 6, y: H - arenaG - 4, kind: 'torch' }); decor.push({ x: w - 7, y: H - arenaG - 4, kind: 'torch' }); }
    if (zoneIndex === 3) decor.push({ x: w - 12, y: H - arenaG - 1, kind: 'throne' });

    // ---- Every level can be walked through ----
    // Now and then the buildings leave no way on without breaking something (a doorway below a
    // ledge, hay stacked on a step): wherever a walk from the start gets stuck, the next column is
    // cleared from the top down to two tiles above where it stands, so it can climb on. (Ground
    // stays: only what was built on it goes.)
    const plan = { w, arena: { from: end }, start: { x: 3, y: H - heights[3] - 1 } };
    const repair = () => {
      for (let n = 0; n < 24; n++) {
        const got = explore(plan, tiles);
        if (got.ok) return;
        // (The first column within a jump that has anything to clear: past a pit, it's often a
        // cage or a crate on the far edge.)
        let changed = false;
        for (let cx = got.x + 1; cx <= got.x + 4 && !changed; cx++) {
          for (let y = top; y <= got.y - 2; y++) {
            const t = at(cx, y);
            if (t !== T.EMPTY && t !== T.BEDROCK && t !== T.GATE && t !== T.LADDER && !ONE_WAY.has(t)) { set(cx, y, T.EMPTY); changed = true; }
          }
        }
        if (!changed) for (const cy of [got.y, got.y - 1]) if (at(got.x + 1, cy) !== T.BEDROCK) set(got.x + 1, cy, T.EMPTY);
      }
    };
    repair();

    // ---- Destruction: spots you must break through, powder kegs, secret rooms ----
    // Drawn from a second stream of numbers, so the level above (made from the seed as it always
    // was, then repaired) doesn't change when these do.
    const r2 = rng(((seed * 4 + zoneIndex + 1) ^ 0x5bd1e995) >>> 0);
    const items = []; // { x, y, kind: 'bomb' | 'gold' }: pickups, in the cell they sit in
    const required = []; // { x, y, h, kind, tiles }: the way on is plugged here until it's broken
    const secrets = []; // { x, y, w, h }: hidden pockets inside the hills, with treasure
    const near = (cx, list, d) => list.some((q) => Math.abs(q.x - cx) <= d);
    // A required spot: the whole column is bedrock but for a two-tile plug at walking height, so
    // there's no way round (or over, or under) it. Rubble and barred doors break under any weapon
    // (a door burns too); a reinforced wall only to a blast, with a keg left right beside it and
    // a bomb lying just before.
    const kinds = ['rubble', 'door', 'blast'];
    const wantReq = r2.int(2, 3);
    // (Battlements, crates, hay and platforms in the way are cleared off for it; anything else rules
    // a column out.)
    const CLUTTER = new Set([T.EMPTY, T.MERLON, T.CRATE, T.HAY, T.PLANK, T.CARPET]);
    const clearAbove = (cx, s) => { for (let y = top; y < s; y++) if (!CLUTTER.has(at(cx, y))) return false; return true; };
    // Flat ground a tile either side (two before, for a blast wall's keg), clear right up to the
    // sky (or the ceiling) over all of it, so you can walk up to it and jump on from it.
    const fits = (cx, kind) => {
      const g0 = heights[cx];
      const from = kind === 'blast' ? -2 : -1;
      for (let k = from; k <= 1; k++) if (heights[cx + k] !== g0 || !g0 || !clearAbove(cx + k, H - g0)) return false;
      return true;
    };
    for (let i = 0; i < wantReq; i++) {
      const aim = Math.floor(START + ((end - START) * (i + 1)) / (wantReq + 1));
      let spot = -1;
      const kind = kinds[(i + r2.int(0, 2)) % 3];
      for (let d = 0; d < end && spot < 0; d++) {
        for (const cx of [aim + d, aim - d]) {
          if (cx < START + 8 || cx > end - 4 || near(cx, required, 8) || !fits(cx, kind)) continue;
          spot = cx;
          break;
        }
      }
      if (spot < 0) continue;
      const s = H - heights[spot];
      for (let cx = spot - 2; cx <= spot + 1; cx++) for (let y = top; y < s; y++) if (CLUTTER.has(at(cx, y)) && (cx >= spot - 1 || kind === 'blast')) set(cx, y, T.EMPTY);
      const plug = kind === 'rubble' ? T.RUBBLE : kind === 'door' ? T.TIMBER : T.BLAST;
      for (let y = 0; y < H; y++) set(spot, y, y === s - 1 || y === s - 2 ? plug : T.BEDROCK);
      required.push({ x: spot, y: s - 2, h: 2, kind, tiles: [(s - 2) * w + spot, (s - 1) * w + spot] });
      if (kind === 'blast') {
        set(spot - 1, s - 1, T.KEG);
        items.push({ x: spot - 2, y: s - 1, kind: 'bomb' });
      }
    }
    // Nothing waits inside a plug.
    for (let i = spawns.length - 1; i >= 0; i--) if (at(spawns[i].x, spawns[i].y) !== T.EMPTY || near(spawns[i].x, required, 0)) spawns.splice(i, 1);
    // Powder kegs, beside a few of the soldiers: three clear tiles above, so you can hop over one.
    let kegs = 0;
    for (const sp of spawns) {
      if (kegs >= 3 || !r2.chance(0.3)) continue;
      const kx = sp.x + (r2.chance(0.5) ? 1 : -1);
      const ky = sp.y;
      if (near(kx, required, 2) || kx < START + 4) continue;
      const below = at(kx, ky + 1);
      if (!(SOLID.has(below) && below !== T.KEG) || ![0, 1, 2, 3].every((k) => free(kx, ky - k)) || ![-1, 1].every((d) => [0, 1, 2].every((k) => free(kx + d, ky - k))) || at(kx - 1, ky) === T.LADDER || at(kx + 1, ky) === T.LADDER) continue;
      set(kx, ky, T.KEG);
      kegs++;
    }
    // The required spots wall off any way round them, so walk it again with them broken open (and
    // the kegs beside the blast walls gone), clearing anything that now leaves no way on.
    const plugged = [];
    for (const q of required) for (const i of q.kind === 'blast' ? [...q.tiles, q.tiles[1] - 1] : q.tiles) { plugged.push([i, tiles[i]]); tiles[i] = T.EMPTY; }
    repair();
    for (const [i, t] of plugged) tiles[i] = t;
    // A bomb or two lying about.
    const bombs = r2.int(1, 2);
    for (let i = 0; i < bombs && standing.length; i++) {
      const [cx, cy] = standing[Math.floor(((i + 0.3 + r2() * 0.4) / bombs) * standing.length)];
      if (free(cx, cy - 1) && !near(cx, required, 1)) items.push({ x: cx, y: cy - 1, kind: 'bomb' });
    }
    // Secret rooms: a pocket two tall inside a hill four or more high, sealed on every side.
    const wantSecret = r2.int(1, 2);
    for (const [a, b, sg] of segments) {
      if (secrets.length >= wantSecret) break;
      if (sg < 4 || b - a < 6 || a < START + 4 || near(a + 3, required, 6) || !r2.chance(0.7)) continue;
      const pw = r2.int(2, 3);
      const px = a + 1 + r2.int(0, b - a - pw - 2);
      const s = H - sg;
      let ok = true;
      for (let cx = px - 1; cx <= px + pw && ok; cx++) for (let y = s; y <= s + 3 && ok; y++) {
        const t = at(cx, y);
        if (!(t === zone.ground || (y === H - 1 && t === T.BEDROCK))) ok = false;
      }
      if (!ok || s + 3 > H - 1) continue;
      for (let cx = px; cx < px + pw; cx++) { set(cx, s + 1, T.EMPTY); set(cx, s + 2, T.EMPTY); }
      secrets.push({ x: px, y: s + 1, w: pw, h: 2 });
      items.push({ x: px, y: s + 2, kind: 'gold' });
      items.push({ x: px + pw - 1, y: s + 2, kind: pw > 2 ? 'bomb' : 'gold' });
    }

    // (Any cage cleared away above is gone from the list.)
    for (let i = cages.length - 1; i >= 0; i--) if (at(cages[i].x, cages[i].y) !== T.CAGE) cages.splice(i, 1);

    return {
      zone: zoneIndex, seed, w, h: H, tiles, heights, decor, spawns, cages, items, required, secrets,
      start: { x: 3, y: H - heights[3] - 1 },
      boss: { x: end + Math.floor(ARENA / 2) + 2, y: H - arenaG - 1, kind: zone.boss },
      arena: { from: end, to: w },
      at,
    };
  }

  // Whether a hero can walk, jump and climb from the start to the boss arena without breaking
  // anything (a rough model of the game's movement: two tiles tall, jumps two tiles up, or across
  // a three-wide pit, ladders, platforms to stand on and drop through; spikes and water are death).
  // `tiles` defaults to the level's own; pass a changed copy to ask "and after breaking these?".
  function reachable(lv, tiles = lv.tiles) {
    return explore(lv, tiles).ok;
  }
  // ...and how far it got: { ok, x, y }, the furthest standing spot along when it isn't.
  function explore(lv, tiles = lv.tiles) {
    const { w } = lv;
    const at = (x, y) => (x < 0 || x >= w || y >= H ? T.BEDROCK : y < 0 ? (tiles[x] === T.BEDROCK ? T.BEDROCK : T.EMPTY) : tiles[y * w + x]);
    const pass = (x, y) => { const t = at(x, y); return !SOLID.has(t) && t !== T.GATE; };
    const hazard = (x, y) => { const t = at(x, y); return t === T.SPIKES || t === T.WATER; };
    const support = (x, y) => {
      const b = at(x, y + 1);
      return SOLID.has(b) || b === T.GATE || ONE_WAY.has(b) || at(x, y) === T.LADDER || (b === T.LADDER && at(x, y) !== T.LADDER);
    };
    const stand = (x, y) => y > -4 && pass(x, y) && pass(x, y - 1) && !hazard(x, y) && support(x, y);
    const fall = (x, y) => {
      for (; y < H; y++) {
        if (!pass(x, y) || hazard(x, y)) return null;
        if (support(x, y)) return pass(x, y - 1) ? [x, y] : null;
      }
      return null;
    };
    const goal = lv.arena.from + 2;
    const seen = new Set();
    const queue = [[lv.start.x, lv.start.y]];
    const key = (x, y) => (y + 8) * w + x;
    seen.add(key(lv.start.x, lv.start.y));
    const add = (n) => { if (n && !seen.has(key(n[0], n[1]))) { seen.add(key(n[0], n[1])); queue.push(n); } };
    let far = [lv.start.x, lv.start.y];
    while (queue.length) {
      const [x, y] = queue.shift();
      if (x >= goal) return { ok: true, x, y };
      if (x > far[0]) far = [x, y];
      for (const dx of [-1, 1]) if (pass(x + dx, y) && pass(x + dx, y - 1)) add(fall(x + dx, y));
      if (at(x, y) === T.LADDER || at(x, y - 1) === T.LADDER) { if (stand(x, y - 1)) add([x, y - 1]); }
      if (at(x, y + 1) === T.LADDER) add([x, y + 1]);
      if (ONE_WAY.has(at(x, y + 1))) add(fall(x, y + 1)); // (down through a platform)
      for (let dy = -3; dy <= 2; dy++) {
        const reach = 4;
        for (let dx = -reach; dx <= reach; dx++) {
          if (!dx) continue;
          const tx = x + dx;
          const ty = y - dy;
          if (!stand(tx, ty)) continue;
          // (A one-tile step up: just a hop, even into a low doorway.)
          if (dy === 1 && Math.abs(dx) === 1 && pass(x, y - 2)) { add([tx, ty]); continue; }
          const apex = Math.min(y, ty) - 1;
          let ok = true;
          for (let r = apex - 1; r < y && ok; r++) if (!pass(x, r)) ok = false;
          // (Over the columns on the way; it comes down onto the last, so that only needs room to stand.)
          for (let c = Math.min(x, tx); c <= Math.max(x, tx) && ok; c++) if (c !== tx && (!pass(c, apex) || !pass(c, apex - 1))) ok = false;
          if (ok) add([tx, ty]);
        }
      }
    }
    return { ok: false, x: far[0], y: far[1] };
  }

  const api = { T, ONE_WAY, SOLID, TOUGH, FLAMMABLE, BLAST_ONLY, ZONES, H, generate, rng, reachable };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SiegeLevels = api;
})(typeof window !== 'undefined' ? window : this);
