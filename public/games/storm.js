// Storm the Keep: the screens (games/storm.js runs the game).
//
// - The TV is the castle: one camera following the whole team, a strip along the bottom with each
//   hero's hearts, bombs and score, the shared lives, the level and the boss's health.
// - A phone is a gamepad, held sideways: a d-pad on the left, Jump, Attack and a bomb on the
//   right (several fingers at once). It sends only what changed ({ type: 'pad', b }). Without a
//   TV the game shows behind the buttons, following your own hero.
//
// The level is built here from its seed (lib/siegeLevels.js, at /siege-levels.js) and drawn by
// the art (public/games/siege/art.js): both are loaded the first time. Tiles are painted once into
// a long canvas the camera slides along; what breaks is repainted a few columns at a time. The
// server's 'storm' updates (20 a second) are played a tenth of a second behind, between the two
// either side, so everything moves smoothly; what broke, burnt or fell is shown as the update it
// came in is played.
(() => {
  const esc = (t) => PB.esc(t);
  const TILE = 16;
  const VH = 224; // 14 tiles: the whole height of a level
  const DELAY = 0.1; // seconds behind the server
  const PAD = { left: 1, right: 2, up: 4, down: 8, jump: 16, attack: 32, bomb: 64 };
  const KINDS = ['footman', 'guard', 'shield', 'archer', 'crossbow', 'hound', 'oiler', 'mage'];
  const SHOTS = ['arrow', 'bolt', 'pot', 'orb', 'fireball', 'dagger', 'bomb'];
  const FX = ['spark', 'hit', 'break', 'shatter', 'boom', 'smoke', 'steam', 'free', 'die', 'block', 'creak', 'quake', 'pick', 'down', 'up', 'clang', 'land'];

  // ---------- Loading the level maker and the art ----------
  let ready = !!(window.SiegeLevels && window.SiegeArt);
  let loading = false;
  function loadDeps() {
    if (ready || loading) return;
    loading = true;
    const add = (src, done) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = done;
      el.onerror = () => { loading = false; };
      document.head.appendChild(el);
    };
    const art = () => (window.SiegeArt ? fin() : add('/games/siege/art.js', fin));
    const fin = () => { ready = true; lastKey = ''; PB.rerender(); };
    if (window.SiegeLevels) art(); else add('/siege-levels.js', art);
  }

  // ---------- The level, as this screen has it ----------
  const W = { levelNo: -1, lv: null, secrets: [], reqTop: new Map(), canvas: null, dirty: new Set(), fire: new Set(), flames: [], crumble: new Set(), dmg: new Map(), items: [], required: new Set(), scores: {}, lives: 0 };
  function buildLevel(g) {
    const S = window.SiegeLevels;
    const lv = S.generate(g.zone, g.seed);
    for (let i = 0; i < g.mods.length; i += 2) lv.tiles[g.mods[i]] = g.mods[i + 1];
    W.levelNo = g.levelNo;
    W.lv = lv;
    W.dmg = new Map();
    for (let i = 0; i < g.dmg.length; i += 2) W.dmg.set(g.dmg[i], g.dmg[i + 1]);
    W.required = new Set(lv.required.flatMap((r) => r.tiles));
    W.reqTop = new Map(lv.required.map((r) => [r.x, r.y]));
    W.secrets = lv.secrets.map((q) => ({ ...q, sealed: true }));
    reseal();
    setFire(g.fire);
    W.crumble = new Set(g.crumble);
    W.items = g.items;
    W.scores = g.scores;
    W.lives = g.lives;
    W.canvas = SiegeArt.canvas(lv.w * TILE, VH);
    W.dirty.clear();
    paintCols(0, lv.w - 1);
    snaps.length = 0;
    played = -1;
    off = null; // (each level's clock starts again at 0)
    if (g.snap) arrive(g.snap, true);
    cam.x = -1;
  }
  function setFire(list) {
    W.fire.clear();
    W.flames.length = 0;
    for (const v of list) {
      if (v >= 0) W.fire.add(v);
      else { const k = -1 - v; W.flames.push([k % 10000, Math.floor(k / 10000)]); }
    }
  }
  // Secret rooms look like solid ground (and keep their treasure hidden) till someone breaks in.
  function reseal() {
    for (const q of W.secrets) {
      if (!q.sealed) continue;
      let shut = true;
      for (let x = q.x - 1; x <= q.x + q.w && shut; x++) for (let y = q.y - 1; y <= q.y + q.h && shut; y++) {
        const inside = x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h;
        if (!inside && !(window.SiegeLevels.SOLID.has(tileAt(x, y)))) shut = false;
        if (inside && tileAt(x, y) !== 0) shut = false;
      }
      if (!shut) { q.sealed = false; for (let x = q.x; x < q.x + q.w; x++) W.dirty.add(x); }
    }
  }
  const secretAt = (gx, gy) => W.secrets.find((q) => gx >= q.x && gx < q.x + q.w && gy >= q.y && gy < q.y + q.h);
  const tileAt = (x, y) => (x < 0 || x >= W.lv.w || y < 0 || y >= 14 ? 15 : W.lv.tiles[y * W.lv.w + x]);

  // Tiles the art doesn't know: the powder keg, rubble and the reinforced wall.
  function drawExtraTile(x, z, t, px, py, gx, gy) {
    const A = SiegeArt;
    const Z = A.ZONES[z];
    const r = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(px + a, py + b, w, h); };
    if (t === 16) {
      r(2, 1, 12, 15, A.K); r(3, 2, 10, 13, '#8a5a32'); r(3, 2, 2, 13, '#a8743f'); r(11, 2, 2, 13, '#5e3d22');
      r(2, 4, 12, 2, '#40454e'); r(2, 11, 12, 2, '#40454e');
      r(6, 6, 4, 4, '#1b1424'); r(7, 7, 2, 2, '#d9412e'); // the powder mark
      r(7, -1, 1, 2, '#c8b898'); // the fuse
    } else if (t === 17) {
      A.drawBricks(x, A.shade(Z.brick, -0.08), Z.brick2, Z.mortar, px, py, gx, gy, null);
      crack(x, px, py, gx, gy, 3, '#1b1424');
    } else if (t === 18) {
      A.drawBricks(x, '#4a4e5c', '#3a3e4a', '#22242c', px, py, gx, gy, null);
      r(0, 3, 16, 2, '#6c7480'); r(0, 11, 16, 2, '#6c7480');
      for (const bx of [2, 13]) for (const by of [3, 11]) r(bx, by, 1, 1, '#c9d1d9');
      r(6, 6, 4, 4, '#e9b43b'); r(7, 7, 2, 2, '#d9412e'); // a warning: only a blast
      crack(x, px, py, gx, gy, 1, '#14121a');
    }
  }
  // Cracks across a tile: more of them the more it's been hit.
  function crack(x, px, py, gx, gy, n, color) {
    const h = SiegeArt.hash;
    x.fillStyle = color;
    for (let k = 0; k < n; k++) {
      let cx = 3 + Math.floor(h(gx, gy, k) * 10);
      let cy = 1 + Math.floor(h(gy, gx, k + 7) * 4);
      for (let s = 0; s < 9; s++) {
        x.fillRect(px + cx, py + cy, 1, 1);
        cy += 1;
        cx += h(gx + s, gy, k) < 0.5 ? -1 : 1;
        if (cx < 1 || cx > 14 || cy > 14) break;
      }
    }
  }

  const BG_DECOR = new Set(['house', 'tent', 'window', 'banner', 'well']);
  const LIVE_DECOR = new Set(['torch', 'flag', 'chandelier']);
  // Paints columns c0..c1 of the level into its canvas (everything that doesn't move).
  function paintCols(c0, c1) {
    const lv = W.lv;
    const x = W.canvas.getContext('2d');
    c0 = Math.max(0, c0);
    c1 = Math.min(lv.w - 1, c1);
    x.save();
    x.beginPath();
    x.rect(c0 * TILE, 0, (c1 - c0 + 1) * TILE, VH);
    x.clip();
    x.clearRect(c0 * TILE, 0, (c1 - c0 + 1) * TILE, VH);
    const near = (d) => d.x + (d.w || 3) >= c0 - 1 && d.x - 3 <= c1;
    for (const d of lv.decor) if (BG_DECOR.has(d.kind) && near(d)) SiegeArt.drawDecor(x, lv.zone, d, 0, 0, 0);
    for (let gx = c0; gx <= c1; gx++) {
      for (let gy = 0; gy < 14; gy++) {
        const t = lv.tiles[gy * lv.w + gx];
        const sec = !t && secretAt(gx, gy);
        if (sec) {
          if (sec.sealed) { SiegeArt.drawTile(x, lv.zone, window.SiegeLevels.ZONES[lv.zone].ground, gx * TILE, gy * TILE, gx, gy, null, 0); continue; }
          x.fillStyle = '#1e1622';
          x.fillRect(gx * TILE, gy * TILE, TILE, TILE);
        }
        if (!t || t === 7 || t === 8) continue; // (water and cages move: drawn each frame)
        // (The bedrock round a plug you must break: a wall up to the sky, so it reads as one.)
        if (t === 15 && W.reqTop.has(gx) && gy < W.reqTop.get(gx)) {
          const Z = SiegeArt.ZONES[lv.zone];
          SiegeArt.drawBricks(x, SiegeArt.shade(Z.brick, -0.25), SiegeArt.shade(Z.brick2, -0.25), Z.mortar, gx * TILE, gy * TILE, gx, gy, gy === 0 || tileAt(gx, gy - 1) !== 15 ? Z.top2 || Z.brick : null);
          continue;
        }
        if (t >= 16) drawExtraTile(x, lv.zone, t, gx * TILE, gy * TILE, gx, gy);
        else SiegeArt.drawTile(x, lv.zone, t, gx * TILE, gy * TILE, gx, gy, lv.at, 0);
        if (W.required.has(gy * lv.w + gx) && t !== 17 && t !== 18) crack(x, gx * TILE, gy * TILE, gx, gy, 3, '#1b1424');
        const hits = W.dmg.get(gy * lv.w + gx);
        if (hits) crack(x, gx * TILE, gy * TILE, gx, gy, Math.min(3, hits), 'rgba(20,14,26,0.85)');
      }
    }
    for (const d of lv.decor) if (!BG_DECOR.has(d.kind) && !LIVE_DECOR.has(d.kind) && near(d)) SiegeArt.drawDecor(x, lv.zone, d, 0, 0, 0);
    x.restore();
  }
  function touch(idx) {
    const gx = idx % W.lv.w;
    W.dirty.add(gx);
  }

  // ---------- The updates, played a moment behind ----------
  const snaps = [];
  let played = -1; // the t of the last update whose changes have been shown
  let off = null; // local ms minus server ms
  function arrive(d, fromView = false) {
    if (!W.lv || d.n !== W.levelNo) return;
    const now = performance.now();
    const o = now - d.t * 1000;
    if (off == null || o < off) off = o;
    else off += (o - off) * 0.02;
    if (fromView) { applyChanges(d); played = d.t; }
    snaps.push(d);
    if (snaps.length > 30) snaps.shift();
  }
  function applyChanges(d) {
    const lv = W.lv;
    if (d.x) { for (let i = 0; i < d.x.length; i += 2) { lv.tiles[d.x[i]] = d.x[i + 1]; touch(d.x[i]); } reseal(); }
    if (d.d) for (let i = 0; i < d.d.length; i += 2) { if (d.d[i + 1]) W.dmg.set(d.d[i], d.d[i + 1]); else W.dmg.delete(d.d[i]); touch(d.d[i]); }
    if (d.fi) setFire(d.fi);
    if (d.cr) W.crumble = new Set(d.cr);
    if (d.it) W.items = d.it;
    if (d.s) { W.scores = d.s; W.lives = d.v; }
    if (d.sh) shake = Math.max(shake, d.sh);
    if (d.fx) for (const f of d.fx) effect(f);
    hudDirty = true;
  }

  // Where everything is at time rt (server seconds): lerped between the updates either side.
  const now_ = { h: [], e: [], b: null, p: [], fb: [], t: 0 };
  function sample(rt) {
    if (!snaps.length) return null;
    let a = snaps[0];
    let b = snaps[0];
    for (let i = 0; i < snaps.length; i++) {
      if (snaps[i].t <= rt) a = snaps[i];
      if (snaps[i].t >= rt) { b = snaps[i]; break; }
      b = snaps[i];
    }
    // The changes in every update up to now.
    for (const s of snaps) if (s.t > played && s.t <= rt) { applyChanges(s); played = s.t; }
    const f = b.t > a.t ? Math.min(1, Math.max(0, (rt - a.t) / (b.t - a.t))) : 1;
    const lerp = (u, v) => u + (v - u) * f;
    now_.t = rt;
    now_.h.length = b.h.length;
    for (let i = 0; i < b.h.length; i++) {
      const hb = b.h[i];
      const ha = a.h[i] || hb;
      // (A jump of more than a few tiles is a respawn or a teleport: no sliding across.)
      const far = Math.abs(ha[0] - hb[0]) > 300 || Math.abs(ha[1] - hb[1]) > 300;
      const o = now_.h[i] || (now_.h[i] = [0, 0, 0, 0, 0, 0]);
      o[0] = far ? hb[0] / 100 : lerp(ha[0], hb[0]) / 100;
      o[1] = far ? hb[1] / 100 : lerp(ha[1], hb[1]) / 100;
      const src = f < 0.5 ? ha : hb;
      o[2] = src[2]; o[3] = src[3]; o[4] = hb[4]; o[5] = hb[5];
    }
    now_.e.length = 0;
    for (const eb of b.e) {
      let ea = eb;
      for (const x of a.e) if (x[0] === eb[0]) { ea = x; break; }
      now_.e.push([eb[0], eb[1], lerp(ea[2], eb[2]) / 100, lerp(ea[3], eb[3]) / 100, f < 0.5 ? ea[4] : eb[4]]);
    }
    if (b.b) {
      const ba = a.b || b.b;
      now_.b = [lerp(ba[0], b.b[0]) / 100, lerp(ba[1], b.b[1]) / 100, b.b[2], b.b[3]];
    } else now_.b = null;
    now_.p = f < 0.5 ? a.p : b.p;
    now_.fb = b.fb;
    for (let i = 0; i < now_.fb.length; i++) {
      const fb = now_.fb[i];
      const fa = a.fb.find((x) => x[0] === fb[0] && x[2] === fb[2] && Math.abs(x[1] - fb[1]) < 200);
      fb.y = fa ? lerp(fa[1], fb[1]) / 100 : fb[1] / 100;
    }
    return now_;
  }

  // ---------- Particles (a fixed pool: nothing new per frame) ----------
  const POOL = 400;
  const parts = Array.from({ length: POOL }, () => ({ on: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, c: '#fff', s: 1, g: 1 }));
  let nextPart = 0;
  function spark(x, y, vx, vy, life, c, s = 1, g = 30) {
    const p = parts[nextPart];
    nextPart = (nextPart + 1) % POOL;
    p.on = true; p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.max = life; p.c = c; p.s = s; p.g = g;
  }
  const TILE_COLOR = { 1: '#7a5232', 2: '#9a9488', 3: '#a8743f', 4: '#a8743f', 8: '#6c7480', 9: '#e8c45a', 10: '#a8743f', 11: '#9a9488', 12: '#a3263a', 13: '#5e5266', 16: '#8a5a32', 17: '#8a8478', 18: '#4a4e5c' };
  let flash = 0;
  let shake = 0;
  const rand = (a, b) => a + Math.random() * (b - a);
  function effect([k, xi, yi, extra]) {
    const x = (xi / 100) * TILE;
    const y = (yi / 100) * TILE;
    const kind = FX[k];
    if (kind === 'break' || kind === 'shatter') {
      const c = TILE_COLOR[extra] || '#8a8478';
      for (let i = 0; i < (kind === 'shatter' ? 14 : 9); i++) spark(x + rand(-6, 6), y + rand(-6, 6), rand(-60, 60), rand(-110, -20), rand(0.5, 1), c, rand(1, 3), 300);
      for (let i = 0; i < 4; i++) spark(x + rand(-6, 6), y + rand(-4, 4), rand(-15, 15), rand(-20, -5), rand(0.6, 1.1), 'rgba(200,190,170,0.5)', 4, -5);
    } else if (kind === 'boom') {
      flash = 1;
      shake = Math.max(shake, 1);
      for (let i = 0; i < 40; i++) { const a = rand(0, 6.3); const v = rand(30, 160); spark(x, y, Math.cos(a) * v, Math.sin(a) * v, rand(0.3, 0.8), i % 3 ? '#ff8a2a' : '#ffd23a', rand(1, 3), 60); }
      for (let i = 0; i < 16; i++) spark(x + rand(-16, 16), y + rand(-16, 16), rand(-20, 20), rand(-40, -10), rand(0.8, 1.6), 'rgba(70,62,70,0.55)', rand(4, 7), -10);
    } else if (kind === 'smoke' || kind === 'steam') {
      for (let i = 0; i < 6; i++) spark(x + rand(-6, 6), y + rand(-6, 6), rand(-8, 8), rand(-30, -10), rand(0.8, 1.5), kind === 'steam' ? 'rgba(230,240,255,0.5)' : 'rgba(60,54,60,0.55)', rand(3, 6), -10);
    } else if (kind === 'hit' || kind === 'spark' || kind === 'clang' || kind === 'block') {
      const c = kind === 'block' ? '#9fdcff' : kind === 'clang' ? '#c9d1d9' : kind === 'spark' ? '#ffd23a' : '#ffffff';
      for (let i = 0; i < 6; i++) spark(x, y, rand(-70, 70), rand(-80, 10), rand(0.15, 0.35), c, 1, 100);
    } else if (kind === 'die' || kind === 'down' || kind === 'up') {
      for (let i = 0; i < 12; i++) spark(x + rand(-5, 5), y + rand(-8, 8), rand(-25, 25), rand(-40, -5), rand(0.4, 0.9), kind === 'up' ? '#ffe6a0' : 'rgba(230,225,240,0.7)', rand(2, 4), -20);
    } else if (kind === 'free' || kind === 'pick') {
      for (let i = 0; i < 10; i++) spark(x + rand(-4, 4), y, rand(-20, 20), rand(-70, -30), rand(0.6, 1), kind === 'free' ? '#ff5a7a' : '#ffd23a', 2, 20);
    } else if (kind === 'creak' || kind === 'land' || kind === 'quake') {
      const n = kind === 'quake' ? 30 : kind === 'creak' ? 8 : 4;
      for (let i = 0; i < n; i++) spark(x + rand(-14, 14) * (kind === 'quake' ? 4 : 1), y + rand(-4, 4), rand(-20, 20), rand(-30, -5), rand(0.4, 0.9), 'rgba(190,175,150,0.6)', rand(2, 4), 40);
      if (kind !== 'land') shake = Math.max(shake, kind === 'quake' ? 0.6 : 0.25);
    }
  }

  // ---------- Drawing ----------
  const cam = { x: -1 };
  let views = []; // { el, canvas, ctx, vw, mine }
  let frame = null;
  let lastMs = 0;
  const heroDefs = new Map();
  function heroDef(id, n, tint) {
    const key = `${n}:${tint}:${id}`;
    if (!heroDefs.has(key)) {
      const base = SiegeArt.HEROES[n];
      const color = PB.look(id).color;
      heroDefs.set(key, tint ? { ...base, id: `${base.id}:${color}`, pal: { ...base.pal, C: color, c: SiegeArt.shade(color, -0.35) } } : base);
    }
    return heroDefs.get(key);
  }

  function attachViews() {
    views = [];
    document.querySelectorAll('.st-canvas').forEach((cv) => {
      const box = cv.parentElement;
      const r = box.getBoundingClientRect();
      const aspect = r.height > 0 ? r.width / r.height : 16 / 9;
      const vw = Math.max(200, Math.min(520, Math.round(VH * aspect)));
      cv.width = vw;
      cv.height = VH;
      const x = cv.getContext('2d');
      x.imageSmoothingEnabled = false;
      views.push({ el: cv, x, vw, mine: cv.dataset.mine === '1' });
    });
    kick();
  }
  const kick = () => { if (!frame && !document.hidden && views.length) frame = requestAnimationFrame(draw); };
  document.addEventListener('visibilitychange', () => { if (document.hidden && frame) { cancelAnimationFrame(frame); frame = null; } else kick(); });

  function draw(ms) {
    frame = null;
    views = views.filter((v) => v.el.isConnected);
    const s = PB.state;
    if (!views.length || s?.gameType !== 'storm' || !W.lv || !ready) return;
    const dt = Math.min(0.1, (ms - (lastMs || ms)) / 1000);
    lastMs = ms;
    if (W.dirty.size) {
      for (const gx of W.dirty) paintCols(gx - 1, gx + 1);
      W.dirty.clear();
    }
    const rt = off == null ? 0 : (performance.now() - off) / 1000 - DELAY;
    const st = sample(rt);
    for (const p of parts) {
      if (!p.on) continue;
      p.life -= dt;
      if (p.life <= 0) { p.on = false; continue; }
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    flash = Math.max(0, flash - dt * 4);
    shake = Math.max(0, shake - dt * 2.5);
    if (st) for (const v of views) drawView(v, st, ms / 1000, dt);
    if (hudDirty) updateHud();
    frame = requestAnimationFrame(draw);
  }

  function drawView(v, st, t, dt) {
    const s = PB.state;
    const g = s.game;
    const x = v.x;
    const lv = W.lv;
    const vwT = v.vw / TILE;
    // The camera: the middle of the team (or, on a phone with no TV, your own hero).
    let lo = Infinity;
    let hi = -Infinity;
    const mine = v.mine ? st.h[g.me] : null;
    if (mine && !(mine[2] & 16)) { lo = hi = mine[0]; }
    else for (const h of st.h) if (!(h[2] & 16)) { lo = Math.min(lo, h[0]); hi = Math.max(hi, h[0]); }
    if (lo === Infinity) { lo = hi = cam.x > 0 ? cam.x : lv.start.x; }
    const want = Math.min(Math.max((lo + hi) / 2, vwT / 2), lv.w - vwT / 2);
    const c = v.mine ? (v.cx ??= want) : cam.x;
    const nc = c < 0 ? want : c + (want - c) * Math.min(1, dt * 6);
    if (v.mine) v.cx = nc; else cam.x = nc;
    const sk = shake > 0 ? Math.round((Math.random() - 0.5) * 6 * shake) : 0;
    const sx = Math.round(nc * TILE - v.vw / 2) + sk;
    const sy = shake > 0 ? Math.round((Math.random() - 0.5) * 4 * shake) : 0;
    x.setTransform(1, 0, 0, 1, 0, 0);
    SiegeArt.drawBackdrop(x, lv.zone, v.vw, VH, sx, t);
    x.setTransform(1, 0, 0, 1, -sx, sy);
    const c0 = Math.max(0, Math.floor(sx / TILE) - 1);
    const c1 = Math.min(lv.w - 1, Math.ceil((sx + v.vw) / TILE) + 1);
    // The level, then what moves in it.
    x.drawImage(W.canvas, c0 * TILE, 0, (c1 - c0 + 1) * TILE, VH, c0 * TILE, 0, (c1 - c0 + 1) * TILE, VH);
    for (let gx = c0; gx <= c1; gx++) {
      for (let gy = 0; gy < 14; gy++) {
        const tt = lv.tiles[gy * lv.w + gx];
        if (tt === 7 || tt === 8) SiegeArt.drawTile(x, lv.zone, tt, gx * TILE, gy * TILE, gx, gy, lv.at, t);
      }
    }
    for (const d of lv.decor) if (LIVE_DECOR.has(d.kind) && d.x >= c0 - 2 && d.x <= c1 + 2) SiegeArt.drawDecor(x, lv.zone, d, 0, 0, t);
    // Crumbling: dust trickling out and a shiver.
    for (const idx of W.crumble) {
      const gx = idx % lv.w;
      if (gx < c0 || gx > c1) continue;
      const gy = Math.floor(idx / lv.w);
      x.fillStyle = Math.floor(t * 20) % 2 ? 'rgba(20,14,26,0.35)' : 'rgba(255,240,200,0.12)';
      x.fillRect(gx * TILE, gy * TILE, TILE, TILE);
      if (Math.random() < 0.05) spark(gx * TILE + rand(2, 14), gy * TILE + 15, 0, 10, 0.6, 'rgba(190,175,150,0.7)', 1, 60);
    }
    // Falling blocks.
    for (const fb of st.fb) {
      if (fb[2] >= 16) drawExtraTile(x, lv.zone, fb[2], fb[0] * TILE, Math.round(fb.y * TILE), fb[0], 0);
      else SiegeArt.drawTile(x, lv.zone, fb[2], fb[0] * TILE, Math.round(fb.y * TILE), fb[0], 0, null, t);
    }
    // Pickups.
    for (const it of W.items) {
      const px = (it[2] / 100) * TILE;
      const py = (it[3] / 100) * TILE - 2 + Math.round(Math.sin(t * 4 + it[0]) * 1.5);
      if (px < sx - 16 || px > sx + v.vw + 16) continue;
      const hid = secretAt(Math.floor(it[2] / 100), Math.floor(it[3] / 100 - 0.1));
      if (hid && hid.sealed) continue;
      if (it[1]) { x.fillStyle = SiegeArt.K; x.fillRect(px - 4, py - 8, 8, 8); x.fillStyle = '#2b2433'; x.fillRect(px - 3, py - 7, 6, 6); x.fillStyle = '#6c7480'; x.fillRect(px - 2, py - 6, 2, 2); x.fillStyle = '#c8b898'; x.fillRect(px, py - 10, 1, 2); x.fillStyle = '#ffd23a'; x.fillRect(px, py - 11, 1, 1); }
      else { x.fillStyle = SiegeArt.K; x.fillRect(px - 4, py - 9, 8, 8); x.fillStyle = '#e9b43b'; x.fillRect(px - 3, py - 8, 6, 6); x.fillStyle = '#ffe6a0'; x.fillRect(px - 2, py - 7, 2, 2); }
    }
    // Fire.
    for (const idx of W.fire) {
      const gx = idx % lv.w;
      if (gx < c0 || gx > c1) continue;
      drawFlames(x, gx * TILE, Math.floor(idx / lv.w) * TILE, t, gx, 1);
    }
    for (const [fx, fy] of W.flames) if (fx >= c0 && fx <= c1) drawFlames(x, fx * TILE, fy * TILE + 6, t, fx, 0.6);
    // The boss.
    if (st.b && st.b[3] > 0 && g.boss) {
      const [bx, by, bf] = st.b;
      const hurt = bf & 4 && Math.floor(t * 20) % 2;
      if (hurt) x.globalAlpha = 0.6;
      SiegeArt.drawBoss(x, g.boss.k, bx * TILE, by * TILE, t, { facing: bf & 1 ? -1 : 1 });
      x.globalAlpha = 1;
      if (bf & 2) bang(x, bx * TILE, by * TILE - 52, t);
    }
    // Soldiers.
    for (const e of st.e) {
      const kind = KINDS[e[1]];
      const f = e[4];
      const px = e[2] * TILE;
      const py = e[3] * TILE;
      if (px < sx - 24 || px > sx + v.vw + 24) continue;
      const moving = Math.floor(t * 8 + e[0]) % 2 ? 'run1' : 'run2';
      SiegeArt.drawEnemy(x, kind, px, py, { facing: f & 1 ? -1 : 1, pose: f & 8 ? 'jump' : moving, t: t + e[0], flash: !!(f & 4 && Math.floor(t * 20) % 2), ...(f & 2 ? { angle: -0.9 } : {}) });
      if (f & 2) bang(x, px, py - 26, t);
    }
    // Heroes.
    for (let i = 0; i < st.h.length; i++) {
      const h = st.h[i];
      const meta = g.heroIds[i];
      if (!meta) continue;
      const f = h[2];
      const px = h[0] * TILE;
      const py = h[1] * TILE;
      const def = heroDef(meta[0], meta[1], meta[2]);
      if (f & 16) {
        // Down: a ghost, waiting to come back (or for a life).
        x.globalAlpha = 0.3;
        SiegeArt.drawFigure(x, def, px, py, { pose: 'block', facing: f & 1 ? -1 : 1, weapon: null });
        x.globalAlpha = 1;
        continue;
      }
      const sw = h[3] & 15;
      const dir = h[3] >> 4;
      const pose = f & 8 ? 'block' : f & 4 ? (Math.floor(t * 6) % 2 ? 'jump' : 'idle') : !(f & 2) ? 'jump' : f & 128 ? (Math.floor(t * 10) % 2 ? 'run1' : 'run2') : 'idle';
      let angle;
      if (sw) angle = dir === 1 ? -0.4 + sw * 0.15 : dir === 2 ? 2.2 + sw * 0.2 : -0.8 + sw * 0.75;
      else if (f & 8) angle = 0;
      SiegeArt.drawFigure(x, def, px, py, { pose, facing: f & 1 ? -1 : 1, angle, flash: !!(f & 32 && Math.floor(t * 12) % 2) });
      // Whose hero: a marker in their colour.
      x.fillStyle = PB.look(meta[0]).color;
      x.fillRect(Math.round(px) - 2, Math.round(py) - 27, 5, 2);
      x.fillRect(Math.round(px) - 1, Math.round(py) - 25, 3, 1);
      x.fillRect(Math.round(px), Math.round(py) - 24, 1, 1);
    }
    // Shots.
    for (const p of st.p) drawShot(x, SHOTS[p[0]], (p[1] / 100) * TILE, (p[2] / 100) * TILE, t);
    // Particles.
    for (const p of parts) {
      if (!p.on || p.x < sx - 8 || p.x > sx + v.vw + 8) continue;
      x.globalAlpha = Math.min(1, (p.life / p.max) * 1.5);
      x.fillStyle = p.c;
      x.fillRect(Math.round(p.x), Math.round(p.y), p.s, p.s);
    }
    x.globalAlpha = 1;
    x.setTransform(1, 0, 0, 1, 0, 0);
    if (flash > 0) { x.fillStyle = `rgba(255,236,190,${(flash * 0.55).toFixed(3)})`; x.fillRect(0, 0, v.vw, VH); }
  }

  function bang(x, px, py, t) {
    if (Math.floor(t * 8) % 2) return;
    x.fillStyle = '#1b1424'; x.fillRect(Math.round(px) - 2, Math.round(py) - 1, 5, 9);
    x.fillStyle = '#ffd23a'; x.fillRect(Math.round(px) - 1, Math.round(py), 3, 5); x.fillRect(Math.round(px) - 1, Math.round(py) + 6, 3, 1);
  }
  function drawFlames(x, px, py, t, gx, k) {
    for (let i = 0; i < 4; i++) {
      const fl = Math.sin(t * 13 + gx * 3 + i * 1.9);
      const h = Math.round((7 + fl * 3) * k);
      const fx = px + 1 + i * 4;
      x.fillStyle = '#d9412e'; x.fillRect(fx, py + 14 - h, 3, h);
      x.fillStyle = '#ff8a2a'; x.fillRect(fx, py + 15 - h * 0.7, 3, h * 0.6);
      x.fillStyle = '#ffd23a'; x.fillRect(fx + 1, py + 15 - h * 0.4, 1, h * 0.35);
    }
    x.fillStyle = 'rgba(255,150,60,0.12)';
    x.fillRect(px - 4, py - 6, 24, 24);
    if (Math.random() < 0.08) spark(px + rand(2, 14), py + 2, rand(-5, 5), -25, 1, 'rgba(70,62,70,0.45)', 3, -8);
  }
  function drawShot(x, k, px, py, t) {
    const X = Math.round(px);
    const Y = Math.round(py);
    const r = (a, b, w, h, c) => { x.fillStyle = c; x.fillRect(X + a, Y + b, w, h); };
    if (k === 'arrow') { r(-5, 0, 10, 1, '#8a5a32'); r(4, -1, 2, 3, '#c9d1d9'); r(-6, -1, 2, 3, '#eef2f6'); }
    else if (k === 'bolt') { r(-4, 0, 8, 2, '#40454e'); r(3, -1, 2, 4, '#c9d1d9'); }
    else if (k === 'pot') { r(-3, -3, 6, 6, '#1b1424'); r(-2, -2, 4, 4, '#6c7480'); r(-1, -5, 2, 2, Math.floor(t * 10) % 2 ? '#ffd23a' : '#ff8a2a'); }
    else if (k === 'orb') { x.fillStyle = 'rgba(176,108,255,0.3)'; x.fillRect(X - 6, Y - 6, 12, 12); r(-3, -3, 6, 6, '#b06cff'); r(-1, -1, 2, 2, '#ffe6ff'); }
    else if (k === 'fireball' || k === 'dagger') { x.fillStyle = 'rgba(255,140,40,0.3)'; x.fillRect(X - 5, Y - 5, 10, 10); r(-3, -3, 6, 6, '#ff8a2a'); r(-1, -2, 3, 3, '#ffd23a'); if (k === 'dagger') r(-5, 0, 10, 1, '#eef2f6'); }
    else if (k === 'bomb') { r(-4, -4, 8, 8, '#1b1424'); r(-3, -3, 6, 6, '#2b2433'); r(-2, -2, 2, 2, '#6c7480'); r(0, -6, 1, 2, '#c8b898'); r(0, -7, 1, 1, Math.floor(t * 16) % 2 ? '#ffd23a' : '#ff5a2a'); }
  }

  // ---------- The strip on the TV, the numbers on a phone ----------
  let hudDirty = true;
  let hudKey = '';
  const heartsOf = (n) => SiegeArt?.HEROES[n]?.hearts || 3;
  function updateHud() {
    hudDirty = false;
    const s = PB.state;
    const g = s?.game;
    if (!g || !W.lv) return;
    const last = snaps[snaps.length - 1];
    const hs = last ? last.h : [];
    const boss = last?.b;
    const key = JSON.stringify([W.lives, W.scores, hs.map((h) => [h[4], h[5], h[2] & 80]), boss && boss[2] & 16 ? boss[3] : null]);
    if (key === hudKey) return;
    hudKey = key;
    const strip = document.getElementById('st-strip');
    if (strip) {
      strip.innerHTML = `<span class="st-lives">❤️ ×${W.lives}</span>${g.heroIds.map(([id, n], i) => {
        const h = hs[i] || [0, 0, 0, 0, 0, 0];
        const max = heartsOf(n);
        return `<span class="st-who ${h[2] & 16 ? 'down' : ''}" style="--pc:${esc(PB.look(id).color)}">${PB.avatar(id, 'sm')}<span class="st-name">${esc(PB.name(id))}</span><i>${'♥'.repeat(Math.max(0, h[4]))}<u>${'♥'.repeat(Math.max(0, max - h[4]))}</u></i><em>💣${h[5]}</em><b>${W.scores[id]?.points || 0}</b></span>`;
      }).join('')}`;
    }
    const bar = document.getElementById('st-boss');
    if (bar && g.boss) {
      const on = boss && boss[2] & 16 && boss[3] > 0;
      bar.hidden = !on;
      if (on) bar.querySelector('i').style.width = `${Math.max(0, (boss[3] / g.boss.max) * 100).toFixed(1)}%`;
    }
    const mine = document.getElementById('st-me');
    if (mine && g.me >= 0) {
      const h = hs[g.me] || [0, 0, 0, 0, 0, 0];
      const n = g.heroIds[g.me][1];
      mine.innerHTML = `<b>${esc(SiegeArt.HEROES[n].name)}</b> <span class="st-hearts">${'♥'.repeat(Math.max(0, h[4]))}<u>${'♥'.repeat(Math.max(0, heartsOf(n) - h[4]))}</u></span> 💣${h[5]} · ⭐${W.scores[s.me]?.points || 0} · ❤️×${W.lives}${h[2] & 16 ? (h[2] & 64 ? ' · <em>Out of lives: free a prisoner!</em>' : ' · <em>Back in a moment…</em>') : ''}`;
    }
  }

  // ---------- The gamepad ----------
  const held = { pad: 0, jump: 0, attack: 0, bomb: 0, keys: 0 };
  let sent = 0;
  function bits() { return held.pad | held.jump | held.attack | held.bomb | held.keys; }
  function sendPad() {
    const b = bits();
    if (b === sent) return;
    if ((b & PAD.attack) && !(sent & PAD.attack)) navigator.vibrate?.(15);
    sent = b;
    PB.act('pad', { b });
  }
  // (A finger that slides off a button still holds it, till it lifts.)
  const capture = (el, id) => { try { el.setPointerCapture(id); } catch {} };
  function bindPad() {
    const dpad = document.getElementById('st-dpad');
    if (dpad) {
      let id = null;
      const at = (e) => {
        const r = dpad.getBoundingClientRect();
        const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
        const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
        let b = 0;
        if (dx < -0.3) b |= PAD.left;
        if (dx > 0.3) b |= PAD.right;
        if (dy < -0.45) b |= PAD.up;
        if (dy > 0.45) b |= PAD.down;
        held.pad = b;
        dpad.dataset.dir = b;
        sendPad();
      };
      dpad.onpointerdown = (e) => { e.preventDefault(); id = e.pointerId; capture(dpad, id); at(e); };
      dpad.onpointermove = (e) => { if (e.pointerId === id) at(e); };
      const end = (e) => { if (e.pointerId !== id) return; id = null; held.pad = 0; dpad.dataset.dir = 0; sendPad(); };
      dpad.onpointerup = end;
      dpad.onpointercancel = end;
    }
    for (const what of ['jump', 'attack', 'bomb']) {
      const b = document.getElementById(`st-${what}`);
      if (!b) continue;
      b.onpointerdown = (e) => { e.preventDefault(); capture(b, e.pointerId); held[what] = PAD[what]; b.classList.add('on'); sendPad(); };
      const up = () => { held[what] = 0; b.classList.remove('on'); sendPad(); };
      b.onpointerup = up;
      b.onpointercancel = up;
      b.oncontextmenu = (e) => e.preventDefault();
    }
  }
  // A keyboard works too: arrows or WASD, Space or K to jump, J to attack, L to throw a bomb.
  const KEYS = { ArrowLeft: PAD.left, a: PAD.left, ArrowRight: PAD.right, d: PAD.right, ArrowUp: PAD.up, w: PAD.up, ArrowDown: PAD.down, s: PAD.down, ' ': PAD.jump, k: PAD.jump, j: PAD.attack, l: PAD.bomb };
  const playing = () => !PB.isTV && PB.state?.gameType === 'storm' && PB.state.phase === 'play';
  document.addEventListener('keydown', (e) => {
    const b = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!b || !playing() || e.target.closest?.('input, textarea')) return;
    e.preventDefault();
    held.keys |= b;
    sendPad();
  });
  document.addEventListener('keyup', (e) => {
    const b = KEYS[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!b) return;
    held.keys &= ~b;
    if (playing()) sendPad();
  });

  // ---------- Screens ----------
  const portraits = new Map();
  function portrait(n, id) {
    const key = `${n}:${id || ''}`;
    if (!portraits.has(key)) {
      const cv = SiegeArt.canvas(28, 28);
      const x = cv.getContext('2d');
      SiegeArt.drawFigure(x, id ? heroDef(id, n, 1) : SiegeArt.HEROES[n], 14, 26, { pose: 'idle' });
      portraits.set(key, cv.toDataURL());
    }
    return `<img class="st-portrait" src="${portraits.get(key)}" alt="">`;
  }
  function pickScreen(s) {
    const g = s.game;
    const mine = g.picks[s.me];
    const who = (n) => g.order.filter((id) => g.picks[id] === n);
    return `<div class="card st-pick">
      <h2>🏰 Storm the Keep</h2>
      <p class="muted">Pick your hero. Four levels, four bosses: fight, dig and blast your way to the king.</p>
      <div class="st-heroes">${SiegeArt.HEROES.map((h, n) => `
        <${PB.isTV ? 'div' : 'button'} class="st-hero ${mine === n && !PB.isTV ? 'selected' : ''}" ${PB.isTV ? '' : `data-act="pick" data-hero="${n}"`}>
          ${portrait(n)}<b>${esc(h.name)}</b><small>${esc(h.role)} · ${esc(SiegeArt.WEAPONS.find((w) => w.id === h.weapon).name)} · ${'♥'.repeat(h.hearts)}</small>
          <small class="muted">${esc(h.perk)}</small>
          <span class="st-pickers">${who(n).map((id) => PB.avatar(id, 'sm')).join('')}</span>
        </${PB.isTV ? 'div' : 'button'}>`).join('')}</div>
      ${PB.isTV ? '' : s.isHost ? '<button data-act="start">⚔️ Storm the keep!</button>' : `<p class="center muted">${esc(PB.name(s.hostId))} starts when everyone's picked…</p>`}
      <p class="muted st-how">📱 Hold your phone sideways: move on the left, Jump and Attack on the right. Hold down to block, down + attack to dig, 💣 to throw a bomb.</p>
    </div>`;
  }
  function scoreTable(s) {
    const g = s.game;
    const rows = g.order.filter((id) => g.scores[id]).sort((a, b) => g.scores[b].points - g.scores[a].points);
    return `<table class="st-scores"><tr><th></th><th>⭐</th><th>⚔️</th><th>👑</th><th>🗝️</th><th>💰</th></tr>${rows.map((id, i) => {
      const sc = g.scores[id];
      return `<tr class="${i === 0 ? 'top' : ''}"><td class="st-who-cell">${PB.avatar(id, 'sm')} ${esc(PB.name(id))}</td><td><b>${sc.points}</b></td><td>${sc.kills}</td><td>${sc.bosses}</td><td>${sc.freed}</td><td>${sc.gold || 0}</td></tr>`;
    }).join('')}</table><p class="muted st-key">⭐ points · ⚔️ soldiers · 👑 bosses · 🗝️ prisoners freed · 💰 treasure</p>`;
  }
  function overlayCard(s) {
    const g = s.game;
    if (s.phase === 'clear') {
      return `<div class="card st-over"><h2>🏆 Level ${g.zone + 1} cleared!</h2><p>${esc(g.boss?.name || 'The boss')} is beaten${g.result?.by ? ` by ${esc(PB.name(g.result.by))}` : ''}. On to ${esc(SiegeArt.ZONES[g.zone + 1].name)}…</p>${scoreTable(s)}
        ${!PB.isTV && s.isHost ? '<button data-act="next">➡️ Next level</button>' : ''}</div>`;
    }
    if (s.phase === 'lost') {
      return `<div class="card st-over"><h2>💀 Game over</h2><p>The heroes fell in ${esc(g.zoneName)}.</p>${scoreTable(s)}
        ${PB.isTV ? '' : s.isHost ? '<button data-act="retry">🔁 Try again from this level</button>' : `<p class="center muted">${esc(PB.name(s.hostId))} can try again from this level.</p>`}</div>`;
    }
    if (s.phase === 'over') {
      return `<div class="card st-over win"><h2>👑 The keep is taken!</h2><p>The Usurper King is beaten. Long live the heroes!</p>${scoreTable(s)}</div>`;
    }
    return '';
  }
  // The TV: the castle, edge to edge.
  function tvScreen(s) {
    const g = s.game;
    if (s.phase === 'pick') return pickScreen(s);
    const intro = s.phase === 'play' ? `<div class="st-banner" key="${g.levelNo}"><small>Level ${g.zone + 1}</small>${esc(g.zoneName)}</div>` : '';
    return `<div class="st-stage tv">
      <canvas class="st-canvas"></canvas>
      <div class="st-top"><span class="st-level">⚔️ ${g.zone + 1}/4 · ${esc(g.zoneName)}</span>
        ${g.boss ? `<div class="st-boss" id="st-boss" hidden><span>${esc(g.boss.name)}</span><div><i></i></div></div>` : ''}</div>
      <div class="st-strip" id="st-strip"></div>
      ${intro}
      ${overlayCard(s)}
    </div>`;
  }
  // A phone: the gamepad (the game behind it without a TV).
  function padScreen(s) {
    const g = s.game;
    const withView = !s.tv;
    return `<div class="st-pad ${withView ? 'view' : ''}">
      ${withView ? '<div class="st-view"><canvas class="st-canvas" data-mine="1"></canvas></div>' : `<div class="st-me-big">${g.me >= 0 ? portrait(g.heroIds[g.me][1], g.heroIds[g.me][2] ? s.me : null) : ''}<p>📺 Watch the TV!</p></div>`}
      <div class="st-hud"><span class="st-lvl">${g.zone + 1}/4 ${esc(g.zoneName)}</span><span id="st-me"></span></div>
      <div class="st-exit">${PB.endButton('end-mini')}</div>
      <div class="st-dpad" id="st-dpad" data-dir="0"><span class="u">▲</span><span class="l">◀</span><span class="r">▶</span><span class="d">▼</span></div>
      <div class="st-btns"><button id="st-bomb" class="st-b bomb">💣</button><button id="st-attack" class="st-b attack">⚔️</button><button id="st-jump" class="st-b jump">⤒<small>Jump</small></button></div>
      ${s.phase !== 'play' ? `<div class="st-pad-over">${overlayCard(s)}</div>` : ''}
    </div>`;
  }

  let lastKey = '';
  function keyOf(s) {
    const g = s.game;
    return JSON.stringify([s.phase, g.levelNo, PB.isTV, s.tv, ready, s.phase === 'pick' ? [g.picks, g.order, s.players.map((p) => [p.id, p.name, p.avatar, p.color])] : g.heroIds, s.phase === 'play' ? '' : g.scores, PB.landscape()]);
  }

  PB.register('storm', {
    reset() {
      W.levelNo = -1;
      W.lv = null;
      snaps.length = 0;
      off = null;
      lastKey = '';
      hudKey = '';
      held.pad = held.jump = held.attack = held.bomb = held.keys = 0;
      sent = 0;
    },
    get fullscreen() {
      const s = PB.state;
      return !PB.isTV && ready && s?.phase !== 'pick' && s?.phase !== 'over';
    },
    tvTable: false,
    sounds(prev, s) {
      if (s.phase === 'clear' && prev.phase === 'play') return ['bell'];
      if (s.phase === 'play' && prev.phase !== 'play') return ['go'];
      return [];
    },
    render(s) {
      if (!ready) { loadDeps(); return '<p class="center muted">Raising the drawbridge…</p>'; }
      const g = s.game;
      if (g.levelNo && g.levelNo !== W.levelNo) buildLevel(g);
      const key = keyOf(s);
      if (key === lastKey && document.querySelector('.st-stage, .st-pad, .st-pick')) { hudDirty = true; return null; }
      lastKey = key;
      hudKey = '';
      hudDirty = true;
      if (PB.isTV) return tvScreen(s);
      if (s.phase === 'pick') return pickScreen(s);
      if (s.phase === 'over') return `${overlayCard(s)}`;
      return padScreen(s);
    },
    tv(s) {
      return this.render(s);
    },
    afterRender(s) {
      if (s.phase !== 'play') { held.pad = held.jump = held.attack = held.bomb = 0; sent = 0; }
      bindPad();
      requestAnimationFrame(attachViews);
      // (The level's name comes up for a moment.)
      const b = document.querySelector('.st-banner');
      if (b) setTimeout(() => b.classList.add('out'), 2600);
    },
    onStorm(d) {
      if (!ready || !W.lv) return;
      arrive(d);
      if (!frame) kick();
    },
  });
  window.addEventListener('resize', () => { if (views.length) attachViews(); });
})();
