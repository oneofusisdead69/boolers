// Screens for Sleigh Race. Server logic: games/sleighRace.js
// The race is one SVG scene: the night sky (stars, the moon), snowy hills, and the village's
// rooftops with the race's glowing chimneys, scrolling sideways under the sleighs. While the race
// runs the screen isn't redrawn: every frame moves the camera, the strips (the hills slower, for
// depth) and the sleighs, which run on smoothly between the server's updates as in Horse Race.
// The TV's camera follows the leader; a rider's phone follows their own sleigh, with a big tap
// area to urge the reindeer on and the Drop button, lit when they're over a chimney.
(() => {
  const { esc, name } = PB;
  let SLEIGHS = [];
  const sleigh = (id) => SLEIGHS.find((x) => x.id === id);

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

  // A sleigh's colour: its rider's, in jockey mode; else its own.
  function colorOf(g, id) {
    if (g.jockey) {
      const rider = Object.keys(g.bets).find((p) => g.bets[p].pick === id);
      if (rider) return PB.look(rider).color;
    }
    return SLEIGHS.find((x) => x.id === id)?.base || '#d8343f';
  }

  // The sleigh in lists: a small drawing and its number in its colour.
  const chip = (h) => `<span class="sr-chip"><svg viewBox="-18 -21 88 32">${sleighSvg(h)}</svg><b style="color:${h.color}">${h.id}</b></span>`;

  // ---------- Scene geometry ----------
  const W = 480;
  const H = 270;
  const SCALE = 1100; // pixels a leg
  const VIEW = W / SCALE; // legs across the screen
  const laneY = (i) => 44 + i * 25;
  const ROOF = 206; // where the rooftops start (roughly)
  const SPRITE = 0.74; // the sleigh drawings' scale in the scene
  const HILLS = 0.3; // the hills move this much as fast as the rooftops

  // The same village every time for a race (and different next race).
  function seeded(seed) {
    let x = (seed * 9301 + 49297) % 233280;
    return () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
  }

  function village(g) {
    const rand = seeded(g.race * 7 + 3);
    const end = g.length * SCALE + W * 1.5;
    const walls = ['#2b2340', '#34263f', '#3b2a33', '#263048', '#2f2b3a'];
    let out = '';
    for (let x = -W; x < end;) {
      const w = 34 + rand() * 30;
      const h = 30 + rand() * 30;
      const top = H - h;
      const roofH = 10 + rand() * 10;
      const wall = walls[Math.floor(rand() * walls.length)];
      out += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${wall}"/>`;
      out += `<path d="M ${(x - 3).toFixed(1)} ${top.toFixed(1)} L ${(x + w / 2).toFixed(1)} ${(top - roofH).toFixed(1)} L ${(x + w + 3).toFixed(1)} ${top.toFixed(1)} Z" fill="#1d1a2c"/>`;
      out += `<path d="M ${(x - 3).toFixed(1)} ${top.toFixed(1)} L ${(x + w / 2).toFixed(1)} ${(top - roofH).toFixed(1)} L ${(x + w + 3).toFixed(1)} ${top.toFixed(1)} L ${(x + w).toFixed(1)} ${(top + 2.5).toFixed(1)} L ${(x + w / 2).toFixed(1)} ${(top - roofH + 4).toFixed(1)} L ${x.toFixed(1)} ${(top + 2.5).toFixed(1)} Z" fill="#eef3fb"/>`;
      const cols = Math.max(1, Math.floor(w / 14));
      for (let k = 0; k < cols; k++) {
        if (rand() < 0.3) continue;
        const wx = x + (w / cols) * k + (w / cols) / 2 - 3;
        out += `<rect x="${wx.toFixed(1)}" y="${(top + 8).toFixed(1)}" width="6" height="7" rx="1" fill="${rand() < 0.7 ? '#ffd27a' : '#ff9f5a'}" opacity="0.9"/>`;
      }
      if (rand() < 0.35) out += `<rect x="${(x + w * 0.72).toFixed(1)}" y="${(top - roofH * 0.7).toFixed(1)}" width="4" height="${(roofH * 0.6).toFixed(1)}" fill="#1d1a2c"/>`;
      x += w + 4 + rand() * 10;
    }
    return out;
  }

  // The race's chimneys: tall brick stacks, glowing, a faint beam of light going up so you can see
  // when a sleigh is over one. Chimneys this phone's sleigh has done go dark.
  function chimneysSvg(g, mine) {
    const done = mine ? g.dropped[mine] || [] : [];
    return g.chimneys.map((c, i) => {
      const x = c * SCALE;
      return `<g class="sr-chimney ${done.includes(i) ? 'done' : ''}" data-ch="${i}">
        <rect class="sr-beam" x="${(x - g.window * SCALE).toFixed(1)}" y="20" width="${(2 * g.window * SCALE).toFixed(1)}" height="${ROOF - 24}" fill="url(#sr-beam)"/>
        <circle class="sr-halo" cx="${x.toFixed(1)}" cy="${ROOF - 14}" r="18" fill="url(#sr-halo)"/>
        <rect x="${(x - 6).toFixed(1)}" y="${ROOF - 14}" width="12" height="30" fill="#8a3a2a"/>
        <rect x="${(x - 7.5).toFixed(1)}" y="${ROOF - 16}" width="15" height="4" fill="#a24a36"/>
        <path d="M ${(x - 7.5).toFixed(1)} ${ROOF - 16} q 7.5 -4 15 0 Z" fill="#f4f8ff"/>
        <path d="M ${(x - 6).toFixed(1)} ${ROOF - 6} h 12 M ${(x - 6).toFixed(1)} ${ROOF + 2} h 12 M ${x.toFixed(1)} ${ROOF - 12} v 6 M ${(x - 3).toFixed(1)} ${ROOF - 6} v 8 M ${(x + 3).toFixed(1)} ${ROOF + 2} v 8" stroke="#5e2418" stroke-width="0.8"/>
        <ellipse class="sr-mouth" cx="${x.toFixed(1)}" cy="${ROOF - 14}" rx="5" ry="1.4" fill="#ffcf6a"/>
      </g>`;
    }).join('');
  }

  // Snowy hills far off, with a few pines.
  function hills(g) {
    const rand = seeded(g.race * 13 + 1);
    const end = g.length * SCALE * HILLS + W * 2;
    let d = `M ${-W} ${H}`;
    for (let x = -W; x <= end; x += 40) d += ` L ${x} ${(184 + Math.sin(x / 70) * 10 + Math.sin(x / 23) * 4).toFixed(1)}`;
    d += ` L ${end} ${H} Z`;
    let trees = '';
    for (let x = -W; x < end; x += 30 + rand() * 50) {
      const y = 186 + Math.sin(x / 70) * 10 + Math.sin(x / 23) * 4;
      const h = 8 + rand() * 8;
      trees += `<path d="M ${x.toFixed(1)} ${(y - h).toFixed(1)} L ${(x + h * 0.4).toFixed(1)} ${(y + 1).toFixed(1)} L ${(x - h * 0.4).toFixed(1)} ${(y + 1).toFixed(1)} Z" fill="#20354a"/>`;
    }
    return `<path d="${d}" fill="#c9d6ea"/><path d="${d}" fill="#9fb2cc" transform="translate(0 6)" opacity="0.5"/>${trees}`;
  }

  function sky() {
    const rand = seeded(5);
    const stars = Array.from({ length: 70 }, (_, i) => `<circle class="${i % 4 ? '' : 'sr-twinkle'}" cx="${(rand() * W).toFixed(1)}" cy="${(rand() * 170).toFixed(1)}" r="${(0.4 + rand() * 0.9).toFixed(2)}" fill="#fff" style="animation-delay:-${(rand() * 3).toFixed(2)}s"/>`).join('');
    return `
      <rect width="${W}" height="${H}" fill="url(#sr-sky)"/>
      ${stars}
      <g class="sr-moon"><circle cx="400" cy="52" r="46" fill="url(#sr-moonglow)"/><circle cx="400" cy="52" r="20" fill="#fbf4dc"/><circle cx="393" cy="47" r="3.4" fill="#ece2c2"/><circle cx="405" cy="60" r="2.4" fill="#ece2c2"/></g>`;
  }

  const snow = () => {
    const rand = seeded(11);
    return `<g class="sr-snow">${Array.from({ length: 46 }, () => `<circle cx="${(rand() * (W + 60)).toFixed(1)}" cy="${(-10 - rand() * 20).toFixed(1)}" r="${(0.7 + rand() * 1.3).toFixed(2)}" style="animation-duration:${(5 + rand() * 6).toFixed(2)}s;animation-delay:-${(rand() * 11).toFixed(2)}s"/>`).join('')}</g>`;
  };

  const finishLine = (g) => {
    const x = g.length * SCALE;
    const lights = Array.from({ length: 16 }, (_, i) => `<circle class="${i % 2 ? 'sr-twinkle' : ''}" cx="${x}" cy="${26 + i * 11}" r="2" fill="${i % 2 ? '#ff5a5a' : '#fff4c0'}" style="animation-delay:-${(i * 0.2).toFixed(1)}s"/>`).join('');
    return `<g class="sr-finish"><path d="M ${x} 22 V ${ROOF - 10}" stroke="rgba(255,244,192,0.35)" stroke-width="1"/>${lights}
      <path d="M ${x} 6 l 2.4 5 5.4 0.6 -4 3.6 1.2 5.4 -5 -2.8 -5 2.8 1.2 -5.4 -4 -3.6 5.4 -0.6 Z" fill="#ffd23f"/>
      <text x="${x + 10}" y="18" class="sr-finish-label">FINISH</text></g>
      <path d="M 0 40 V ${ROOF - 10}" stroke="rgba(255,255,255,0.25)" stroke-width="1" stroke-dasharray="3 4"/>`;
  };

  // ---------- Smooth running ----------
  // The server sends each sleigh's position and speed a few times a second. Between updates the
  // phone keeps every sleigh flying at its last known speed and blends each new position in.
  const BLEND = 8;
  const run = { race: null, at: {}, from: {}, vel: {}, t0: 0, tickMs: 300, length: 1, going: false, cam: null, mine: null, g: null, seenDrop: 0 };
  const shown = (g, id) => Math.min(g.length, run.race === g.race && id in run.at ? run.at[id] : g.progress[id]);

  // Where the camera wants to be: on this phone's sleigh (a rider), else the leader.
  function camTarget(g) {
    const ids = SLEIGHS.map((x) => x.id);
    const at = (id) => shown(g, id);
    const focus = run.mine && !PB.isTV ? at(run.mine) : Math.max(...ids.map(at));
    return Math.min(g.length + 0.08 - VIEW, Math.max(-0.12, focus - VIEW * (run.mine && !PB.isTV ? 0.4 : 0.66)));
  }

  function place(svg, g) {
    const cam = run.cam;
    svg.querySelector('#sr-world').setAttribute('transform', `translate(${(-cam * SCALE).toFixed(1)} 0)`);
    svg.querySelector('#sr-hills').setAttribute('transform', `translate(${(-cam * SCALE * HILLS).toFixed(1)} 0)`);
    svg.querySelector('.sr-moon').setAttribute('transform', `translate(${(-cam * SCALE * 0.02).toFixed(1)} 0)`);
    SLEIGHS.forEach((h, i) => {
      const el = svg.querySelector(`[data-sl="${h.id}"]`);
      if (!el) return;
      let x = (shown(g, h.id) - cam) * SCALE;
      const off = x < 14 ? 'behind' : x > W - 52 ? 'ahead' : '';
      x = Math.max(14, Math.min(W - 52, x));
      el.setAttribute('transform', `translate(${x.toFixed(1)} ${laneY(i)})`);
      if (el.dataset.off !== off) { el.dataset.off = off; el.classList.toggle('off', !!off); }
    });
    const map = document.getElementById('sr-map');
    if (map) {
      SLEIGHS.forEach((h) => {
        const dot = map.querySelector(`[data-dot="${h.id}"]`);
        if (dot) dot.setAttribute('cx', (8 + (shown(g, h.id) / g.length) * (W - 16)).toFixed(1));
      });
    }
    // A rider's Drop button lights up over a chimney they haven't done.
    const btn = document.getElementById('sr-drop');
    if (btn && run.mine) {
      const at = shown(g, run.mine);
      const over = g.chimneys.some((c, i) => Math.abs(at - c) <= g.window && !g.dropped[run.mine].includes(i));
      if (btn.classList.contains('ready') !== over) btn.classList.toggle('ready', over);
    }
  }

  function follow(g) {
    if (run.race !== g.race) {
      run.race = g.race;
      run.at = { ...g.progress };
      run.cam = null;
    }
    run.g = g;
    run.from = { ...g.progress };
    run.vel = { ...g.vel };
    run.t0 = performance.now();
    run.tickMs = g.tickMs;
    run.length = g.length;
    if (run.cam === null) run.cam = camTarget(g);
    if (run.going) return;
    run.going = true;
    let last = performance.now();
    const frame = (now) => {
      const svg = document.getElementById('sr-scene');
      if (!svg || svg.dataset.race !== String(run.race)) { run.going = false; return; }
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const g2 = run.g;
      if (svg.classList.contains('running')) {
        // Predict no further than two updates ahead, in case updates stall. Never backwards.
        const ahead = Math.min(now - run.t0, run.tickMs * 2) / 1000;
        const ease = 1 - Math.exp(-BLEND * dt);
        SLEIGHS.forEach((h) => {
          const predicted = run.from[h.id] + (run.vel[h.id] || 0) * ahead;
          run.at[h.id] = Math.min(run.length, Math.max(run.at[h.id], run.at[h.id] + (predicted - run.at[h.id]) * ease));
        });
      }
      run.cam += (camTarget(g2) - run.cam) * (1 - Math.exp(-3 * dt));
      place(svg, g2);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  // A present going down: into the chimney with a burst of light (a hit), or onto a roof (a miss).
  function showDrop(g) {
    const d = g.lastDrop;
    if (!d || d.n <= run.seenDrop) return;
    run.seenDrop = d.n;
    const fx = document.getElementById('sr-fx');
    if (!fx) return;
    const i = SLEIGHS.findIndex((x) => x.id === d.id);
    const x = d.hit ? g.chimneys[d.chimney] * SCALE : shown(g, d.id) * SCALE;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    el.setAttribute('class', `sr-drop ${d.hit ? 'hit' : 'miss'}`);
    el.setAttribute('transform', `translate(${x.toFixed(1)} 0)`);
    el.style.setProperty('--from', `${laneY(i)}px`);
    el.innerHTML = `
      <g class="sr-gift" style="--fall:${(ROOF - 16 - laneY(i)).toFixed(0)}px"><g transform="translate(0 ${laneY(i)})"><rect x="-3" y="-3" width="6" height="6" rx="0.8" fill="${d.hit ? '#e8b84a' : '#d8343f'}"/><path d="M 0 -3 V 3 M -3 0 H 3" stroke="#fff" stroke-width="0.9"/></g></g>
      ${d.hit
        ? `<g class="sr-burst" transform="translate(0 ${ROOF - 18})">${Array.from({ length: 8 }, (_, k) => `<path d="M 0 0 L ${(Math.cos(k * Math.PI / 4) * 14).toFixed(1)} ${(Math.sin(k * Math.PI / 4) * 14).toFixed(1)}" stroke="#ffd23f" stroke-width="1.6" stroke-linecap="round"/>`).join('')}</g><text class="sr-pop" x="0" y="${ROOF - 34}">🎁 Boost!</text>`
        : `<text class="sr-pop miss" x="0" y="${ROOF - 30}">Missed!</text>`}`;
    fx.append(el);
    setTimeout(() => el.remove(), 1800);
    if (d.id === run.mine) {
      navigator.vibrate?.(d.hit ? [20, 40, 20] : [60]);
      document.querySelector(`[data-ch="${d.chimney}"]`)?.classList.add('done');
    }
  }

  function scene(s, { mapOnly = false } = {}) {
    const g = s.game;
    const mine = run.mine;
    const racing = s.phase === 'race';
    const flags = (h) => [
      g.frost === h.id ? 'frost' : '',
      g.boost[h.id]?.left ? (g.boost[h.id].factor > 1 ? 'boost' : 'stall') : '',
      g.winner === h.id ? 'won' : '',
      h.id === mine ? 'mine' : '',
    ].join(' ');
    const sleighs = SLEIGHS.map((h, i) => `
      <g class="sr-sleigh ${flags(h)}" data-sl="${h.id}" transform="translate(${((shown(g, h.id) - (run.cam ?? 0)) * SCALE).toFixed(1)} ${laneY(i)})">
        <ellipse class="sr-aura" cx="18" cy="-4" rx="40" ry="14"/>
        <g class="sr-trail">${[0, 1, 2, 3, 4].map((k) => `<circle cx="${-18 - k * 7}" cy="${(k % 2 ? -2 : 2)}" r="${2 - k * 0.3}" style="animation-delay:-${(k * 0.12).toFixed(2)}s"/>`).join('')}</g>
        <g transform="scale(${SPRITE})"><g class="sr-bob" style="animation-delay:-${(i * 0.13).toFixed(2)}s">${sleighSvg(h)}</g></g>
        <g class="sr-tag" transform="translate(-20 -6)"><circle r="5.6" fill="${h.color}"/><text>${h.id}</text></g>
        <text class="sr-ice" x="18" y="-14">❄</text>
      </g>`).join('');
    const map = `
      <svg class="sr-map" id="sr-map" viewBox="0 0 ${W} 22">
        <path d="M 8 11 H ${W - 8}" stroke="rgba(255,255,255,0.25)" stroke-width="3" stroke-linecap="round"/>
        ${g.chimneys.map((c, i) => `<rect x="${(8 + (c / g.length) * (W - 16) - 1.5).toFixed(1)}" y="5" width="3" height="5" fill="${mine && g.dropped[mine]?.includes(i) ? '#6b5a4a' : '#ffb347'}"/>`).join('')}
        <text x="${W - 8}" y="20" class="sr-map-flag">🏁</text>
        ${SLEIGHS.map((h) => `<circle data-dot="${h.id}" cx="${(8 + (shown(g, h.id) / g.length) * (W - 16)).toFixed(1)}" cy="13" r="${h.id === mine ? 5 : 3.6}" fill="${h.color}" ${h.id === mine ? 'stroke="#fff" stroke-width="1.4"' : ''}/>`).join('')}
      </svg>`;
    if (mapOnly) return map;
    return `
      <div class="sr-wrap ${g.gust > 0 ? 'tailwind' : g.gust < 0 ? 'headwind' : ''}" id="sr-wrap">
        <svg class="sr-scene ${racing ? 'running' : ''}" id="sr-scene" data-race="${g.race}" viewBox="0 0 ${W} ${H}" role="img" aria-label="The sleighs racing over the rooftops">
          <defs>
            <linearGradient id="sr-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#070b24"/><stop offset="0.6" stop-color="#1a2150"/><stop offset="1" stop-color="#3b3570"/></linearGradient>
            <radialGradient id="sr-moonglow"><stop offset="0.4" stop-color="#fff6d8" stop-opacity="0.35"/><stop offset="1" stop-color="#fff6d8" stop-opacity="0"/></radialGradient>
            <radialGradient id="sr-halo"><stop offset="0" stop-color="#ffcf6a" stop-opacity="0.75"/><stop offset="1" stop-color="#ffcf6a" stop-opacity="0"/></radialGradient>
            <linearGradient id="sr-beam" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#ffd27a" stop-opacity="0.32"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></linearGradient>
          </defs>
          ${sky()}
          <g id="sr-hills">${hills(g)}</g>
          <g id="sr-world">${village(g)}${chimneysSvg(g, mine)}${finishLine(g)}<g id="sr-fx"></g></g>
          <g class="sr-wind">${[0, 1, 2, 3, 4, 5].map((k) => `<path d="M 0 ${30 + k * 30} h ${30 + (k % 3) * 14}" style="animation-delay:-${(k * 0.23).toFixed(2)}s"/>`).join('')}</g>
          ${sleighs}
          ${snow()}
          <text class="sr-banner" x="${W / 2}" y="24" id="sr-banner">${esc(bannerText(g))}</text>
        </svg>
        ${map}
      </div>`;
  }

  const leader = (g) => SLEIGHS.map((x) => x.id).reduce((a, b) => (g.progress[b] > g.progress[a] ? b : a));
  const routeName = (g) => ({ 1: 'Short', 2: 'Medium', 3: 'Long' }[g.length] || '');
  function bannerText(g) {
    if (g.winner) return `🏆 ${sleigh(g.winner).name}`;
    if (g.gust > 0) return '💨 Tailwind!';
    if (g.gust < 0) return '🌬️ Headwind!';
    if (!g.ticks) return `${routeName(g)} route · ${g.chimneys.length} chimneys`;
    return `${Math.min(99, Math.round((g.progress[leader(g)] / g.length) * 100))}% of the way`;
  }

  const backers = (s, id) => Object.entries(s.game.bets).filter(([, b]) => b.pick === id).map(([pid]) => pid);
  const placeOf = (g, id) => SLEIGHS.slice().sort((a, b) => g.progress[b.id] - g.progress[a.id]).findIndex((x) => x.id === id) + 1;
  const ordinal = (n) => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th'}`;

  // Sleighs in race order, with who's riding (or backed) each.
  function standings(s) {
    const g = s.game;
    const order = SLEIGHS.slice().sort((a, b) => g.progress[b.id] - g.progress[a.id]);
    return order.map((h, i) => `
      <div class="sr-stand ${g.winner === h.id ? 'won' : ''}">
        <b class="sr-pos">${i + 1}</b>${chip(h)}<span class="sr-name">${esc(h.name)}</span>
        ${s.phase !== 'betting' ? `<small class="sr-state">${s.phase === 'race' && g.frost === h.id ? '🧊' : ''}${s.phase === 'race' && g.boost[h.id]?.left ? (g.boost[h.id].factor > 1 ? '🎁' : '💤') : ''}${g.jockey && backers(s, h.id).length ? `×${g.mult[h.id].toFixed(1)}` : ''}</small>` : ''}
        <span class="sr-backers">${backers(s, h.id).map((id) => PB.avatar(id, 'sm')).join('')}</span>
      </div>`).join('');
  }

  // ---------- Screens ----------
  let draft = null;
  let draftFor = null;
  const naming = { open: false, name: null, sleigh: null };

  function bettingScreen(s) {
    const g = s.game;
    // (Per player too: in pass and play the phone goes round.)
    if (draftFor !== `${g.race}:${s.me}`) { draft = { sleigh: g.myBet?.pick || null, sips: g.myBet?.sips || 1 }; draftFor = `${g.race}:${s.me}`; }
    const changed = !g.myBet || g.myBet.pick !== draft.sleigh || g.myBet.sips !== draft.sips;
    const missing = s.players.filter((p) => p.connected && !g.bets[p.id]);
    const anyBets = Object.keys(g.bets).length > 0;
    return `
      <div class="turn">🛷 Race ${g.race}<span>${g.jockey ? 'Pick your sleigh' : 'Place your bets'} · ${routeName(g)} route</span></div>
      ${scene(s)}
      <div class="card sr-place">
        ${g.jockey ? '<p class="center muted">🛷 One rider per sleigh: taking one bets on it. Tap to fly, drop presents down the glowing chimneys.</p>' : ''}
        <div class="sr-pick">${SLEIGHS.map((h) => {
          const takenBy = g.jockey && backers(s, h.id).find((id) => id !== s.me);
          return `
          <button class="${draft.sleigh === h.id ? 'selected' : ''}" data-sr="sleigh" data-sleigh="${h.id}" ${takenBy ? 'disabled' : ''}>
            ${chip(h)}<span>${esc(h.name)}</span>
            <small>${backers(s, h.id).map((id) => PB.avatar(id, 'sm')).join('')}</small>
          </button>`;
        }).join('')}</div>
        <div class="ld-qty">
          <button class="secondary" data-sr="sips" data-step="-1" ${draft.sips <= 1 ? 'disabled' : ''}>−</button>
          <b>${draft.sips}</b>
          <button class="secondary" data-sr="sips" data-step="1" ${draft.sips >= g.maxBet ? 'disabled' : ''}>+</button>
        </div>
        <button data-act="bet" data-sleigh="${draft.sleigh || ''}" data-sips="${draft.sips}" ${draft.sleigh && changed ? '' : 'disabled'}>
          ${!draft.sleigh ? 'Pick a sleigh' : !changed
            ? `✓ ${PB.plural(g.myBet.sips, 'sip')} on ${esc(sleigh(g.myBet.pick).name)}`
            : `Bet ${PB.plural(draft.sips, 'sip')} on ${esc(sleigh(draft.sleigh).name)}`}
        </button>
        <p class="center muted">Lose: drink your bet${g.lastSips ? ` (last place: +${PB.plural(g.lastSips, 'sip')})` : ''}. Win: hand out ${g.multiplier === 2 ? 'double it' : 'your bet'}.</p>
      </div>
      ${g.myBet ? namePanel(s) : ''}
      ${missing.length ? `<p class="center muted">Still ${g.jockey ? 'picking' : 'betting'}: ${missing.map((p) => esc(name(p.id))).join(', ')}</p>` : ''}
      ${s.isHost
        ? `<button data-act="startRace" ${anyBets ? '' : 'disabled'} ${missing.length ? `data-confirm="${missing.length} still betting. Start anyway?"` : ''}>${anyBets ? '🔔 Start the race' : 'Waiting for bets'}</button>`
        : `<p class="center muted">${esc(name(s.hostId))} starts the race once everyone has bet</p>`}`;
  }

  // Rename the sleigh you've backed.
  function namePanel(s) {
    const h = sleigh(s.game.myBet.pick);
    if (naming.sleigh !== h.id) { naming.sleigh = h.id; naming.name = null; }
    if (!naming.open) return `<button class="secondary sr-name-open" data-sr="name-open">${chip(h)} ✏️ Rename ${esc(h.name)}</button>`;
    return `
      <div class="card sr-rename">
        <div class="sr-rename-row">
          <input id="sr-name" maxlength="18" value="${esc(naming.name ?? h.name)}" placeholder="Name" autocomplete="off">
          <button data-sr="name-save">Rename</button>
        </div>
        <button class="link" data-sr="name-close">Done</button>
      </div>`;
  }

  function raceScreen(s) {
    const g = s.game;
    const riding = !PB.isTV && g.jockey && g.myBet?.pick;
    return `
      <div class="turn">🛷 Race ${g.race}<span>${riding ? `You're flying ${esc(sleigh(riding).name)} · <b id="sr-place">${ordinal(placeOf(g, riding))}</b>` : 'And they\'re off!'}</span></div>
      ${scene(s)}
      ${riding ? `
        <div class="sr-controls">
          ${g.drops ? '<button class="sr-drop" id="sr-drop" aria-label="Drop a present">🎁<b>DROP</b><small>over a glowing chimney</small></button>' : ''}
          <button class="sr-tap" id="sr-tap" style="--sc:${sleigh(riding).color}" aria-label="Tap to urge your reindeer on">
            <span class="sr-tap-big">TAP!</span><span class="sr-tap-mult" id="sr-mult">×${g.mult[riding].toFixed(2)}</span><small>Tap fast to fly. Past ×2 it gets hard.</small>
          </button>
        </div>`
        : `<div class="card sr-standings" id="sr-standings">${standings(s)}</div>`}`;
  }

  function finishScreen(s) {
    const g = s.game;
    const h = sleigh(g.winner);
    const winners = backers(s, g.winner);
    const last = g.lastPlaceId && sleigh(g.lastPlaceId);
    return `
      <div class="drink win sr-winner"><div class="big">${chip(h)} ${esc(h.name)} wins!</div>
        <div class="sips">${winners.length ? `${g.jockey ? 'Flown' : 'Backed'} by ${winners.map((id) => esc(name(id))).join(', ')}` : 'Nobody backed them. Everyone drinks!'}</div>
        ${last ? `<div class="sr-last">🐌 Last place: ${esc(last.name)} (${backers(s, last.id).map((id) => esc(name(id))).join(', ')}) +${PB.plural(g.lastSips, 'sip')}</div>` : ''}</div>
      ${s.phase === 'payout' ? PB.handOut(s, `sr${g.race}`) : PB.raceDrinks(s)}
      ${s.isHost
        ? `<button data-act="nextRace" ${s.phase === 'payout' ? 'class="secondary" data-confirm="Some winners haven\'t handed out their sips. Start the next race anyway?"' : ''}>Next race</button>`
        : `<p class="center muted">${esc(name(s.hostId))} starts the next race…</p>`}
      ${scene(s)}
      <div class="card sr-standings">${standings(s)}</div>
      ${PB.feed(4)}`;
  }

  // Mid-race updates move things in place instead of redrawing the screen.
  function update(s) {
    const g = s.game;
    const svg = document.getElementById('sr-scene');
    if (!svg || svg.dataset.race !== String(g.race)) return false;
    follow(g);
    document.getElementById('sr-banner').textContent = bannerText(g);
    document.getElementById('sr-wrap').className = `sr-wrap ${g.gust > 0 ? 'tailwind' : g.gust < 0 ? 'headwind' : ''}`;
    SLEIGHS.forEach((h) => {
      const el = svg.querySelector(`[data-sl="${h.id}"]`);
      el.classList.toggle('frost', g.frost === h.id);
      el.classList.toggle('boost', !!g.boost[h.id]?.left && g.boost[h.id].factor > 1);
      el.classList.toggle('stall', !!g.boost[h.id]?.left && g.boost[h.id].factor < 1);
    });
    showDrop(g);
    const st = document.getElementById('sr-standings');
    if (st) st.innerHTML = standings(s);
    if (run.mine) {
      const m = document.getElementById('sr-mult');
      if (m) m.textContent = `×${g.mult[run.mine].toFixed(2)}`;
      const p = document.getElementById('sr-place');
      if (p) p.textContent = ordinal(placeOf(g, run.mine));
    }
    return true;
  }

  // A tap on the big button (as fast as the server takes them).
  let lastTap = 0;
  function tap(btn) {
    const now = performance.now();
    if (now - lastTap < 90) return;
    lastTap = now;
    PB.act('tap');
    navigator.vibrate?.(6);
    btn.classList.remove('pulse');
    void btn.offsetWidth;
    btn.classList.add('pulse');
  }

  let lastLand = null;

  PB.register('sleighRace', {
    reset() {
      Object.assign(run, { race: null, at: {}, from: {}, vel: {}, going: false, cam: null, mine: null, g: null, seenDrop: 0 });
      draft = null;
      draftFor = null;
      Object.assign(naming, { open: false, name: null, sleigh: null });
    },
    stage: '.sr-wrap',
    tvStage: '.sr-wrap, .sr-standings, .drink, .ar-bets, .ar-give, .center.muted',
    tvTable: false,
    tvLeft: '.sr-standings, .ar-bets, .ar-give, .center.muted',
    tvBanner: '.sr-winner',
    tv(s) {
      if (s.phase !== 'betting') return undefined;
      const g = s.game;
      setup(s);
      return `
        ${scene(s)}
        <div class="card sr-standings">${SLEIGHS.map((h) => {
          const ids = backers(s, h.id);
          return `<div class="sr-stand">${chip(h)}<span class="sr-name">${esc(h.name)}</span>
            <span class="sr-backers">${ids.map((id) => `${PB.avatar(id, 'sm')} <b>${g.bets[id].sips}</b>`).join(' ')}</span></div>`;
        }).join('')}</div>
        <p class="center muted">${g.jockey ? 'Pick a sleigh to fly on your phone' : 'Place your bets on your phones'} · ${routeName(g)} route</p>`;
    },
    sounds(prev, s) {
      if (s.game.winner && !prev.game.winner) return ['win'];
      if (s.phase === 'race' && prev.phase !== 'race') return ['bell'];
      const d = s.game.lastDrop;
      if (d && d.n !== prev.game.lastDrop?.n && d.hit && (PB.isTV || d.id === s.game.myBet?.pick)) return ['card'];
      return [];
    },
    render(s) {
      setup(s);
      if (document.activeElement?.id === 'sr-name' && s.phase === 'betting') return null;
      const land = PB.landscape();
      const turned = land !== lastLand;
      lastLand = land;
      if (!turned && s.phase === 'race' && document.getElementById('sr-scene')?.classList.contains('running') && update(s)) return null;
      if (s.phase !== 'race') run.seenDrop = s.game.lastDrop?.n || 0;
      if (s.phase === 'betting') return bettingScreen(s);
      if (s.phase === 'race') return raceScreen(s);
      if (s.phase === 'payout' || s.phase === 'results') return finishScreen(s);
      return '';
    },
    afterRender(s) {
      follow(s.game);
      const tapBtn = document.getElementById('sr-tap');
      tapBtn?.addEventListener('pointerdown', (e) => { e.preventDefault(); tap(tapBtn); });
      const dropBtn = document.getElementById('sr-drop');
      dropBtn?.addEventListener('pointerdown', (e) => { e.preventDefault(); PB.act('drop'); });
      document.getElementById('sr-name')?.addEventListener('input', (e) => { naming.name = e.target.value; });
      document.getElementById('sr-name')?.addEventListener('keydown', (e) => e.key === 'Enter' && document.querySelector('[data-sr="name-save"]').click());
      document.querySelectorAll('[data-sr]').forEach((b) => {
        b.onclick = () => {
          const what = b.dataset.sr;
          if (what === 'sleigh') {
            draft.sleigh = b.dataset.sleigh;
            // Riders: taking a sleigh is your bet on it, the least there is, placed straight away
            // (a bet you'd made keeps its size); raise it below.
            if (s.game.jockey) {
              draft.sips = s.game.myBet?.sips || 1;
              PB.act('bet', { sleigh: draft.sleigh });
            }
          } else if (what === 'sips') draft.sips = Math.min(s.game.maxBet, Math.max(1, draft.sips + Number(b.dataset.step)));
          else if (what === 'name-open') naming.open = true;
          else if (what === 'name-close') naming.open = false;
          else if (what === 'name-save') {
            const n = document.getElementById('sr-name').value.trim();
            if (n) PB.act('style', { name: n });
            naming.name = null;
            return;
          }
          PB.rerender();
        };
      });
    },
  });

  // The sleighs as this screen draws them (colours: their riders'), and whose this phone's is.
  function setup(s) {
    const g = s.game;
    SLEIGHS = g.sleighs.map((h) => ({ ...h, base: h.color }));
    SLEIGHS.forEach((h) => { h.color = colorOf(g, h.id); });
    run.mine = !PB.isTV && !PB.passAndPlay && g.jockey ? g.myBet?.pick || null : null;
  }

  // ---------- Styles ----------
  // (Kept with the game rather than in style.css.)
  if (!document.getElementById('sr-style')) {
    const css = document.createElement('style');
    css.id = 'sr-style';
    css.textContent = `
.sr-wrap { border-radius: 18px; overflow: hidden; background: #070b24; box-shadow: inset 0 0 0 3px rgba(0,0,0,0.3); position: relative; }
.sr-scene { display: block; width: 100%; height: auto; }
.sr-map { display: block; width: 100%; height: auto; background: #0d1233; }
.sr-map-flag { font-size: 12px; text-anchor: end; }
.sr-twinkle { animation: sr-twinkle 2.6s ease-in-out infinite; }
@keyframes sr-twinkle { 50% { opacity: 0.25; } }
.sr-nose-glow { animation: sr-twinkle 1.2s ease-in-out infinite; }
.sr-finish-label { fill: #fff4c0; font-size: 9px; font-weight: 900; letter-spacing: 1px; }
.sr-banner { fill: #fff8ee; font-size: 14px; font-weight: 800; text-anchor: middle; paint-order: stroke; stroke: rgba(7,11,36,0.8); stroke-width: 3px; }
.sr-snow circle { fill: #fff; opacity: 0.85; animation: sr-fall 8s linear infinite; }
@keyframes sr-fall { from { transform: translate(0, 0); } to { transform: translate(-50px, 300px); } }
.sr-chimney .sr-halo, .sr-chimney .sr-mouth { animation: sr-twinkle 1.8s ease-in-out infinite; }
.sr-chimney.done .sr-halo, .sr-chimney.done .sr-beam, .sr-chimney.done .sr-mouth { display: none; }
.sr-leg { transform-box: fill-box; transform-origin: 50% 0; }
.sr-scene.running .sr-leg { animation: sr-leg 0.3s ease-in-out infinite alternate; }
.sr-scene.running .sr-leg.b { animation-delay: -0.15s; }
.sr-scene.running .sr-leg.f.far { animation-delay: -0.07s; }
.sr-scene.running .sr-leg.b.far { animation-delay: -0.22s; }
@keyframes sr-leg { from { transform: rotate(50deg); } to { transform: rotate(-40deg); } }
.sr-scene.running .sr-bob { animation: sr-bob 0.6s ease-in-out infinite alternate; }
@keyframes sr-bob { from { transform: translateY(1.2px); } to { transform: translateY(-1.6px); } }
.sr-tag text { fill: #0c0e1a; font-size: 7px; font-weight: 900; text-anchor: middle; dominant-baseline: central; }
.sr-sleigh.off { opacity: 0.55; }
.sr-sleigh.mine .sr-tag circle { stroke: #fff; stroke-width: 1.4; }
.sr-aura { fill: #9fdcff; opacity: 0; transition: opacity 0.3s; }
.sr-sleigh.frost .sr-aura { opacity: 0.35; }
.sr-ice { display: none; fill: #cfefff; font-size: 11px; text-anchor: middle; }
.sr-sleigh.frost .sr-ice { display: block; }
.sr-sleigh.frost .sr-bob { filter: saturate(0.4) brightness(1.3); }
.sr-trail { display: none; }
.sr-trail circle { fill: #ffd23f; animation: sr-twinkle 0.4s ease-in-out infinite; }
.sr-sleigh.boost .sr-trail { display: block; }
.sr-sleigh.stall .sr-bob { opacity: 0.6; }
.sr-sleigh.won .sr-tag circle { stroke: #ffd23f; stroke-width: 2; }
.sr-wind { display: none; }
.sr-wind path { stroke: rgba(230,240,255,0.55); stroke-width: 1.4; stroke-linecap: round; }
.sr-wrap.tailwind .sr-wind, .sr-wrap.headwind .sr-wind { display: block; }
.sr-wrap.tailwind .sr-wind path { animation: sr-tail 0.9s linear infinite; }
.sr-wrap.headwind .sr-wind path { animation: sr-head 0.9s linear infinite; }
@keyframes sr-tail { from { transform: translateX(-60px); } to { transform: translateX(${W + 20}px); } }
@keyframes sr-head { from { transform: translateX(${W + 20}px); } to { transform: translateX(-60px); } }
.sr-gift { animation: sr-gift 0.55s ease-in forwards; }
@keyframes sr-gift { from { transform: translateY(0); } to { transform: translateY(var(--fall)); opacity: 0.2; } }
.sr-burst { opacity: 0; animation: sr-burst 0.7s ease-out 0.5s forwards; transform-box: fill-box; transform-origin: center; }
@keyframes sr-burst { 0% { opacity: 1; scale: 0.3; } 100% { opacity: 0; scale: 1.6; } }
.sr-pop { fill: #ffd23f; font-size: 11px; font-weight: 900; text-anchor: middle; opacity: 0; paint-order: stroke; stroke: rgba(7,11,36,0.85); stroke-width: 3px; animation: sr-pop 1.3s ease-out 0.45s forwards; }
.sr-pop.miss { fill: #cfd6e6; }
@keyframes sr-pop { 0% { opacity: 1; transform: translateY(0); } 100% { opacity: 0; transform: translateY(-16px); } }
.sr-chip { display: inline-flex; align-items: flex-end; flex: none; gap: 1px; }
.sr-chip svg { width: 52px; height: 20px; }
.sr-chip b { font-size: 0.75rem; font-weight: 900; line-height: 1; -webkit-text-stroke: 0.4px rgba(0,0,0,0.5); }
.sr-place { gap: 12px; }
.sr-pick { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.sr-pick button { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 8px; background: var(--card-2); color: var(--text); border: 2px solid transparent; text-align: left; font-size: 0.85rem; }
.sr-pick button > span:not(.sr-chip):not(.av) { flex: 1; min-width: 5em; font-weight: 700; }
.sr-pick button small { display: flex; gap: 2px; }
.sr-pick button.selected { border-color: var(--accent); }
.sr-pick button:disabled { opacity: 0.4; }
.sr-standings { gap: 6px; }
.sr-stand { display: flex; align-items: center; gap: 8px; }
.sr-stand.won { font-weight: 800; }
.sr-pos { width: 18px; text-align: center; color: var(--muted); }
.sr-name { flex: 1; font-weight: 600; }
.sr-state { color: var(--muted); font-variant-numeric: tabular-nums; }
.sr-backers { display: flex; gap: 2px; align-items: center; }
.sr-winner .big { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
.sr-winner .sr-chip svg { width: 80px; height: 30px; }
.sr-last { margin-top: 6px; font-size: 0.9rem; opacity: 0.9; }
.sr-rename { gap: 8px; }
.sr-rename-row { display: flex; gap: 8px; }
.sr-rename-row input { flex: 1; min-width: 0; }
.sr-name-open { display: flex; align-items: center; justify-content: center; gap: 8px; }
.sr-controls { display: grid; gap: 10px; }
.sr-drop { display: flex; align-items: center; justify-content: center; gap: 10px; padding: 14px; font-size: 1.6rem; background: #3a2f22; color: #d8c8a8; border: 3px solid transparent; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.sr-drop b { font-size: 1.3rem; letter-spacing: 2px; }
.sr-drop small { font-size: 0.75rem; opacity: 0.8; }
.sr-drop.ready { background: #f4b63a; color: #2a1600; border-color: #fff2c0; box-shadow: 0 0 22px rgba(255,200,80,0.7); animation: sr-ready 0.5s ease-in-out infinite alternate; }
@keyframes sr-ready { to { transform: scale(1.03); } }
.sr-tap { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 34vh; border-radius: 24px; font-size: 1rem; background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--sc) 70%, #fff 10%), color-mix(in srgb, var(--sc) 60%, #000 40%)); color: #fff; text-shadow: 0 2px 4px rgba(0,0,0,0.5); touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.sr-tap-big { font-size: 3.4rem; font-weight: 900; letter-spacing: 3px; }
.sr-tap-mult { font-size: 1.6rem; font-weight: 800; font-variant-numeric: tabular-nums; }
.sr-tap small { opacity: 0.85; }
.sr-tap.pulse { animation: sr-pulse 0.15s ease-out; }
@keyframes sr-pulse { 50% { transform: scale(0.97); filter: brightness(1.2); } }
@media (prefers-reduced-motion: reduce) { .sr-scene.running .sr-leg, .sr-scene.running .sr-bob, .sr-snow circle, .sr-twinkle { animation: none; } }
`;
    document.head.append(css);
  }
})();
