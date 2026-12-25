// Screens for Sleigh Race. Server logic: games/sleighRace.js
// A tap-to-fly obstacle course over the snowy village at night, drawn on a canvas: the sky (stars,
// the moon), far hills, the rooftops scrolling past below, and the obstacles (chimneys and houses
// rising, icicles and storm clouds hanging). A flier's phone runs their own sleigh's flying here
// (tap anywhere to lift; gravity pulls it down), checks for crashes against the course the server
// sent, and sends its height a few times a second and a crash when it hits something. Everyone
// else's sleigh is drawn from the heights the server relays (the 'cars' signal), a moment behind
// so they move smoothly. How far along the course everyone is depends only on the time since the
// start (distanceAt, the server's), so all the sleighs flying are side by side. The TV is the
// spectator's view: every sleigh, who's out, how far, and how fast it's getting.
// Points only (a (Not) Bool game): between rounds the screens show everyone's places and the
// championship, and the TV's sidebar shows the championship (tvBoard).
(() => {
  const { esc, name } = PB;

  // ---------- Art ----------
  // A reindeer, side on and facing right, flying (its legs gallop while racing), drawn round
  // (0, 0) about 26 units long. Flat colour, no outlines; antlers and a collar of bells.
  const COATS = {
    brown: ['#8a5a34', '#c9a27a'], tan: ['#b07c4a', '#e3c79c'], dark: ['#5e3c22', '#a88462'], grey: ['#8d8379', '#d4cbc0'],
  };
  const LEGS = [[-6, 'b far'], [5, 'f far'], [-8, 'b'], [3.5, 'f']];
  function reindeerSvg(coat, glow) {
    const [c, pale] = COATS[coat] || COATS.brown;
    const dark = '#3a2616';
    const leg = ([x, cls]) => `<g transform="translate(${x} 2)"><g class="sr-leg ${cls}"><path d="M -1.4 0 L 1.4 0 L 0.9 4.5 L 0.7 8 L -0.7 8 L -0.9 4.5 Z" fill="${cls.includes('far') ? dark : c}"/><rect x="-0.9" y="7.6" width="1.9" height="1.3" rx="0.4" fill="#2a1c12"/></g></g>`;
    return `
      ${LEGS.slice(0, 2).map(leg).join('')}
      <path d="M -8.6 -2.6 Q -11.6 -4.4 -11 -1.2 Q -10 0 -8.4 -0.6 Z" fill="${pale}"/>
      <ellipse cx="0" cy="0" rx="9" ry="4.3" fill="${c}"/>
      <path d="M -6 2.6 Q 0 4.8 6 2.6 Q 0 3.6 -6 2.6 Z" fill="${pale}"/>
      <path d="M 4.6 -2.2 Q 6.6 -7 9.6 -9.6 L 12.8 -8.4 Q 10 -4.6 8.8 1.4 Z" fill="${c}"/>
      <path d="M 6.6 -1 Q 8.2 -5 10.4 -7.4 L 11.4 -6.6 Q 9.6 -3.6 8.8 1.2 Z" fill="${pale}" opacity="0.8"/>
      <path d="M 9.2 -10 Q 12 -11 15.6 -8 Q 16.6 -7 15.6 -6.4 Q 14.2 -6 12.2 -7 L 10.6 -7.6 Z" fill="${c}"/>
      <path d="M 10.2 -10 L 9.4 -12 L 11.4 -10.4 Z" fill="${c}"/>
      <path d="M 10.8 -10.6 Q 9.6 -14 6.6 -15.4 M 9.4 -13.4 L 9.2 -16.4 M 11.6 -10.6 Q 13 -14 11.6 -17.2 M 12.4 -13.6 L 14.8 -15.2 M 7.8 -14.8 L 6.4 -17" fill="none" stroke="#e2cfa8" stroke-width="0.9" stroke-linecap="round"/>
      <circle cx="12.6" cy="-8.6" r="0.55" fill="#1a1008"/>
      ${glow ? '<circle class="sr-nose-glow" cx="15.9" cy="-6.9" r="3.2" fill="#ff5a4a" opacity="0.35"/><circle cx="15.9" cy="-6.9" r="1.15" fill="#ff3b30"/>' : `<circle cx="15.9" cy="-6.9" r="0.8" fill="#2a1a12"/>`}
      <path d="M 6.2 -3.6 Q 8.6 -2.4 10 -4.6" fill="none" stroke="#b8202c" stroke-width="1.3" stroke-linecap="round"/>
      <circle cx="8.2" cy="-2.9" r="0.75" fill="#f4c95d"/>
      ${LEGS.slice(2).map(leg).join('')}`;
  }

  // A sleigh in its colour with two reindeer ahead of it, its rider a faceless flat silhouette in
  // a bobble hat, presents piled behind. (0, 0) is the sleigh itself: where presents drop from.
  const SIL = '#0c0e1a';
  function sleighSvg(s) {
    const c = s.color;
    const gold = '#f1c75b';
    return `
      <g transform="translate(51 -3)">${reindeerSvg(s.coat === 'tan' ? 'brown' : 'tan', s.glow)}</g>
      <path d="M 17 -1 L 41 -3 M 16 -3 L 57 -8.5" stroke="#e8d7a8" stroke-width="0.55" fill="none"/>
      <g transform="translate(31 -1)">${reindeerSvg(s.coat, false)}</g>
      <rect x="-12" y="-9.5" width="5" height="5" rx="0.6" fill="#2f9e5b"/><path d="M -9.5 -9.5 V -4.5" stroke="#f4e3a4" stroke-width="0.8"/>
      <rect x="-9" y="-12" width="4.4" height="4" rx="0.6" fill="#e8b84a"/><path d="M -6.8 -12 V -8" stroke="#c0392b" stroke-width="0.8"/>
      <rect x="-14.5" y="-7.4" width="4" height="3.8" rx="0.6" fill="#d8343f"/>
      <path d="M -3.6 -2 Q -4 -11.4 0 -11.6 Q 3.4 -11.4 4 -6.6 L 4.2 -2 Z" fill="${SIL}"/>
      <path d="M 2 -8.8 Q 6 -8 10 -5.4" stroke="${SIL}" stroke-width="2" stroke-linecap="round" fill="none"/>
      <path d="M 10 -5.4 L 30 -6.6 M 10 -5.4 L 49 -11.6" stroke="#e8d7a8" stroke-width="0.4" fill="none" opacity="0.8"/>
      <circle cx="0.4" cy="-14.4" r="3" fill="${SIL}"/>
      <path d="M -2.8 -15 Q -2.4 -19.6 1.4 -19 Q 3.8 -18.2 3.4 -15.2 Z" fill="${c}"/><circle cx="-2" cy="-19.4" r="1.2" fill="#f4f4f4"/>
      <path d="M -16.4 -12.6 Q -12.2 -14.6 -11.2 -10 L -10.4 -2.2 L 10.4 -2.2 Q 14.4 -2.2 16.4 -6.6 Q 18.6 -2.4 15.4 1.8 Q 12.4 5 8 5 L -12 5 Q -16.2 5 -16.2 0 Z" fill="${c}"/>
      <path d="M -15.6 0.6 L 14.6 0.6" stroke="${gold}" stroke-width="1.1"/>
      <path d="M -16.4 -12.6 Q -14.4 -14.2 -12.6 -13.2" stroke="${gold}" stroke-width="1" fill="none"/>
      <path d="M -9 5 V 8.4 M 7 5 V 8.4" stroke="${gold}" stroke-width="1.1"/>
      <path d="M -15 8.4 L 14 8.4 Q 20 8.4 20.4 3.6 Q 20.4 0.8 17.6 1.6" stroke="${gold}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`;
  }


  // ---------- The course (the same rules as the server's) ----------
  const P = () => PB.state.game.physics;
  function distanceAt(t, ph = P()) {
    if (t <= 0) return 0;
    return t < ph.T_TOP ? (ph.V0 / ph.ACCEL) * (Math.exp(ph.ACCEL * t) - 1) : ph.X_TOP + (t - ph.T_TOP) * ph.VMAX;
  }
  const speedAt = (x, ph = P()) => Math.min(ph.VMAX, ph.V0 + ph.ACCEL * x);
  function crashed(obs, x, y, ph = P()) {
    if (y - ph.HIT.h < 0 || y + ph.HIT.h > ph.GROUND) return true;
    for (const [ox, top, gap] of obs) {
      if (ox > x + ph.HIT.w) break;
      if (ox + ph.WIDTH < x - ph.HIT.w) continue;
      if (y - ph.HIT.h < top || y + ph.HIT.h > top + gap) return true;
    }
    return false;
  }
  const metres = (x) => `${Math.round(x * 10)} m`;
  const plain = (id) => PB.state.players?.find((p) => p.id === id)?.name ?? name(id);
  const who = (id) => esc(plain(id));
  const colorOf = (id) => PB.look(id).color;

  // A sleigh drawing in a player's colour, as an image for the canvas (made once a colour).
  const SPRITE_BOX = [-18, -21, 88, 32]; // the drawing's viewBox
  const sprites = {};
  function sprite(color) {
    if (sprites[color]) return sprites[color];
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${SPRITE_BOX.join(' ')}" width="352" height="128">${sleighSvg({ color, coat: 'brown', glow: true })}</svg>`)}`;
    sprites[color] = img;
    return img;
  }
  const chip = (id) => `<span class="sl-chip"><svg viewBox="${SPRITE_BOX.join(' ')}">${sleighSvg({ color: colorOf(id), coat: 'brown', glow: true })}</svg></span>`;

  // ---------- Everyone else's heights (relayed by the server) ----------
  const DELAY = 140; // drawn this far behind, to move smoothly between updates
  const remote = { round: null, samples: {}, crashAt: {} }; // id -> [{ at, y }], id -> when we saw them crash
  function heard(d) {
    if (remote.round !== d.sleighs) { remote.round = d.sleighs; remote.samples = {}; remote.crashAt = {}; }
    const at = performance.now();
    for (const [id, y] of Object.entries(d.y || {})) {
      const list = (remote.samples[id] ||= []);
      list.push({ at, y });
      if (list.length > 30) list.shift();
    }
    for (const id of Object.keys(d.crash || {})) remote.crashAt[id] ??= at;
  }
  function remoteY(id, fallback) {
    const list = remote.samples[id];
    if (!list?.length) return fallback;
    const t = performance.now() - DELAY;
    for (let i = list.length - 1; i > 0; i--) {
      const a = list[i - 1];
      const b = list[i];
      if (a.at <= t) return t >= b.at ? b.y : a.y + ((b.y - a.y) * (t - a.at)) / Math.max(1, b.at - a.at);
    }
    return list[0].y;
  }

  // ---------- This phone's flight ----------
  const STEP = 1 / 60;
  const SEND_MS = 100;
  const me = { key: null, y: 0, vy: 0, t: 0, alive: false, flap: false, crashX: null, crashAt: 0, sent: 0, tilt: 0 };
  const flightKey = (s) => `${s.game.round}:${s.game.startAt}`;
  const flying = (s) => !PB.isTV && (s.phase === 'countdown' || s.phase === 'flying') && s.game.fliers.includes(s.me) && (s.game.mode !== 'turns' || s.game.flier === s.me);
  function resetFlight(s) {
    Object.assign(me, { key: flightKey(s), y: s.game.physics.START_Y, vy: 0, t: 0, alive: true, flap: false, crashX: null, crashAt: 0, sent: 0, tilt: 0 });
  }
  function flap() {
    if (!me.alive) return;
    me.flap = true;
    navigator.vibrate?.(5);
  }
  // Moves this phone's sleigh on to time `t` (seconds since the start), a fixed step at a time.
  function fly(s, t) {
    const g = s.game;
    const ph = g.physics;
    if (!me.alive) return;
    if (t <= 0) { me.y = ph.START_Y + Math.sin(performance.now() / 300) * 0.01; return; }
    if (me.t === 0) me.vy = ph.FLAP * 0.6; // a little lift as they go
    while (me.t + STEP <= t) {
      me.t += STEP;
      if (me.flap) { me.vy = ph.FLAP; me.flap = false; }
      me.vy = Math.min(ph.MAX_FALL, me.vy + ph.GRAVITY * STEP);
      me.y += me.vy * STEP;
      const x = distanceAt(me.t, ph);
      if (crashed(g.obstacles, x, me.y, ph)) {
        me.alive = false;
        me.crashX = x;
        me.crashAt = performance.now();
        navigator.vibrate?.([80, 40, 80]);
        PB.act('crash', { x: Math.round(x * 1000) / 1000 });
        return;
      }
    }
    me.tilt += (Math.max(-0.5, Math.min(0.6, me.vy * 0.5)) - me.tilt) * 0.3;
    const now = performance.now();
    if (now - me.sent >= SEND_MS) {
      me.sent = now;
      PB.act('fly', { y: Math.round(me.y * 1000) / 1000, x: Math.round(distanceAt(me.t, ph) * 1000) / 1000 });
    }
  }

  // ---------- Drawing ----------
  function hash(n) {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  }
  const STARS = Array.from({ length: 90 }, (_, i) => [hash(i), hash(i + 500) * 0.85, 0.4 + hash(i + 900) * 1.2]);

  // The view: the world is 1 high; on a tall phone it's a band across the middle (sky above it,
  // the village below), so there's always a fair way ahead to see.
  function frameOf(c) {
    const W = c.width;
    const H = c.height;
    const unit = Math.min(H * 0.94, W / 0.82);
    const top = Math.max(0, (H - unit) / 2 - unit * 0.04);
    return { W, H, unit, top, ahead: 0.24 }; // the flying sleighs sit 24% of the way across
  }

  function draw(c, s, t) {
    const g = s.game;
    const ph = g.physics;
    const cx = c.getContext('2d');
    const f = frameOf(c);
    const { W, H, unit, top } = f;
    const x = distanceAt(t, ph);
    const cam = x - (W / unit) * f.ahead;
    const X = (wx) => (wx - cam) * unit;
    const Y = (wy) => top + wy * unit;
    // The sky.
    const sky = cx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#060a22');
    sky.addColorStop(0.6, '#1a2150');
    sky.addColorStop(1, '#3b3570');
    cx.fillStyle = sky;
    cx.fillRect(0, 0, W, H);
    const tw = performance.now() / 1000;
    cx.fillStyle = '#fff';
    for (const [sx, sy, r] of STARS) {
      cx.globalAlpha = 0.5 + 0.4 * Math.sin(tw * 2 + sx * 40);
      cx.beginPath();
      cx.arc(((sx * W * 1.2 - cam * unit * 0.03) % (W * 1.2) + W * 1.2) % (W * 1.2), sy * H, r * (unit / 500), 0, 7);
      cx.fill();
    }
    cx.globalAlpha = 1;
    const mx = W * 0.8 - cam * unit * 0.01;
    cx.fillStyle = 'rgba(255,246,216,0.18)';
    cx.beginPath(); cx.arc(mx, Y(0.12), unit * 0.09, 0, 7); cx.fill();
    cx.fillStyle = '#fbf4dc';
    cx.beginPath(); cx.arc(mx, Y(0.12), unit * 0.045, 0, 7); cx.fill();
    // Far hills, slower.
    cx.fillStyle = '#2a3866';
    cx.beginPath();
    cx.moveTo(0, H);
    for (let px = 0; px <= W + 20; px += 20) {
      const wx = cam * 0.3 + px / unit;
      cx.lineTo(px, Y(0.72 + Math.sin(wx * 4) * 0.04 + Math.sin(wx * 11) * 0.015));
    }
    cx.lineTo(W, H);
    cx.fill();
    // The storm ceiling: above the top of the sky is out of bounds, a bank of dark cloud.
    const bank = (color, dy, r, speed) => {
      cx.fillStyle = color;
      cx.fillRect(0, 0, W, Y(0) - dy - r * 0.4);
      for (let px = -((cam * unit * speed) % (r * 1.7)); px < W + r * 2; px += r * 1.7) {
        cx.beginPath();
        cx.arc(px, Y(0) - dy - r * 0.4, r, 0, 7);
        cx.fill();
      }
    };
    bank('#3a3f66', 0, unit * 0.03, 0.9);
    bank('#2a2e50', unit * 0.025, unit * 0.04, 0.6);
    // The village along the bottom: rooftops at the ground line, walls below.
    const slot = 0.22;
    for (let i = Math.floor(cam / slot) - 1; i * slot < cam + W / unit + slot; i++) {
      const hx = i * slot + hash(i) * 0.03;
      const w = slot * (0.7 + hash(i + 3) * 0.25);
      const roof = ph.GROUND + 0.012 + hash(i + 7) * 0.03;
      cx.fillStyle = ['#2b2340', '#34263f', '#263048', '#2f2b3a'][Math.floor(hash(i + 11) * 4)];
      cx.fillRect(X(hx), Y(roof), w * unit, H - Y(roof));
      cx.fillStyle = '#eef3fb';
      cx.beginPath();
      cx.moveTo(X(hx) - 3, Y(roof));
      cx.lineTo(X(hx + w / 2), Y(roof - 0.03));
      cx.lineTo(X(hx + w) + 3, Y(roof));
      cx.fill();
      cx.fillStyle = '#ffd27a';
      for (let k = 0; k < 3; k++) if (hash(i * 7 + k) > 0.4) cx.fillRect(X(hx + w * (0.15 + k * 0.28)), Y(roof + 0.04), unit * 0.03, unit * 0.035);
    }
    // The obstacles in view.
    for (const o of g.obstacles) {
      if (o[0] > cam + W / unit + 0.2) break;
      if (o[0] + ph.WIDTH < cam - 0.1) continue;
      obstacle(cx, o, X, Y, unit, ph, tw);
    }
    // Everyone's sleighs.
    const ids = g.mode === 'turns' ? [g.flier].filter(Boolean) : g.fliers;
    const mine = flying(s) ? s.me : null;
    const ghost = mine && me.alive; // (once this phone's out, it watches the rest properly)
    for (const id of ids) {
      if (id === mine) continue;
      const out = g.crash[id] != null;
      if (out) {
        const since = (performance.now() - (remote.crashAt[id] ?? performance.now())) / 1000;
        const y0 = remoteY(id, g.y[id] ?? ph.START_Y);
        tumble(cx, colorOf(id), X(g.crash[id]), Y(Math.min(1.2, y0 + 1.2 * since * since)), unit, since, ghost ? 0.35 : 0.8);
      } else {
        sleigh(cx, colorOf(id), X(x), Y(remoteY(id, g.y[id] ?? ph.START_Y)), unit, 0, ghost ? 0.45 : 1);
      }
      if (!ghost) label(cx, id, out ? X(g.crash[id]) : X(x), out ? null : Y(remoteY(id, g.y[id] ?? ph.START_Y)), unit);
    }
    if (mine) {
      if (me.alive) sleigh(cx, colorOf(mine), X(x), Y(me.y), unit, me.tilt, 1);
      else {
        const since = (performance.now() - me.crashAt) / 1000;
        tumble(cx, colorOf(mine), X(me.crashX), Y(Math.min(1.2, me.y + 1.2 * since * since)), unit, since, 1);
      }
    }
  }

  function obstacle(cx, [ox, top, gap, kind], X, Y, unit, ph, tw) {
    const x0 = X(ox);
    const w = ph.WIDTH * unit;
    const lo = Y(top + gap);
    const ground = Y(ph.GROUND + 0.05);
    if (kind & 2) {
      // A tall house: walls, lit windows, a snowy roof edge.
      cx.fillStyle = '#3b2a45';
      cx.fillRect(x0, lo, w, ground - lo);
      cx.fillStyle = '#ffd27a';
      for (let wy = lo + unit * 0.05; wy < ground - unit * 0.05; wy += unit * 0.075) {
        cx.fillRect(x0 + w * 0.18, wy, w * 0.22, unit * 0.035);
        cx.fillRect(x0 + w * 0.6, wy, w * 0.22, unit * 0.035);
      }
      cx.fillStyle = '#f4f8ff';
      cx.fillRect(x0 - w * 0.08, lo, w * 1.16, unit * 0.018);
    } else {
      // A brick chimney, glowing at the top.
      cx.fillStyle = '#8a3a2a';
      cx.fillRect(x0, lo, w, ground - lo);
      cx.strokeStyle = '#5e2418';
      cx.lineWidth = Math.max(1, unit * 0.003);
      for (let by = lo + unit * 0.035, row = 0; by < ground; by += unit * 0.035, row++) {
        cx.beginPath(); cx.moveTo(x0, by); cx.lineTo(x0 + w, by); cx.stroke();
        const off = row % 2 ? w / 2 : w / 4;
        cx.beginPath(); cx.moveTo(x0 + off, by - unit * 0.035); cx.lineTo(x0 + off, by); cx.stroke();
      }
      cx.fillStyle = '#a24a36';
      cx.fillRect(x0 - w * 0.1, lo, w * 1.2, unit * 0.03);
      cx.fillStyle = '#f4f8ff';
      cx.fillRect(x0 - w * 0.1, lo, w * 1.2, unit * 0.01);
      cx.fillStyle = `rgba(255,207,106,${0.35 + 0.2 * Math.sin(tw * 3 + ox)})`;
      cx.beginPath(); cx.ellipse(x0 + w / 2, lo - unit * 0.01, w * 0.6, unit * 0.025, 0, 0, 7); cx.fill();
    }
    const hi = Y(top);
    const sky = 0;
    if (kind & 1) {
      // A dark storm cloud hanging down, now and then lit by a flash.
      const flash = Math.sin(tw * 1.7 + ox * 9) > 0.985;
      cx.fillStyle = flash ? '#8f93b8' : '#3a3d5c';
      cx.fillRect(x0, sky, w, hi - sky - w * 0.3);
      for (let k = 0; k < 3; k++) {
        cx.beginPath();
        cx.arc(x0 + w * (0.2 + k * 0.3), hi - w * 0.22, w * 0.22, 0, 7);
        cx.fill();
      }
      cx.fillStyle = flash ? '#c9cdf0' : '#4b4f73';
      cx.beginPath(); cx.arc(x0 + w * 0.35, hi - w * 0.45, w * 0.25, 0, 7); cx.fill();
    } else {
      // Icicles: a column of ice ending in points.
      const ice = cx.createLinearGradient(x0, 0, x0 + w, 0);
      ice.addColorStop(0, '#bfe6ff');
      ice.addColorStop(0.5, '#eaf7ff');
      ice.addColorStop(1, '#9fd0f0');
      cx.fillStyle = ice;
      const base = hi - unit * 0.05;
      cx.fillRect(x0, sky, w, base - sky);
      cx.beginPath();
      cx.moveTo(x0, base);
      const n = 4;
      for (let k = 0; k < n; k++) {
        cx.lineTo(x0 + (w * (k + 0.5)) / n, k % 2 ? base + (hi - base) * 0.6 : hi);
        cx.lineTo(x0 + (w * (k + 1)) / n, base);
      }
      cx.fill();
      cx.fillStyle = '#f4f8ff';
      cx.fillRect(x0 - w * 0.05, Y(0) - unit * 0.012, w * 1.1, unit * 0.024);
    }
  }

  // A sleigh at (px, py): the drawing's middle there, tipped by `tilt`.
  function sleigh(cx, color, px, py, unit, tilt, alpha) {
    const img = sprite(color);
    if (!img.complete || !img.naturalWidth) return;
    const w = unit * 0.13;
    const h = (w * SPRITE_BOX[3]) / SPRITE_BOX[2];
    cx.save();
    cx.globalAlpha = alpha;
    cx.translate(px, py);
    cx.rotate(tilt);
    cx.drawImage(img, -w / 2, -h / 2, w, h);
    cx.restore();
  }
  // A crashed sleigh, falling and spinning away.
  function tumble(cx, color, px, py, unit, since, alpha) {
    if (since > 2.5) return;
    sleigh(cx, color, px, py, unit, since * 6, alpha * Math.max(0, 1 - since / 2.5));
    if (since < 0.6) {
      cx.globalAlpha = 1 - since / 0.6;
      cx.font = `${Math.round(unit * 0.06)}px sans-serif`;
      cx.textAlign = 'center';
      cx.fillText('💥', px, py);
      cx.globalAlpha = 1;
    }
  }
  // A name over a sleigh (the TV, and anyone watching).
  function label(cx, id, px, py, unit) {
    if (py == null) return;
    cx.font = `700 ${Math.round(unit * 0.028)}px sans-serif`;
    cx.textAlign = 'right';
    cx.fillStyle = colorOf(id);
    cx.strokeStyle = 'rgba(6,10,34,0.85)';
    cx.lineWidth = unit * 0.006;
    const n = PB.state.players.find((p) => p.id === id)?.name || '';
    cx.strokeText(n, px - unit * 0.07, py + unit * 0.01);
    cx.fillText(n, px - unit * 0.07, py + unit * 0.01);
  }

  // ---------- The animation loop ----------
  let loop = null;
  function run() {
    if (loop) return;
    const frame = () => {
      const c = document.getElementById('sl-canvas');
      const s = PB.state;
      if (!c || s?.gameType !== 'sleighRace' || !s.game) { loop = null; return; }
      const box = c.parentElement;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(box.clientWidth * dpr);
      const h = Math.round(box.clientHeight * dpr);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      const g = s.game;
      const live = (s.phase === 'countdown' || s.phase === 'flying') && g.startAt;
      let t = live ? (PB.now() - g.startAt) / 1000 : 0;
      if (flying(s)) {
        if (me.key !== flightKey(s)) resetFlight(s);
        fly(s, t);
        if (!me.alive) t = Math.max(t, me.t);
      }
      // Once everyone's out the view stops where the last one crashed.
      if (live && g.fliers.length && g.fliers.every((id) => g.crash[id] != null)) t = Math.min(t, timeAt(Math.max(...g.fliers.map((id) => g.crash[id]))) + 0.25);
      draw(c, s, t);
      hud(s, t);
      loop = requestAnimationFrame(frame);
    };
    loop = requestAnimationFrame(frame);
  }
  // The time a distance is reached (the other way round from distanceAt).
  function timeAt(x, ph = P()) {
    return x < ph.X_TOP ? Math.log(1 + (x * ph.ACCEL) / ph.V0) / ph.ACCEL : ph.T_TOP + (x - ph.X_TOP) / ph.VMAX;
  }

  // The numbers over the view: the round, how many are still flying, how far, the countdown.
  const lastHud = {};
  function setText(id, text) {
    if (lastHud[id] === text) return;
    lastHud[id] = text;
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }
  function hud(s, t) {
    const g = s.game;
    const live = s.phase === 'countdown' || s.phase === 'flying';
    const up = g.mode === 'turns' ? (g.flier ? [g.flier] : []) : g.fliers;
    const left = up.filter((id) => g.crash[id] == null && !(id === s.me && flying(s) && !me.alive)).length;
    const x = distanceAt(Math.max(0, t));
    setText('sl-count', live && t < 0 ? String(Math.ceil(-t)) : live && t < 0.8 ? 'GO!' : '');
    setText('sl-dist', live ? metres(flying(s) && !me.alive ? me.crashX : x) : '');
    setText('sl-left', live ? (g.mode === 'turns' ? `${plain(g.flier)} ${left ? 'flying' : 'crashed'}` : `🛷 ${left} flying`) : '');
    setText('sl-speed', live ? `Speed ×${(speedAt(x) / g.physics.V0).toFixed(1)}` : '');
    let msg = '';
    if (flying(s) && !me.alive) {
      const outlived = g.mode === 'turns' ? null : g.fliers.filter((id) => id !== s.me && g.crash[id] != null && g.crash[id] < me.crashX - 0.03).length;
      msg = `💥 Crashed at ${metres(me.crashX)}${outlived == null ? '' : ` · you outlived ${outlived}`}${g.mode !== 'turns' && left ? ' · watching the rest…' : ''}`;
    } else if (flying(s) && live && t < 0) msg = 'Tap anywhere to fly';
    setText('sl-msg', msg);
  }

  // ---------- Screens ----------
  const roundOf = (g) => `Round ${g.round} of ${g.rounds}`;
  const stage = (cls = '') => `
    <div class="sl-stage ${cls}" id="sl-stage">
      <canvas id="sl-canvas"></canvas>
      <div class="sl-hud"><span id="sl-left"></span><span id="sl-dist"></span><span id="sl-speed"></span></div>
      <div class="sl-count" id="sl-count"></div>
      <div class="sl-msg" id="sl-msg"></div>
    </div>`;

  // The championship so far: everyone's points, best first.
  function champTable(s, { title = '🏆 Championship' } = {}) {
    const g = s.game;
    const ids = g.table.filter((id) => s.players.some((p) => p.id === id));
    return `<div class="card sl-champ"><h2>${title}</h2>${ids.map((id, i) => `
      <div class="sl-row ${id === s.me && !PB.isTV && !PB.passAndPlay ? 'me' : ''} ${id === g.winnerId ? 'won' : ''}"><b class="sl-pos">${i + 1}</b>${PB.avatar(id, 'sm')}${chip(id)}<span class="sl-name">${who(id)}
        <small>${g.wins[id] ? `🏆×${g.wins[id]}` : ''}</small></span><b class="sl-pts">${PB.plural(g.points[id] || 0, 'pt')}</b></div>`).join('')}</div>`;
  }

  // Who's flying this round (or flown, taking turns), and who's out.
  function board(s) {
    const g = s.game;
    const turns = g.mode === 'turns';
    const ids = turns ? g.order?.length ? g.order : s.players.map((p) => p.id) : g.fliers.length ? g.fliers : s.players.filter((p) => p.connected).map((p) => p.id);
    const rows = ids.filter((id) => s.players.some((p) => p.id === id)).map((id) => {
      const out = g.crash[id];
      const state = out != null ? `💥 ${metres(out)}` : turns ? (g.flier === id && (s.phase === 'flying' || s.phase === 'countdown') ? '🛷 flying' : g.flier === id ? 'up next' : '') : s.phase === 'flying' ? '🛷 flying' : '';
      return { id, out: out ?? (state === '🛷 flying' ? Infinity : -1), html: `
        <div class="sl-row ${out != null ? 'out' : ''}">${PB.avatar(id, 'sm')}${chip(id)}<span class="sl-name">${who(id)}</span><small class="sl-state">${state}</small></div>` };
    }).sort((a, b) => b.out - a.out);
    return `<div class="card sl-board" id="sl-board"><h2>${turns ? '🛷 Flights' : '🛷 Flying'} · ${roundOf(g)}</h2>${rows.map((r) => r.html).join('')}</div>`;
  }

  const howTo = '<p class="center muted sl-how">Tap anywhere to lift your sleigh. Fly through the gaps: touch a chimney, a roof, an icicle or a storm cloud and you\'re out. It gets faster and tighter as you go.</p>';

  function readyScreen(s) {
    const g = s.game;
    const turns = g.mode === 'turns';
    const mine = turns ? g.flier === s.me || (PB.passAndPlay && g.flier) : true;
    const pp = PB.passAndPlay;
    let action;
    if (turns) {
      action = mine
        ? `<button data-act="go" class="sl-go">🛷 ${pp ? `${who(g.flier)}: fly!` : 'Fly!'}</button>`
        : `<p class="center muted">${who(g.flier)} flies next</p>${s.isHost ? `<button class="secondary" data-act="go">Start ${who(g.flier)}'s flight</button>` : ''}`;
    } else {
      action = s.isHost ? '<button data-act="go" class="sl-go">🛷 Start the round</button>' : `<p class="center muted">${esc(name(s.hostId))} starts the round</p>`;
    }
    return `
      <div class="turn">🛷 ${roundOf(g)}<span>${turns ? 'Taking turns: the furthest flight wins' : 'Last one flying wins'}</span></div>
      ${stage('sl-preview')}
      <div class="card">${howTo}</div>
      ${action}
      <p class="center muted">Points: ${g.pointsFor.join(', ')} by how long you last.</p>
      ${turns ? board(s) : ''}
      ${g.round > 1 ? champTable(s) : ''}`;
  }

  // A flier's phone: the whole screen is the view, and a tap anywhere lifts the sleigh.
  function flyScreen(s) {
    const g = s.game;
    return `<div class="sl-full" id="sl-full" style="--pc:${esc(colorOf(s.me))}">
      ${stage('sl-fullstage')}
      <div class="sl-top"><span>🛷 ${roundOf(g)}</span></div>
    </div>`;
  }

  // Anyone else watching on a phone (taking turns, or just joined): the view and who's flying.
  function watchScreen(s) {
    const g = s.game;
    return `
      <div class="turn">🛷 ${roundOf(g)}<span>${g.mode === 'turns' ? `${who(g.flier)} is flying` : 'Watching'}</span></div>
      ${stage()}
      ${board(s)}`;
  }

  // After a round: who lasted longest, the points, and the championship. After the last one, the
  // champion.
  function finishScreen(s) {
    const g = s.game;
    const over = s.phase === 'over';
    const winners = g.result.filter((r) => r.rank === 1).map((r) => r.id);
    const champ = g.winnerId;
    const you = (id) => id === s.me && !PB.isTV && !PB.passAndPlay;
    const mine = g.result.find((r) => r.id === s.me);
    const head = over
      ? `<div class="big">${PB.avatar(champ, 'lg')} ${you(champ) ? 'You\'re the champion!' : `${who(champ)} is the champion!`}</div>
        <div class="sips">${PB.plural(g.points[champ] || 0, 'point')} after ${PB.plural(g.round, 'round')}</div>`
      : `<div class="big">${winners.map((id) => PB.avatar(id, 'lg')).join('')} ${winners.length > 1 ? `${winners.map(who).join(' & ')} share it!` : you(winners[0]) ? 'You win the round!' : `${who(winners[0])} wins the round!`}</div>
        <div class="sips">${roundOf(g)} · ${g.mode === 'turns' ? `furthest flight: ${metres(g.result[0].x)}` : 'last one flying'}${mine && !PB.isTV && !PB.passAndPlay ? ` · you scored ${PB.plural(mine.pts, 'point')}` : ''}</div>`;
    const rows = g.result.map((r) => `
      <div class="sl-row ${r.rank === 1 ? 'won' : ''} ${you(r.id) ? 'me' : ''}"><b class="sl-pos">${r.rank}</b>${PB.avatar(r.id, 'sm')}${chip(r.id)}<span class="sl-name">${who(r.id)}
        <small>${r.flying ? `🛷 still flying, ${metres(r.x)}` : `💥 ${metres(r.x)}`}${g.mode === 'turns' ? '' : ` · outlived ${r.outlived}`}</small></span><b class="sl-pts">+${r.pts}</b></div>`).join('');
    return `
      <div class="drink win sl-winner" style="--pc:${esc(colorOf(over ? champ : winners[0]))}">${head}</div>
      ${PB.isTV || over ? '' : s.isHost
        ? `<button data-act="next">🛷 Next round (${g.round + 1} of ${g.rounds})</button>`
        : `<p class="center muted">${esc(name(s.hostId))} starts the next round…</p>`}
      <div class="card sl-results"><h2>🏁 Round ${g.round}</h2>${rows}</div>
      ${champTable(s, { title: over ? '🏆 Final standings' : '🏆 Championship' })}
      ${PB.isTV ? '' : PB.feed(4)}`;
  }

  // What would change a screen enough to draw it again (the flying itself never does).
  const keyOf = (s) => {
    const g = s.game;
    const live = s.phase === 'countdown' || s.phase === 'flying';
    return JSON.stringify([s.phase === 'countdown' ? 'flying' : s.phase, g.round, g.flier, g.startAt, live ? flying(s) : '', PB.landscape()]);
  };
  let shownKey = '';

  PB.register('sleighRace', {
    reset() {
      Object.assign(me, { key: null, alive: false });
      Object.assign(remote, { round: null, samples: {}, crashAt: {} });
      shownKey = '';
    },
    flight: me, // (for tests: this phone's sleigh)
    // Flying, the phone is all view: tap anywhere.
    get fullscreen() {
      const s = PB.state;
      return !!s && s.gameType === 'sleighRace' && !!s.game && flying(s);
    },
    stage: '.sl-stage',
    tvTable: false,
    tvStage: '.sl-stage, .sl-board, .sl-results, .sl-champ, .drink, .center.muted',
    tvLeft: '.sl-board, .sl-champ, .center.muted',
    tvBanner: '.sl-winner',
    onCars(d) {
      if (d && 'sleighs' in d) heard(d);
    },
    tv(s) {
      if (s.phase === 'results' || s.phase === 'over') return undefined;
      const key = keyOf(s);
      if (key === shownKey && document.getElementById('sl-canvas')) {
        const b = document.getElementById('sl-board');
        if (b) b.outerHTML = board(s);
        return null;
      }
      shownKey = key;
      return `${stage('sl-tv')}${board(s)}
        ${s.phase === 'ready' ? `<p class="center muted">🛷 ${roundOf(s.game)} · ${s.game.mode === 'turns' ? `${who(s.game.flier)} flies next` : 'last one flying wins'} · tap your phone to fly</p>` : ''}`;
    },
    tvBoard(s) {
      const g = s.game;
      return {
        title: `🏆 Championship · ${roundOf(g)}`,
        rows: g.table.filter((id) => s.players.some((p) => p.id === id)).map((id) => ({ id, value: g.points[id] || 0, note: g.wins[id] ? `🏆×${g.wins[id]}` : 'pts' })),
      };
    },
    sounds(prev, s) {
      if ((s.phase === 'results' || s.phase === 'over') && prev.phase !== s.phase) return ['win'];
      if (s.phase === 'countdown' && prev.phase !== 'countdown') return ['bell'];
      if (Object.keys(s.game.crash || {}).length > Object.keys(prev.game.crash || {}).length) return ['card'];
      return [];
    },
    render(s) {
      const key = keyOf(s);
      const live = s.phase === 'countdown' || s.phase === 'flying';
      if (live && key === shownKey && document.getElementById('sl-canvas')) {
        const b = document.getElementById('sl-board');
        if (b) b.outerHTML = board(s);
        return null;
      }
      shownKey = key;
      if (s.phase === 'ready') return readyScreen(s);
      if (live) return flying(s) ? flyScreen(s) : watchScreen(s);
      return finishScreen(s);
    },
    afterRender(s) {
      if (document.getElementById('sl-canvas')) run();
      const full = document.getElementById('sl-full');
      if (full) {
        full.addEventListener('pointerdown', (e) => { e.preventDefault(); flap(); });
        full.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      }
    },
  });

  // Space or up-arrow flaps too (a laptop).
  document.addEventListener('keydown', (e) => {
    if ((e.code === 'Space' || e.code === 'ArrowUp') && document.getElementById('sl-full')) { e.preventDefault(); flap(); }
  });

  // ---------- Styles ----------
  // (Kept with the game rather than in style.css.)
  if (!document.getElementById('sl-style')) {
    const css = document.createElement('style');
    css.id = 'sl-style';
    css.textContent = `
.sl-stage { position: relative; width: 100%; aspect-ratio: 16 / 10; border-radius: 18px; overflow: hidden; background: #060a22; box-shadow: inset 0 0 0 3px rgba(0,0,0,0.3); }
.sl-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.sl-stage.sl-tv { width: 960px; aspect-ratio: 16 / 9; }
.sl-full { position: fixed; inset: 0; z-index: 5; background: #060a22; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.sl-full .sl-stage { position: absolute; inset: 0; width: 100%; height: 100%; aspect-ratio: auto; border-radius: 0; box-shadow: inset 0 0 0 4px var(--pc); }
.sl-top { position: absolute; top: max(10px, env(safe-area-inset-top)); left: 12px; color: #fff8ee; font-weight: 800; font-size: 0.95rem; text-shadow: 0 1px 3px rgba(0,0,0,0.8); pointer-events: none; }
.sl-hud { position: absolute; left: 0; right: 0; bottom: 8px; display: flex; justify-content: space-between; padding: 0 12px; color: #fff8ee; font-weight: 800; font-size: 0.9rem; text-shadow: 0 1px 3px rgba(0,0,0,0.9); pointer-events: none; font-variant-numeric: tabular-nums; }
.sl-full .sl-hud { top: max(10px, env(safe-area-inset-top)); bottom: auto; justify-content: flex-end; gap: 14px; }
.sl-full .sl-hud #sl-speed { display: none; }
.sl-tv .sl-hud { font-size: 1.3rem; }
.sl-count { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 5rem; font-weight: 900; color: #ffd23f; text-shadow: 0 4px 14px rgba(0,0,0,0.7); pointer-events: none; }
.sl-msg { position: absolute; left: 0; right: 0; bottom: 18%; text-align: center; color: #fff8ee; font-weight: 800; font-size: 1.1rem; text-shadow: 0 2px 6px rgba(0,0,0,0.9); pointer-events: none; padding: 0 16px; }
.sl-msg:empty { display: none; }
.sl-chip { display: inline-flex; flex: none; }
.sl-chip svg { width: 46px; height: 17px; }
.sl-row { display: flex; align-items: center; gap: 8px; padding: 2px 4px; }
.sl-row.me { background: color-mix(in srgb, var(--accent) 18%, transparent); border-radius: 10px; }
.sl-row.won { font-weight: 800; }
.sl-row.out { opacity: 0.6; }
.sl-pos { width: 18px; text-align: center; color: var(--muted); }
.sl-name { flex: 1; font-weight: 600; display: flex; flex-direction: column; }
.sl-name small, .sl-state { color: var(--muted); font-weight: 500; font-variant-numeric: tabular-nums; }
.sl-state { white-space: nowrap; }
.sl-how { margin: 0; }
.sl-pts { font-variant-numeric: tabular-nums; }
.sl-board, .sl-champ, .sl-results { gap: 6px; }
.sl-go { font-size: 1.3rem; padding: 16px; }
.sl-winner .big { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
`;
    document.head.append(css);
  }
})();
