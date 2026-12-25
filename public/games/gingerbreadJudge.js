// Screens for Gingerbread Judge. Server logic: games/gingerbreadJudge.js
//
// The cookie itself (a blank gingerbread person) is one SVG, shown the same everywhere: under the
// pad as you ice it, and under every cookie on the tray. What's sent is only the icing, a
// see-through PNG laid over it.
(() => {
  const { esc, name } = PB;

  // ---------- The blank cookie ----------

  const LIMBS = [[200, 176, 200, 236, 112], [200, 188, 88, 196, 72], [200, 188, 312, 196, 72], [186, 236, 140, 330, 76], [214, 236, 260, 330, 76]];
  const limbs = (stroke, extra, dx = 0, dy = 0) => LIMBS.map(([x1, y1, x2, y2, w]) =>
    `<line x1="${x1 + dx}" y1="${y1 + dy}" x2="${x2 + dx}" y2="${y2 + dy}" stroke="${stroke}" stroke-width="${w + extra}"/>`).join('');
  // A few darker flecks of spice, always in the same places.
  const flecks = Array.from({ length: 26 }, (_, i) => {
    const a = i * 2.39996;
    const r = 18 + ((i * 37) % 90);
    const [x, y] = [200 + Math.cos(a) * r * 0.9, 205 + Math.sin(a) * r * 1.15];
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${1.2 + (i % 3) * 0.5}" fill="#8f5022" opacity=".45"/>`;
  }).join('');
  const COOKIE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
    <defs><radialGradient id="b" gradientUnits="userSpaceOnUse" cx="200" cy="175" r="215"><stop offset="0" stop-color="#dc9a55"/><stop offset=".65" stop-color="#c57d3d"/><stop offset="1" stop-color="#a8622a"/></radialGradient>
      <clipPath id="c"><g stroke-linecap="round">${limbs('#000', 0)}</g><circle cx="200" cy="98" r="56"/></clipPath></defs>
    <g stroke-linecap="round" fill="none">
      ${limbs('rgba(70,35,10,.28)', 12, 5, 9)}<circle cx="205" cy="107" r="62" fill="rgba(70,35,10,.28)"/>
      ${limbs('#8a4a1e', 10)}<circle cx="200" cy="98" r="61" fill="#8a4a1e"/>
      ${limbs('url(#b)', 0)}<circle cx="200" cy="98" r="56" fill="url(#b)"/>
    </g><g clip-path="url(#c)">${flecks}</g></svg>`;
  const COOKIE_URL = `url("data:image/svg+xml,${encodeURIComponent(COOKIE_SVG.replace(/\s+/g, ' '))}")`;

  // ---------- Styles (this game's own) ----------

  const CSS = `
  .gj-theme { text-align: center; font-size: 1.3rem; font-weight: 800; line-height: 1.2; padding: 10px 12px; border-radius: 14px; background: var(--card); box-shadow: 0 4px 14px rgba(0,0,0,.3); }
  .gj-theme small { display: block; font-size: 0.8rem; font-weight: 600; color: var(--muted); letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 2px; }
  .gj-pad { position: relative; width: 100%; max-width: 440px; margin: 0 auto; aspect-ratio: 1; border-radius: 20px;
    background: ${COOKIE_URL} center / 100% 100% no-repeat, radial-gradient(ellipse at 50% 40%, #f6ebd3, #e7d4ad);
    box-shadow: 0 0 0 8px #9aa1a9, 0 0 0 10px #5d636b, 0 10px 26px rgba(0,0,0,.45), inset 0 0 18px rgba(120,80,30,.25); }
  .gj-pad canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; border-radius: 20px; }
  .gj-pad.stamping canvas { cursor: copy; }
  .gj-kit { display: flex; flex-direction: column; gap: 8px; margin-top: 10px; }
  .gj-palette { display: flex; justify-content: center; gap: 7px; flex-wrap: wrap; }
  .gj-swatch { width: 36px; height: 36px; padding: 0; border-radius: 50%; border: 3px solid var(--card-2); flex: none; box-shadow: inset 0 -4px 6px rgba(0,0,0,.25), inset 0 3px 4px rgba(255,255,255,.45); }
  .gj-swatch.on { border-color: var(--accent); transform: scale(1.15); }
  .gj-tools { display: grid; grid-template-columns: 1fr 1fr auto auto; gap: 6px; }
  .gj-tools button, .gj-stamps button { padding: 9px 6px; font-size: 0.88rem; border: 2px solid transparent; }
  .gj-tools button.on, .gj-stamps button.on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 22%, var(--card-2)); }
  .gj-stamps { display: grid; grid-template-columns: repeat(5, 1fr); gap: 6px; }
  .gj-stamps button { display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 0.7rem; }
  .gj-stamps canvas { width: 34px; height: 34px; }
  .gj-sent { display: flex; flex-direction: column; align-items: center; gap: 10px; }
  .gj-sent .gj-cookie { width: min(70vw, 260px); }
  .gj-cookie { position: relative; aspect-ratio: 1; background: ${COOKIE_URL} center / 100% 100% no-repeat; }
  .gj-cookie img { position: absolute; inset: 0; width: 100%; height: 100%; }
  /* The baking tray: a steel rim round baking paper, the cookies on it. */
  .gj-tray { padding: 12px; border-radius: 18px; background: linear-gradient(160deg, #b9c0c8, #7d848d 55%, #5e646c);
    box-shadow: 0 10px 26px rgba(0,0,0,.45), inset 0 2px 2px rgba(255,255,255,.5), inset 0 -3px 4px rgba(0,0,0,.35); }
  .gj-paper { display: grid; grid-template-columns: repeat(var(--cols, 2), 1fr); gap: 6px; padding: 8px; border-radius: 10px;
    background: radial-gradient(ellipse at 40% 30%, #f8efdc, #ead9b5); box-shadow: inset 0 0 14px rgba(110,70,20,.3); }
  .gj-spot { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 2px; border-radius: 14px; border: 3px solid transparent; background: none; color: #4a2a14; font: inherit; }
  .gj-spot .gj-cookie { width: 100%; }
  .gj-spot.selected { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 18%, transparent); }
  .gj-spot:disabled { opacity: 1; }
  .gj-spot .gj-num { position: absolute; top: 4px; left: 6px; width: 1.6em; height: 1.6em; border-radius: 50%; display: grid; place-items: center; font-size: 0.8rem; font-weight: 900; background: #fffaf0; color: #7a4620; box-shadow: 0 1px 3px rgba(0,0,0,.3); }
  .gj-spot .gj-yours { position: absolute; top: 4px; right: 4px; padding: 2px 7px; border-radius: 999px; font-size: 0.7rem; font-weight: 800; background: #7a4620; color: #fff6e6; }
  .gj-spot .gj-who { display: flex; align-items: center; gap: 4px; font-size: 0.8rem; font-weight: 800; max-width: 100%; }
  .gj-spot .gj-who span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .gj-stars { color: #e3a60e; font-size: 0.95rem; letter-spacing: 1px; min-height: 1.2em; text-shadow: 0 1px 0 rgba(90,50,0,.35); }
  .gj-stars .none { color: #9a7a5e; font-size: 0.72rem; letter-spacing: 0; text-shadow: none; }
  .gj-spot.won { border-color: #e3a60e; background: rgba(255,214,90,.25); }
  .gj-spot.won::after { content: '👑'; position: absolute; top: -14px; left: 50%; transform: translateX(-50%) rotate(-8deg); font-size: 1.5rem; }
  .gj-tag { font-size: 0.72rem; font-weight: 800; color: #2f7a3e; }
  .gj-tag.zero { color: #9a7a5e; }
  .gj-theme-small { font-size: 0.68rem; color: #8a6a4c; text-align: center; line-height: 1.15; }
  .gj-result { text-align: center; display: flex; flex-direction: column; gap: 4px; }
  .gj-result b { font-size: 1.15rem; }
  .gj-points li .count { font-weight: 900; }
  .gj-points li .gj-plus { color: var(--muted); font-size: 0.85rem; margin-left: auto; margin-right: 8px; }

  /* ----- The TV: a cosy bakery ----- */
  #tv-center:has(.gj-kitchen) { width: 60rem; }
  .tv-game:has(.gj-kitchen) { grid-template-columns: minmax(0, 1fr) 13rem; }
  .tv-wide:has(.gj-kitchen) { grid-template-columns: 15rem minmax(0, 1fr); }
  .tv-wide:has(.gj-kitchen) > * { min-width: 0; }
  #tv-center > .gj-turn { display: none; }
  #tv-left:has(.gj-card) { width: 320px; }
  .gj-kitchen { position: relative; border-radius: 2rem; padding: 3.2rem 2.4rem 2.6rem; overflow: hidden; color: #4a2a14;
    background:
      radial-gradient(ellipse 70% 55% at 50% 0%, rgba(255,214,150,.55), transparent 70%),
      linear-gradient(transparent 78%, rgba(0,0,0,.12) 78.4%, transparent 79%),
      repeating-linear-gradient(0deg, transparent 0 46px, rgba(160,120,80,.28) 46px 48px),
      repeating-linear-gradient(90deg, transparent 0 94px, rgba(160,120,80,.22) 94px 96px),
      linear-gradient(#f7ecd7, #efdfc2);
    box-shadow: 0 1.6rem 3.5rem rgba(0,0,0,.6), inset 0 0 4rem rgba(120,70,20,.25); }
  /* The worktop along the bottom, in warm wood. */
  .gj-kitchen::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 24%; z-index: 0;
    background: repeating-linear-gradient(90deg, rgba(0,0,0,.05) 0 3px, transparent 3px 60px), linear-gradient(#b77a45, #8d5528 30%, #6e3f1c);
    box-shadow: 0 -0.35rem 0 #d9a46e, 0 -0.5rem 1rem rgba(0,0,0,.25); }
  .gj-kitchen > * { position: relative; z-index: 1; }
  /* Bunting across the top; at Christmas, a string of fairy lights and holly instead. */
  .gj-bunting { position: absolute; top: 0; left: 0; right: 0; height: 2.4rem; z-index: 2;
    background: conic-gradient(from 150deg at 50% 0, var(--c1) 0 60deg, transparent 60deg) 0 0 / 3.4rem 2.2rem repeat-x; }
  .gj-bunting { --c1: #d9534f; }
  .gj-bunting::after { content: ''; position: absolute; inset: 0; background: conic-gradient(from 150deg at 50% 0, #f3c44e 0 60deg, transparent 60deg) 1.7rem 0 / 3.4rem 2.2rem repeat-x; }
  .gj-xmas .gj-bunting { height: 2.6rem; background:
      radial-gradient(circle at 50% 70%, #ff4d4d 0 0.38rem, transparent 0.42rem) 0 0 / 6rem 2.4rem repeat-x,
      radial-gradient(circle at 50% 70%, #ffd34d 0 0.38rem, transparent 0.42rem) 1.5rem 0 / 6rem 2.4rem repeat-x,
      radial-gradient(circle at 50% 70%, #5fd38a 0 0.38rem, transparent 0.42rem) 3rem 0 / 6rem 2.4rem repeat-x,
      radial-gradient(circle at 50% 70%, #6fb6ff 0 0.38rem, transparent 0.42rem) 4.5rem 0 / 6rem 2.4rem repeat-x,
      radial-gradient(ellipse 52% 60% at 50% 0, transparent 0 1.05rem, #1f5b32 1.05rem 1.3rem, transparent 1.35rem) 0 0 / 1.5rem 2rem repeat-x; }
  .gj-xmas .gj-bunting::after { background: none; filter: none; }
  .gj-xmas .gj-bunting { filter: drop-shadow(0 0 0.35rem rgba(255,220,120,.7)); animation: gj-twinkle 2.4s ease-in-out infinite; }
  @keyframes gj-twinkle { 50% { filter: drop-shadow(0 0 0.15rem rgba(255,220,120,.3)); } }
  .gj-sign { display: flex; justify-content: center; align-items: center; gap: 1rem; font-size: 1.1rem; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; color: #8a4a1e; margin-bottom: 1rem; }
  .gj-sign::before, .gj-sign::after { content: ''; flex: 0 0 4rem; height: 2px; background: currentColor; opacity: .4; }
  .gj-kitchen .gj-tray { margin: 0 auto; }
  .gj-kitchen .gj-paper { gap: 1rem; padding: 1.2rem; }
  .gj-kitchen .gj-spot { font-size: 1.25rem; }
  .gj-kitchen .gj-spot .gj-who { font-size: 1.15rem; }
  .gj-kitchen .gj-stars { font-size: 1.5rem; }
  .gj-kitchen .gj-tag { font-size: 1rem; }
  .gj-kitchen .gj-theme-small { font-size: 0.95rem; }
  .gj-kitchen .gj-spot .gj-num { font-size: 1.1rem; }
  .gj-big { width: 26rem; margin: 0 auto; }
  .gj-big .gj-paper { padding: 1.2rem; }
  .gj-oven { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.8rem; margin-top: 1.4rem; }
  .gj-oven div { display: flex; align-items: center; gap: 0.5rem; padding: 0.4rem 0.9rem 0.4rem 0.4rem; border-radius: 999px; background: rgba(255,250,240,.9); color: #4a2a14; font-weight: 700; box-shadow: 0 0.3rem 0.8rem rgba(0,0,0,.25); }
  .gj-oven div.done { background: #fff3c4; box-shadow: 0 0 0 0.2rem #e3a60e, 0 0.3rem 0.8rem rgba(0,0,0,.25); }
  .gj-oven b { font-size: 1.1rem; }
  /* The recipe card, on the left: the round, the theme, the clock. */
  .gj-card { position: relative; padding: 2.1rem 1.4rem 1.4rem; border-radius: 0.8rem; color: #4a2a14; transform: rotate(-1.5deg);
    background: repeating-linear-gradient(transparent 0 1.9rem, rgba(90,130,200,.25) 1.9rem 2rem) 0 3.4rem / 100% calc(100% - 3.4rem) no-repeat, #fffaf0;
    box-shadow: 0 1rem 2rem rgba(0,0,0,.45); }
  .gj-card::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 1.2rem; border-radius: 0.8rem 0.8rem 0 0;
    background: repeating-conic-gradient(#c8302f 0 25%, #f7e3e1 0 50%) 0 0 / 1.2rem 1.2rem; opacity: .9; }
  .gj-card small { display: block; font-size: 0.85rem; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: #a0522d; }
  .gj-card .gj-card-theme { font-size: 1.7rem; font-weight: 900; line-height: 1.15; margin: 0.3rem 0 0.8rem; }
  .gj-card p { margin: 0.4rem 0; font-size: 1.05rem; }
  .gj-card .timer { font-size: 1.6rem; font-weight: 900; color: #b3261e; }
  .gj-card .gj-champ { font-size: 1.5rem; font-weight: 900; }
  .gj-card ol { margin: 0.4rem 0 0; padding-left: 1.4rem; font-size: 1.05rem; }
  main.ls .gj-pad { width: auto; height: calc(100dvh - 140px); max-width: 100%; }
  `;
  if (!document.getElementById('gj-style')) document.head.insertAdjacentHTML('beforeend', `<style id="gj-style">${CSS}</style>`);

  // ---------- Helpers ----------

  // Names in a sentence: everyone's own (PB.name says "You" for yourself).
  const realName = (id) => PB.state.players.find((p) => p.id === id)?.name ?? '???';
  const names = (ids) => ids.map((id) => esc(realName(id))).join(' & ');
  const pts = (n) => `${n} pt${n === 1 ? '' : 's'}`;
  const stars = (n) => (n ? `<span class="gj-stars">${'★'.repeat(n)}</span>` : '<span class="gj-stars"><span class="none">no votes</span></span>');
  // How many cookies across the tray: big enough to judge on a phone; one row of up to four on the TV.
  const cols = (n, tv) => (tv ? (n <= 4 ? Math.max(2, n) : n <= 6 ? 3 : 4) : n <= 4 ? 2 : 3);
  const xmas = (s) => /christmas/.test(`${s.look || ''} ${s.style || ''}`);
  const moveOn = (s, label) => (s.isHost && !PB.passAndPlay ? `<button class="link" data-act="moveOn" data-confirm="Move on without the stragglers?">${label}</button>` : '');
  const themeBox = (g) => `<div class="gj-theme"><small>Round ${g.round} of ${g.rounds} · the theme</small>${esc(g.theme)}</div>`;
  const cookie = (src, alt = 'A cookie') => `<div class="gj-cookie">${src ? `<img src="${esc(src)}" alt="${esc(alt)}">` : ''}</div>`;

  // One cookie's place on the tray: to vote for while judging, with its baker and stars after.
  function spot(s, c, { tv = false } = {}) {
    const g = s.game;
    const r = g.result;
    if (!r) {
      const inner = `${cookie(c.image)}<span class="gj-num">${c.i + 1}</span>${c.mine && !tv ? '<span class="gj-yours">Yours</span>' : ''}`;
      if (tv) return `<div class="gj-spot">${inner}</div>`;
      const can = g.canVote && !c.mine;
      return `<button class="gj-spot ${g.myVote === c.i ? 'selected' : ''}" ${can ? `data-act="vote" data-i="${c.i}"` : 'disabled'}>${inner}</button>`;
    }
    const won = r.winners.includes(c.by);
    const got = r.earned[c.by] || 0;
    return `<div class="gj-spot ${won ? 'won' : ''}">
      ${cookie(c.image, `${name(c.by)}'s cookie`)}
      <span class="gj-who">${PB.avatar(c.by, 'sm')}<span>${esc(name(c.by))}</span></span>
      ${stars(c.votes)}
      <span class="gj-tag ${got ? '' : 'zero'}">+${pts(got)}</span></div>`;
  }

  const tray = (s, list, opts = {}) => `<div class="gj-tray"><div class="gj-paper" style="--cols:${cols(list.length, opts.tv)}">${list.map((c) => spot(s, c, opts)).join('')}</div></div>`;

  // ---------- The pad ----------

  const ICING = { white: '#fdfbf4', red: '#e0303a', green: '#2f9e4f', pink: '#ff8fc0', blue: '#4aa3ff', yellow: '#ffd23f', brown: '#5a3220' };
  const STAMPS = [['gumdrop', 'Gumdrop'], ['cane', 'Candy cane'], ['heart', 'Heart'], ['star', 'Star'], ['cherry', 'Cherry']];
  const SIZE = 400;
  const pad = { items: [], color: ICING.white, width: 7, tool: 'pipe', key: null, sentImage: null, autoSent: null };

  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16);
    const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };

  // A line of piped icing: a soft shadow, the icing, and a glint along the top.
  function pipe(c, st) {
    const trace = (dx, dy) => {
      c.beginPath();
      st.points.forEach(([x, y], i) => (i ? c.lineTo(x + dx, y + dy) : c.moveTo(x + dx, y + dy)));
      if (st.points.length === 1) c.lineTo(st.points[0][0] + dx + 0.1, st.points[0][1] + dy);
      c.stroke();
    };
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(60,25,5,.35)';
    c.lineWidth = st.width + 2;
    trace(1.5, 2.5);
    c.strokeStyle = st.color;
    c.lineWidth = st.width;
    trace(0, 0);
    c.strokeStyle = st.color === ICING.white ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.42)';
    c.lineWidth = Math.max(1.5, st.width * 0.3);
    trace(-st.width * 0.17, -st.width * 0.17);
  }

  // A sweet pressed into the icing, centred on (x, y); `k` scales it (the buttons' little ones).
  function stamp(c, type, x, y, color, k = 1) {
    const s = 20 * k;
    c.save();
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.shadowColor = 'rgba(60,25,5,.4)';
    c.shadowBlur = 3 * k;
    c.shadowOffsetY = 2 * k;
    const gloss = (gx, gy, rx, ry) => {
      c.shadowColor = 'transparent';
      c.fillStyle = 'rgba(255,255,255,.55)';
      c.beginPath();
      c.ellipse(gx, gy, rx, ry, -0.5, 0, Math.PI * 2);
      c.fill();
    };
    if (type === 'gumdrop') {
      const grad = c.createLinearGradient(x, y - s, x, y + s * 0.6);
      grad.addColorStop(0, shade(color, 1.1));
      grad.addColorStop(1, shade(color, 0.72));
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(x - s * 0.95, y + s * 0.6);
      c.bezierCurveTo(x - s * 1.05, y - s * 1.15, x + s * 1.05, y - s * 1.15, x + s * 0.95, y + s * 0.6);
      c.quadraticCurveTo(x, y + s * 0.85, x - s * 0.95, y + s * 0.6);
      c.fill();
      c.shadowColor = 'transparent';
      c.fillStyle = 'rgba(255,255,255,.8)';
      for (const [dx, dy] of [[-0.4, 0.1], [0.3, -0.2], [0.05, 0.35], [0.5, 0.3], [-0.15, -0.45]]) c.fillRect(x + dx * s, y + dy * s, 1.6 * k, 1.6 * k);
      gloss(x - s * 0.38, y - s * 0.4, s * 0.22, s * 0.12);
    } else if (type === 'cane') {
      const hook = () => {
        c.beginPath();
        c.moveTo(x + s * 0.4, y + s * 1.05);
        c.lineTo(x + s * 0.4, y - s * 0.35);
        c.arc(x, y - s * 0.35, s * 0.4, 0, Math.PI, true);
        c.lineTo(x - s * 0.4, y - s * 0.05);
        c.stroke();
      };
      c.strokeStyle = '#7a1418';
      c.lineWidth = s * 0.46;
      hook();
      c.shadowColor = 'transparent';
      c.strokeStyle = '#fffaf3';
      c.lineWidth = s * 0.34;
      hook();
      c.strokeStyle = '#e0303a';
      c.lineCap = 'butt';
      c.setLineDash([s * 0.22, s * 0.22]);
      hook();
    } else if (type === 'heart') {
      c.fillStyle = color;
      c.strokeStyle = shade(color, 0.7);
      c.lineWidth = 2 * k;
      c.beginPath();
      c.moveTo(x, y + s * 0.85);
      c.bezierCurveTo(x - s * 1.25, y, x - s * 0.75, y - s * 1.05, x, y - s * 0.4);
      c.bezierCurveTo(x + s * 0.75, y - s * 1.05, x + s * 1.25, y, x, y + s * 0.85);
      c.fill();
      c.shadowColor = 'transparent';
      c.stroke();
      gloss(x - s * 0.45, y - s * 0.35, s * 0.2, s * 0.11);
    } else if (type === 'star') {
      c.fillStyle = color;
      c.strokeStyle = shade(color, 0.7);
      c.lineWidth = 2 * k;
      c.beginPath();
      for (let p = 0; p < 10; p++) {
        const r = p % 2 ? s * 0.45 : s;
        const a = -Math.PI / 2 + (p * Math.PI) / 5;
        c[p ? 'lineTo' : 'moveTo'](x + r * Math.cos(a), y + r * Math.sin(a));
      }
      c.closePath();
      c.fill();
      c.shadowColor = 'transparent';
      c.stroke();
      gloss(x - s * 0.2, y - s * 0.3, s * 0.16, s * 0.09);
    } else if (type === 'cherry') {
      c.strokeStyle = '#3f7a2a';
      c.lineWidth = 2.4 * k;
      c.beginPath();
      c.moveTo(x - s * 0.1, y);
      c.quadraticCurveTo(x, y - s * 0.8, x + s * 0.45, y - s * 1.0);
      c.stroke();
      c.fillStyle = '#4fae3a';
      c.beginPath();
      c.ellipse(x + s * 0.5, y - s * 0.75, s * 0.3, s * 0.14, 0.6, 0, Math.PI * 2);
      c.fill();
      const grad = c.createRadialGradient(x - s * 0.35, y + s * 0.1, s * 0.1, x - s * 0.1, y + s * 0.35, s * 0.7);
      grad.addColorStop(0, '#ff5a63');
      grad.addColorStop(1, '#a10d1b');
      c.fillStyle = grad;
      c.beginPath();
      c.arc(x - s * 0.1, y + s * 0.35, s * 0.62, 0, Math.PI * 2);
      c.fill();
      gloss(x - s * 0.35, y + s * 0.12, s * 0.16, s * 0.09);
    }
    c.restore();
  }

  function redraw(canvas) {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, SIZE, SIZE);
    for (const it of pad.items) {
      if (it.stamp) stamp(c, it.stamp, it.x, it.y, it.color);
      else pipe(c, it);
    }
  }

  // The little sweets on the stamp buttons, in the icing colour picked.
  function drawStampButtons() {
    document.querySelectorAll('canvas[data-gj-preview]').forEach((cv) => {
      const c = cv.getContext('2d');
      c.clearRect(0, 0, cv.width, cv.height);
      stamp(c, cv.dataset.gjPreview, cv.width / 2, cv.height / 2 + 2, pad.color, 1.15);
    });
  }

  function setupPad() {
    const canvas = document.getElementById('gj-canvas');
    if (!canvas) return;
    redraw(canvas);
    drawStampButtons();
    const at = (e) => {
      const r = canvas.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
    };
    let line = null;
    canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const [x, y] = at(e);
      if (pad.tool !== 'pipe') {
        pad.items.push({ stamp: pad.tool, x, y, color: pad.color });
        redraw(canvas);
        return;
      }
      canvas.setPointerCapture(e.pointerId);
      line = { color: pad.color, width: pad.width, points: [[x, y]] };
      pad.items.push(line);
      redraw(canvas);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!line) return;
      line.points.push(at(e));
      redraw(canvas);
    });
    const end = () => { line = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
  }

  function send() {
    const canvas = document.getElementById('gj-canvas');
    if (!canvas || !pad.items.length) return;
    redraw(canvas);
    pad.sentImage = canvas.toDataURL('image/png');
    PB.act('cookie', { image: pad.sentImage });
  }

  // When the clock's nearly out, whatever's on the pad goes in by itself: nobody loses a cookie for
  // not tapping Send in time.
  setInterval(() => {
    const s = PB.state;
    if (s?.gameType !== 'gingerbreadJudge' || s.phase !== 'decorate' || PB.isTV || !s.deadline) return;
    if (s.deadline - PB.now() > 2500 || s.game.sent || s.game.timedOut || !pad.items.length) return;
    const key = `${s.game.round}:${s.me}`;
    if (pad.key !== key || pad.autoSent === key) return;
    pad.autoSent = key;
    send();
  }, 250);

  const progress = (s) => `${s.game.done.length} / ${s.players.filter((p) => p.connected).length} cookies in`;

  function decorateScreen(s) {
    const g = s.game;
    const key = `${g.round}:${s.me}`;
    if (pad.key !== key) Object.assign(pad, { items: [], key, sentImage: null, tool: 'pipe' });
    const top = `<div class="turn">🍪 Decorate your gingerbread<span>${g.onePhone ? `${esc(realName(s.me))}’s turn ` : ''}${PB.timer()}</span></div>${themeBox(g)}`;
    if (g.sent || g.timedOut) {
      return `${top}
        <div class="card gj-sent">${g.sent ? `${cookie(pad.sentImage)}<p>✓ In the oven. Lovely work.</p>` : '<p>⏱ Out of time: no cookie this round.</p>'}</div>
        <p class="center muted" id="gj-progress">${progress(s)}</p>
        ${moveOn(s, 'Judge now')}`;
    }
    return `${top}
      <div class="gj-pad ${pad.tool !== 'pipe' ? 'stamping' : ''}"><canvas id="gj-canvas" width="${SIZE}" height="${SIZE}"></canvas></div>
      <div class="gj-kit">
        <div class="gj-palette">${Object.entries(ICING).map(([n, c]) => `<button class="gj-swatch ${pad.color === c ? 'on' : ''}" data-gj-color="${c}" style="background:${c}" aria-label="${n} icing"></button>`).join('')}</div>
        <div class="gj-tools">
          <button class="secondary ${pad.tool === 'pipe' && pad.width === 7 ? 'on' : ''}" data-gj-width="7">✏️ Thin</button>
          <button class="secondary ${pad.tool === 'pipe' && pad.width === 16 ? 'on' : ''}" data-gj-width="16">🖌️ Thick</button>
          <button class="secondary" data-gj="undo" aria-label="Undo">↩️</button>
          <button class="secondary" data-gj="clear" aria-label="Start again">🗑️</button>
        </div>
        <div class="gj-stamps">${STAMPS.map(([id, label]) => `<button class="secondary ${pad.tool === id ? 'on' : ''}" data-gj-stamp="${id}"><canvas data-gj-preview="${id}" width="40" height="40"></canvas>${label}</button>`).join('')}</div>
        <button data-gj="send">🍪 Send to the judges</button>
      </div>
      <p class="center muted" id="gj-progress">${progress(s)}</p>
      ${moveOn(s, 'Judge now')}`;
  }

  // ---------- Judging, the reveal, the champion ----------

  function judgeScreen(s) {
    const g = s.game;
    const note = g.canVote
      ? `${g.myVote !== null ? 'Voted! Tap another to change your mind.' : 'Tap your favourite (not your own)'} ${PB.timer()}`
      : 'Everyone’s judging…';
    return `<div class="turn">⚖️ Judging<span>${g.onePhone ? `${esc(realName(s.me))}’s vote` : note}</span></div>
      ${themeBox(g)}
      ${tray(s, g.cookies)}
      ${g.onePhone ? `<p class="center muted">${note}</p>` : ''}
      <p class="center muted">${g.voted} / ${g.voters} voted</p>
      ${moveOn(s, 'Reveal now')}`;
  }

  function resultLines(s) {
    const g = s.game;
    const r = g.result;
    const lines = [];
    if (r.tied) lines.push(`<b>All square on the tray! Everyone gets the +${g.bonus} bonus</b>`);
    else if (r.winners.length) lines.push(`<b>🏆 ${names(r.winners)} baked the best cookie: +${g.bonus} bonus</b>`);
    else if (g.cookies.length < 2) lines.push('<b>Not much of a bake-off</b>');
    else lines.push('<b>Not a single vote!</b>');
    lines.push(`<span>⭐ ${g.votePoints} points a vote</span>`);
    if (r.blank.length) lines.push(`<span>No cookie: ${names(r.blank)} ${r.blank.length === 1 ? 'scores' : 'score'} 0</span>`);
    return lines.join('');
  }

  function revealScreen(s) {
    const g = s.game;
    const last = g.round >= g.rounds;
    return `<div class="turn">⭐ The results<span>Round ${g.round} of ${g.rounds}</span></div>
      ${themeBox(g)}
      <div class="card gj-result">${resultLines(s)}</div>
      ${tray(s, g.cookies)}
      ${points(s)}
      ${s.isHost
        ? `<button data-act="next">${last ? '👑 Crown the Bake-off champion' : '🍪 Next round'}</button>`
        : `<p class="center muted">${esc(name(s.hostId))} starts the ${last ? 'final reckoning' : 'next round'}…</p>`}
      ${PB.feed(3)}`;
  }

  // Everyone's points so far, most first (and this round's, at the reveal).
  const standings = (s) => s.players.slice().sort((a, b) => (s.game.points[b.id] || 0) - (s.game.points[a.id] || 0));
  function points(s) {
    const g = s.game;
    const earned = g.result?.earned;
    return `<div class="card gj-points"><h2>⭐ Points${g.result ? ' so far' : ''}</h2><ul class="players">${standings(s).map((p) => `
      <li>${PB.avatar(p.id)}<span class="name">${esc(p.name)}</span>${earned && p.id in earned ? `<span class="gj-plus">+${earned[p.id]}</span>` : ''}<span class="count">${g.points[p.id] || 0}</span></li>`).join('')}</ul></div>`;
  }

  function bestTray(s, tv = false) {
    const g = s.game;
    return `<div class="gj-tray gj-best"><div class="gj-paper" style="--cols:${cols(g.best.length, tv)}">${g.best.map((b) => `
      <div class="gj-spot ${g.champions.includes(b.id) ? 'won' : ''}">
        ${cookie(b.image, `${name(b.id)}'s best cookie`)}
        <span class="gj-who">${PB.avatar(b.id, 'sm')}<span>${esc(name(b.id))}</span></span>
        ${stars(b.votes)}
        <span class="gj-theme-small">${esc(b.theme)}</span>
      </div>`).join('')}</div></div>`;
  }

  function overScreen(s) {
    const g = s.game;
    const c = g.champions;
    return `<div class="drink win"><div class="big">👑 ${c.length ? names(c) : 'Nobody'}</div>
        <div class="sips">${c.length > 1 ? `share the title of Bake-off champions, on ${pts(g.points[c[0]] || 0)}` : c.length ? `is the Bake-off champion, on ${pts(g.points[c[0]] || 0)}` : 'won: the judges were not impressed'}</div></div>
      <div class="gj-theme">Everyone’s best cookie</div>
      ${bestTray(s)}
      ${points(s)}
      ${PB.feed(3)}`;
  }

  // ---------- TV ----------

  function tvScreen(s) {
    const g = s.game;
    const here = s.players.filter((p) => p.connected);
    let card = '';
    let middle = '';
    let sign = 'Gingerbread Judge';
    if (s.phase === 'decorate') {
      card = `<small>Round ${g.round} of ${g.rounds} · today’s theme</small><div class="gj-card-theme">${esc(g.theme)}</div>
        <p>Decorate your cookie on your phone</p><p>${PB.timer()}</p>`;
      sign = 'The bakery is open';
      middle = `<div class="gj-tray gj-big"><div class="gj-paper" style="--cols:1">${cookie(null)}</div></div>
        <div class="gj-oven">${here.map((p) => `<div class="${g.done.includes(p.id) ? 'done' : ''}">${PB.avatar(p.id, 'sm')}<span>${esc(p.name)}</span><b>${g.done.includes(p.id) ? '✓' : '🎨'}</b></div>`).join('')}</div>`;
    } else if (s.phase === 'judge') {
      card = `<small>Round ${g.round} of ${g.rounds} · the theme</small><div class="gj-card-theme">${esc(g.theme)}</div>
        <p>⚖️ Vote for your favourite on your phone</p><p>${g.voted} / ${g.voters} voted</p><p>${PB.timer()}</p>`;
      sign = 'Fresh out of the oven';
      middle = tray(s, g.cookies, { tv: true });
    } else if (s.phase === 'reveal') {
      card = `<small>Round ${g.round} of ${g.rounds} · the theme</small><div class="gj-card-theme">${esc(g.theme)}</div>
        <div class="gj-result">${resultLines(s)}</div>`;
      sign = 'The judges have spoken';
      middle = tray(s, g.cookies, { tv: true });
    } else if (s.phase === 'over') {
      card = `<small>Bake-off champion</small><div class="gj-champ">👑 ${g.champions.length ? names(g.champions) : 'Nobody'}</div>
        <ol>${standings(s).map((p) => `<li>${esc(p.name)}: ${pts(g.points[p.id] || 0)}</li>`).join('')}</ol>`;
      sign = 'Everyone’s best cookie';
      middle = bestTray(s, true);
    }
    const turn = { decorate: '🍪 Decorate your gingerbread', judge: '⚖️ Judging', reveal: '⭐ The results', over: '👑 The Bake-off champion' }[s.phase] || '';
    return `<div class="turn gj-turn">${turn}</div>
      <div class="gj-card">${card}</div>
      <div class="gj-kitchen ${xmas(s) ? 'gj-xmas' : ''}"><div class="gj-bunting"></div><div class="gj-sign">${sign}</div>${middle}</div>`;
  }

  PB.register('gingerbreadJudge', {
    stage: '.gj-pad, .gj-tray',
    tv: tvScreen,
    tvTable: false,
    tvLeft: '.gj-card',
    // The TV's sidebar: the points (in place of the drinks leaderboard: games/README.md).
    tvBoard(s) {
      const g = s.game;
      return {
        title: g.round ? `⭐ Points · round ${g.round} of ${g.rounds}` : '⭐ Points',
        rows: standings(s).map((p) => ({ id: p.id, value: g.points[p.id] || 0, note: 'pts' })),
      };
    },
    sounds(prev, s) {
      if (s.phase === prev.phase && s.game.round === prev.game.round) return [];
      if (s.phase === 'decorate') return ['bell'];
      if (s.phase === 'judge') return ['turn'];
      if (s.phase === 'reveal') return ['card'];
      return [];
    },
    render(s) {
      // Keep the pad while icing: only the progress line changes.
      if (s.phase === 'decorate' && document.getElementById('gj-canvas') && pad.key === `${s.game.round}:${s.me}` && !s.game.sent && !s.game.timedOut) {
        const pr = document.getElementById('gj-progress');
        if (pr) pr.textContent = progress(s);
        return null;
      }
      if (s.phase === 'decorate') return decorateScreen(s);
      if (s.phase === 'judge') return judgeScreen(s);
      if (s.phase === 'reveal') return revealScreen(s);
      if (s.phase === 'over') return overScreen(s);
      return '';
    },
    afterRender() {
      setupPad();
      const canvas = document.getElementById('gj-canvas');
      const padEl = document.querySelector('.gj-pad');
      const mark = () => {
        document.querySelectorAll('[data-gj-color]').forEach((x) => x.classList.toggle('on', x.dataset.gjColor === pad.color));
        document.querySelectorAll('[data-gj-width]').forEach((x) => x.classList.toggle('on', pad.tool === 'pipe' && Number(x.dataset.gjWidth) === pad.width));
        document.querySelectorAll('[data-gj-stamp]').forEach((x) => x.classList.toggle('on', pad.tool === x.dataset.gjStamp));
        padEl?.classList.toggle('stamping', pad.tool !== 'pipe');
      };
      document.querySelectorAll('[data-gj-color]').forEach((b) => {
        b.onclick = () => { pad.color = b.dataset.gjColor; mark(); drawStampButtons(); };
      });
      document.querySelectorAll('[data-gj-width]').forEach((b) => {
        b.onclick = () => { pad.width = Number(b.dataset.gjWidth); pad.tool = 'pipe'; mark(); };
      });
      document.querySelectorAll('[data-gj-stamp]').forEach((b) => {
        b.onclick = () => { pad.tool = pad.tool === b.dataset.gjStamp ? 'pipe' : b.dataset.gjStamp; mark(); };
      });
      document.querySelectorAll('[data-gj]').forEach((b) => {
        b.onclick = () => {
          const what = b.dataset.gj;
          if (what === 'send') return send();
          if (what === 'undo') pad.items.pop();
          else if (what === 'clear') {
            if (pad.items.length && !confirm('Scrape all the icing off?')) return;
            pad.items = [];
          }
          if (canvas) redraw(canvas);
        };
      });
    },
  });
})();
