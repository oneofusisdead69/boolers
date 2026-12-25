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
  // Every sleigh is drawn side on, facing right, in flat colour with no outlines: the sleigh in its
  // style, paint and trim; its rider a faceless flat silhouette in a bobble hat; one thing riding
  // along behind them; and the reindeer team ahead, in their coat, with their extra. (0, 0) is the
  // sleigh itself, the rider sitting just above it; the team is out ahead, to the right.
  // Darker (f < 0) or lighter (f > 0) of a colour.
  function shade(hex, f) {
    const n = parseInt(String(hex).slice(1), 16) || 0;
    const ch = (v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
    return `#${[n >> 16, (n >> 8) & 255, n & 255].map((v) => ch(v).toString(16).padStart(2, '0')).join('')}`;
  }
  const SIL = '#0c0e1a';
  const GOLD = '#f1c75b';
  // A coat: its colour, its paler belly and muzzle, and the far legs' (in shadow).
  const COATS = {
    brown: ['#8a5a34', '#c9a27a', '#3a2616'],
    chestnut: ['#a2492a', '#e3ab84', '#4a1e10'],
    dark: ['#4f3220', '#9c7a5a', '#24160c'],
    arctic: ['#ebe7df', '#ffffff', '#aaa296'],
    golden: ['#c9962f', '#f2dc9e', '#6e4c14'],
  };
  const SCARVES = [['#d8343f', '#f4f4f4'], ['#2f9e5b', '#f4e3a4'], ['#3d7be0', '#f4f4f4'], ['#f1c75b', '#d8343f']];
  const BULBS = ['#ff4d4d', '#5dff8a', '#ffd23f', '#5ab8ff', '#ff7ae0'];
  // Where the fairy lights hang on the antlers (both antlers, tips and forks).
  const LIGHTS_AT = [[7.4, -15], [9.3, -15.8], [6.6, -16.6], [10.4, -12.6], [12, -15.4], [13.6, -14.4], [11.8, -16.9], [14.8, -15.2]];
  const LEGS = [[-6, 'b far'], [5, 'f far'], [-8, 'b'], [3.5, 'f']];

  // A reindeer round (0, 0), about 26 units long, facing right. `frame` null: animated (an <svg> on
  // the page: legs gallop, nose glows, lights twinkle); 0 or 1: a still for the canvas.
  function reindeerSvg(coat, extra, { lead = false, far = false, i = 0, frame = null } = {}) {
    let [c, pale, dark] = COATS[coat] || COATS.brown;
    if (far) { c = shade(c, -0.22); pale = shade(pale, -0.22); dark = shade(dark, -0.2); }
    const antler = far ? '#c4b08c' : '#e2cfa8';
    const leg = ([x, cls]) => `<g transform="translate(${x} 2)"><g class="sr-leg ${cls}"><path d="M -1.4 0 L 1.4 0 L 0.9 4.5 L 0.7 8 L -0.7 8 L -0.9 4.5 Z" fill="${cls.includes('far') ? dark : c}"/><rect x="-0.9" y="7.6" width="1.9" height="1.3" rx="0.4" fill="#2a1c12"/></g></g>`;
    const nose = extra === 'nose' && lead;
    const glow = frame == null ? 'class="sr-nose-glow"' : `opacity="${frame ? 0.5 : 0.3}"`;
    let neck = '';
    let head = '';
    if (extra === 'bells') {
      neck = `<path d="M 5.6 -3.8 Q 8.4 -1.6 10.4 -4.8" fill="none" stroke="#b8202c" stroke-width="1.6" stroke-linecap="round"/>
        <path d="M -1 -4.2 Q -1.4 0 -1 4.2" fill="none" stroke="#b8202c" stroke-width="1.5"/>
        ${[[6.4, -2.5], [8.2, -1.9], [9.9, -3.3], [-1.2, 4.6]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1.05" fill="${GOLD}"/><circle cx="${x}" cy="${y + 0.5}" r="0.3" fill="#7a5a10"/>`).join('')}`;
    } else if (extra === 'scarves') {
      const [a, b] = SCARVES[i % SCARVES.length];
      neck = `<path d="M 1.6 -6.4 Q 4 -4.2 6.6 -4.2 L 6.8 -2.4 Q 3.6 -2 0.6 -4.4 Z" fill="${a}"/>
        <path d="M 2.6 -5.4 L 3.4 -3.4 M 4.4 -4.6 L 4.8 -2.6" stroke="${b}" stroke-width="0.6"/>
        <path d="M 5.4 -4.6 Q 8.6 -1.2 11 -5.2" fill="none" stroke="${a}" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M 6.8 -3.2 L 7.3 -1.8 M 8.6 -2.4 L 8.9 -1" stroke="${b}" stroke-width="0.7"/>`;
    } else if (extra === 'wreath') {
      neck = `<path d="M 5.4 -4.6 Q 8.2 -0.8 10.8 -5" fill="none" stroke="#2c7a3e" stroke-width="2.6" stroke-linecap="round"/>
        <path d="M 5.4 -4.6 Q 8.2 -0.8 10.8 -5" fill="none" stroke="#3fae5a" stroke-width="1.1" stroke-linecap="round" stroke-dasharray="0.9 1.1"/>
        ${[[6.2, -3], [8, -2.1], [9.8, -3]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="0.55" fill="#e0303f"/>`).join('')}
        <path d="M 8 -1.6 L 6.4 0.4 L 7.6 0.8 Z M 8 -1.6 L 9.6 0.4 L 8.4 0.8 Z" fill="#e0303f"/><circle cx="8" cy="-1.6" r="0.75" fill="#e0303f"/>`;
    } else {
      // A plain leather collar (the traces' harness).
      neck = `<path d="M 6.2 -3.6 Q 8.6 -2.4 10 -4.6" fill="none" stroke="${extra === 'none' || extra === 'nose' || extra === 'hats' || extra === 'lights' ? '#6b4426' : '#b8202c'}" stroke-width="1.2" stroke-linecap="round"/>`;
    }
    if (extra === 'hats') {
      head = `<path d="M 9.6 -9.2 L 14.4 -9.6 Q 13.6 -14.6 9.8 -14.4 Q 7.2 -14.2 5.8 -12.4 Q 8.6 -12.8 9.6 -9.2 Z" fill="#d8283a"/>
        <path d="M 9.6 -9.2 Q 12 -11.2 14.6 -9.6 L 14 -8.2 Q 12 -9.6 9.8 -7.8 Z" fill="#f6f2ea"/>
        <circle cx="5.8" cy="-12.4" r="1.3" fill="#f6f2ea"/>`;
    } else if (extra === 'lights') {
      const tw = (k) => (frame == null ? `class="sr-tw${k % 2}"` : `opacity="${(k + frame) % 2 ? 1 : 0.45}"`);
      head = `<path d="M ${LIGHTS_AT.map(([x, y]) => `${x} ${y}`).join(' L ')}" fill="none" stroke="#2b3a2b" stroke-width="0.3"/>
        ${LIGHTS_AT.map(([x, y], k) => `<g ${tw(k)}><circle cx="${x}" cy="${y}" r="1.5" fill="${BULBS[k % BULBS.length]}" opacity="0.35"/><circle cx="${x}" cy="${y}" r="0.7" fill="${BULBS[k % BULBS.length]}"/></g>`).join('')}`;
    }
    return `
      ${LEGS.slice(0, 2).map(leg).join('')}
      <path d="M -8.6 -2.6 Q -11.6 -4.4 -11 -1.2 Q -10 0 -8.4 -0.6 Z" fill="${pale}"/>
      <ellipse cx="0" cy="0" rx="9" ry="4.3" fill="${c}"/>
      <path d="M -6 2.6 Q 0 4.8 6 2.6 Q 0 3.6 -6 2.6 Z" fill="${pale}"/>
      <path d="M 4.6 -2.2 Q 6.6 -7 9.6 -9.6 L 12.8 -8.4 Q 10 -4.6 8.8 1.4 Z" fill="${c}"/>
      <path d="M 6.6 -1 Q 8.2 -5 10.4 -7.4 L 11.4 -6.6 Q 9.6 -3.6 8.8 1.2 Z" fill="${pale}" opacity="0.8"/>
      <path d="M 9.2 -10 Q 12 -11 15.6 -8 Q 16.6 -7 15.6 -6.4 Q 14.2 -6 12.2 -7 L 10.6 -7.6 Z" fill="${c}"/>
      <path d="M 10.2 -10 L 9.4 -12 L 11.4 -10.4 Z" fill="${c}"/>
      <path d="M 10.8 -10.6 Q 9.6 -14 6.6 -15.4 M 9.4 -13.4 L 9.2 -16.4 M 11.6 -10.6 Q 13 -14 11.6 -17.2 M 12.4 -13.6 L 14.8 -15.2 M 7.8 -14.8 L 6.4 -17" fill="none" stroke="${antler}" stroke-width="0.9" stroke-linecap="round"/>
      <circle cx="12.6" cy="-8.6" r="0.55" fill="#1a1008"/>
      ${nose ? `<circle ${glow} cx="15.9" cy="-6.9" r="3.6" fill="#ff5a4a"/><circle cx="15.9" cy="-6.9" r="1.3" fill="#ff3b30"/>` : '<circle cx="15.9" cy="-6.9" r="0.8" fill="#2a1a12"/>'}
      ${neck}
      ${head}
      ${LEGS.slice(2).map(leg).join('')}`;
  }

  // The rider: a faceless flat silhouette in a bobble hat (in the sleigh's paint), reins in hand.
  function riderSvg(c, dy) {
    return `<g transform="translate(0 ${dy})">
      <path d="M -3.6 -2 Q -4 -11.4 0 -11.6 Q 3.4 -11.4 4 -6.6 L 4.2 -2 Z" fill="${SIL}"/>
      <path d="M 2 -8.8 Q 6 -8 10 -5.4" stroke="${SIL}" stroke-width="2" stroke-linecap="round" fill="none"/>
      <circle cx="0.4" cy="-14.4" r="3" fill="${SIL}"/>
      <path d="M -2.8 -15 Q -2.4 -19.6 1.4 -19 Q 3.8 -18.2 3.4 -15.2 Z" fill="${c}"/><circle cx="-2" cy="-19.4" r="1.2" fill="#f4f4f4"/>
    </g>`;
  }

  // What rides along behind the rider, standing on the seat at (0, 0).
  const CARGO_ART = {
    none: () => '',
    sack: () => `<path d="M -5.4 0 Q -6.6 -6.6 -2.2 -9 L -1.6 -10.4 L 1.8 -10.4 L 2.2 -9 Q 6.4 -6.6 5.2 0 Z" fill="#a8653a"/>
      <path d="M -3.6 -2.4 Q -4 -6 -1.4 -7.6" fill="none" stroke="#c98a5c" stroke-width="0.9" stroke-linecap="round"/>
      <rect x="-0.6" y="-14" width="3.4" height="3.4" rx="0.4" fill="#d8343f"/><path d="M 1.1 -14 V -10.6" stroke="${GOLD}" stroke-width="0.7"/>
      <rect x="-3.2" y="-12.6" width="2.6" height="2.6" rx="0.4" fill="#2f9e5b"/>
      <path d="M -2.2 -9.6 L 2.6 -9.6" stroke="#e8d7a8" stroke-width="1" stroke-linecap="round"/>`,
    tree: () => `<rect x="-0.9" y="-2.6" width="1.8" height="2.6" fill="#6b4426"/>
      <path d="M -5.4 -2.4 L 5.4 -2.4 L 0 -8.6 Z M -4.3 -6.6 L 4.3 -6.6 L 0 -12.2 Z M -3.2 -10.2 L 3.2 -10.2 L 0 -15.4 Z" fill="#2f9e5b"/>
      <path d="M 0 -8.6 L 5.4 -2.4 L 2.4 -2.4 Z M 0 -12.2 L 4.3 -6.6 L 2 -6.6 Z" fill="#23794a"/>
      ${[[-2.4, -3.6, '#e0303f'], [2, -5, GOLD], [-1.4, -7.8, '#5ab8ff'], [1.6, -9.6, '#e0303f'], [-0.6, -12, GOLD]].map(([x, y, f]) => `<circle cx="${x}" cy="${y}" r="0.75" fill="${f}"/>`).join('')}
      <path d="M 0 -17.6 L 0.6 -16 L 2.2 -16 L 0.9 -15 L 1.4 -13.5 L 0 -14.4 L -1.4 -13.5 L -0.9 -15 L -2.2 -16 L -0.6 -16 Z" fill="#ffd23f"/>`,
    snowman: () => `<circle cx="0" cy="-3.8" r="4" fill="#f4f8ff"/><circle cx="0.4" cy="-9.6" r="2.8" fill="#f4f8ff"/>
      <path d="M -3.4 -2 Q 0 0.2 3.6 -2.2" fill="none" stroke="#d6e2f2" stroke-width="1"/>
      <path d="M -2.2 -7.6 Q 0.6 -6.2 2.8 -7.6 L 2.4 -6.4 Q 0.4 -5.4 -2 -6.4 Z M 1.4 -7 L 2.4 -3.6 L 3.4 -3.9 L 2.4 -7.2 Z" fill="#d8343f"/>
      <rect x="-2.6" y="-12.4" width="6" height="0.9" rx="0.3" fill="#1b1b24"/><rect x="-1.5" y="-15.6" width="3.8" height="3.4" rx="0.4" fill="#1b1b24"/>
      <path d="M 2.9 -10 L 5.6 -9.4 L 2.9 -8.9 Z" fill="#ff8a1e"/>
      <circle cx="1.4" cy="-10.6" r="0.4" fill="#1b1b24"/><circle cx="3" cy="-4.6" r="0.45" fill="#1b1b24"/><circle cx="3.6" cy="-2.6" r="0.45" fill="#1b1b24"/>`,
    gifts: () => `<rect x="-5.2" y="-5" width="9" height="5" rx="0.6" fill="#d8343f"/><path d="M -0.7 -5 V 0" stroke="${GOLD}" stroke-width="0.9"/>
      <rect x="-3.8" y="-9.2" width="6.6" height="4.2" rx="0.6" fill="#2f9e5b"/><path d="M -0.5 -9.2 V -5" stroke="#f4f4f4" stroke-width="0.8"/>
      <rect x="-2.6" y="-12.6" width="4.4" height="3.4" rx="0.5" fill="#e8b84a"/><path d="M -0.4 -12.6 V -9.2" stroke="#c0392b" stroke-width="0.7"/>
      <path d="M -0.4 -12.6 Q -2.6 -14.6 -2.4 -12.8 Z M -0.4 -12.6 Q 1.8 -14.6 1.6 -12.8 Z" fill="#c0392b"/>`,
    puppy: () => `<path d="M -3 -2.6 Q -5.4 -4.4 -4.8 -7" fill="none" stroke="#c98a4e" stroke-width="1.2" stroke-linecap="round"/>
      <ellipse cx="0" cy="-3.4" rx="3.4" ry="3.3" fill="#d9a066"/>
      <ellipse cx="1.6" cy="-0.6" rx="1.6" ry="0.8" fill="#c98a4e"/>
      <circle cx="1.9" cy="-8.2" r="2.7" fill="#d9a066"/>
      <ellipse cx="4.1" cy="-7.5" rx="1.5" ry="1.1" fill="#ecc596"/><circle cx="5.4" cy="-7.8" r="0.55" fill="#2a1a12"/>
      <path d="M 0.4 -10 Q -1.4 -9.8 -1.4 -6.8 Q -0.2 -6.4 0.8 -8 Z" fill="#9a6236"/>
      <circle cx="2.8" cy="-8.9" r="0.45" fill="#2a1a12"/>
      <path d="M 1.6 -5.6 L -0.8 -7.2 L -0.6 -4.2 Z M 1.6 -5.6 L 4 -7.2 L 3.8 -4.2 Z" fill="#e0303f"/><circle cx="1.6" cy="-5.6" r="0.8" fill="#b81f2e"/>`,
  };

  // The sleighs. Each has where its rider sits (dy), where its cargo goes, the hitch the traces run
  // from, how far back it reaches (left), the body (drawn over the rider's legs and the cargo) and
  // anything drawn behind everything (a rocket's glow) or over the rider (a bath's bubbles).
  const STYLE_ART = {
    classic: {
      dy: 0, cargo: [-7.4, -2.2], hitch: [17.6, -0.6], left: -20,
      body: (c, t) => `
        <path d="M -16.4 -12.6 Q -12.2 -14.6 -11.2 -10 L -10.4 -2.2 L 10.4 -2.2 Q 14.4 -2.2 16.4 -6.6 Q 18.6 -2.4 15.4 1.8 Q 12.4 5 8 5 L -12 5 Q -16.2 5 -16.2 0 Z" fill="${c}"/>
        <path d="M -15.6 0.6 L 14.6 0.6" stroke="${t}" stroke-width="1.1"/>
        <path d="M -16.4 -12.6 Q -14.4 -14.2 -12.6 -13.2" stroke="${t}" stroke-width="1" fill="none"/>
        <path d="M 16.4 -6.6 Q 15.8 -8.6 17.4 -8.8 Q 18.8 -8.6 18.2 -7" stroke="${t}" stroke-width="0.9" fill="none" stroke-linecap="round"/>
        <path d="M -9 5 V 8.4 M 7 5 V 8.4" stroke="${t}" stroke-width="1.1"/>
        <path d="M -14 8.4 Q -18.6 8.4 -18.4 5.8 Q -18 4.2 -16.4 5 M -14 8.4 L 14 8.4 Q 21 8.4 21 3 Q 21 -0.4 18.4 0.2 Q 16.8 0.8 17.8 2.4" stroke="${t}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
    },
    toboggan: {
      dy: 3, cargo: [-8, 1], hitch: [21, 0.6], left: -19,
      body: (c, t) => `
        <path d="M -17 1 L 14 1 L 15.6 7 L -15.4 7 Q -17 7 -17 5.4 Z" fill="${c}"/>
        <path d="M 12.6 7 Q 22.6 7.4 22.8 0 Q 22.8 -6.2 18.2 -6.4 Q 14.6 -6.4 14.8 -3.2 Q 15.2 -0.8 17.6 -1.2" fill="none" stroke="${c}" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M 13.6 6 Q 21.2 6 21.4 0 Q 21.2 -5 18.2 -5.2" fill="none" stroke="rgba(0,0,0,0.2)" stroke-width="0.45"/>
        <path d="M -16.4 3 H 15 M -16.6 5 H 15.4" stroke="rgba(0,0,0,0.22)" stroke-width="0.45"/>
        <path d="M -12 2 H -5 M 3 4 H 10 M -9 6 H -1" stroke="rgba(255,255,255,0.25)" stroke-width="0.4"/>
        <path d="M -16.6 1 H 14" stroke="${t}" stroke-width="1.3" stroke-linecap="round"/>
        <path d="M -12 1 V 7 M -2 1 V 7 M 8 1 V 7" stroke="${t}" stroke-width="0.9"/>
        <path d="M -15.4 7.4 H 14.6" stroke="rgba(0,0,0,0.35)" stroke-width="0.9"/>
        <path d="M -14 0.4 Q -6 2.6 2 0.6 Q 10 -1.4 17.6 -1.2" stroke="#e8d7a8" stroke-width="0.55" fill="none"/>`,
    },
    royal: {
      dy: 0, cargo: [-7.4, -3], hitch: [19.4, -0.4], left: -22,
      body: (c, t) => `
        <path d="M -19 5.4 Q -21.2 -6 -19.8 -16 Q -18.8 -22.6 -13.8 -22.2 Q -10.4 -21.6 -11.2 -18.2 Q -12 -15.4 -14.6 -16.4 Q -13.2 -9 -10.6 -3 L 10 -3 Q 14 -3 15.4 -9 Q 16 -14.8 19.8 -15 Q 22.8 -14.8 22.2 -11.6 Q 21.4 -9.4 19.2 -10.4 Q 19 -3 16 1.6 Q 13 5.4 8 5.4 Z" fill="${c}"/>
        <path d="M -16.6 -0.6 L 13.4 -0.6 Q 12.6 3.6 8 3.8 L -15.8 3.8 Z" fill="${shade(c, -0.25)}"/>
        <path d="M -19.6 -6 Q -20.2 -20.8 -14 -21.2 Q -11.8 -21 -12.2 -18.8 Q -12.8 -17.2 -14.4 -17.8" stroke="${t}" stroke-width="1" fill="none" stroke-linecap="round"/>
        <path d="M 15.8 -9.2 Q 16.4 -14 19.8 -14 Q 21.6 -13.8 21.2 -12 Q 20.8 -11 19.6 -11.4" stroke="${t}" stroke-width="0.9" fill="none" stroke-linecap="round"/>
        <path d="M -17.2 -0.6 L 13.8 -0.6 M -16.4 3.8 L 9.4 3.8" stroke="${t}" stroke-width="0.8"/>
        <path d="M -1.6 1.6 L 0 -0.2 L 1.6 1.6 L 0 3.4 Z" fill="${t}"/>
        <circle cx="-8" cy="1.6" r="0.7" fill="${t}"/><circle cx="7" cy="1.6" r="0.7" fill="${t}"/>
        <circle cx="-13.2" cy="-22.6" r="1.1" fill="${t}"/>
        <path d="M -12 5.4 V 8.6 M -2 5.4 V 8.6 M 8 5.4 V 8.6" stroke="${t}" stroke-width="1.1"/>
        <path d="M -15.6 8.6 Q -20.4 8.6 -20 5.8 Q -19.4 4 -17.6 5 M -15.6 8.6 L 14 8.6 Q 22.6 8.6 23 2.6 Q 23 -1.6 19.8 -0.8 Q 17.8 -0.2 19 1.8" stroke="${t}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`,
    },
    rocket: {
      dy: 0, cargo: [-8, -4.6], hitch: [23.4, -0.6], left: -31,
      under: (c, t, frame) => {
        const big = frame == null ? '' : frame ? ' transform="translate(-1 0) scale(1.08 1.1)"' : '';
        return `<g class="sr-flame"${big}><path d="M -17 -3.8 Q -26 -2.8 -30.4 -0.6 Q -26 1.6 -17 2.6 Z" fill="#ff8a2a" opacity="0.6"/><path d="M -17 -2.4 Q -23 -1.4 -25.4 -0.6 Q -23 0.4 -17 1.2 Z" fill="#ffe27a"/></g>`;
      },
      body: (c, t) => `
        <path d="M 3 -5 Q 5.4 -10.6 10 -5 Z" fill="#9fdcff" opacity="0.55"/>
        <path d="M -18.4 -4.4 L -23.4 -13.4 L -19 -13.4 L -10 -5 Z" fill="${t}"/>
        <path d="M -17 -5 L 8 -5 Q 18 -5 24 -0.6 Q 18 4 8 4 L -17 4 Q -18.4 4 -18.4 2.6 L -18.4 -3.6 Q -18.4 -5 -17 -5 Z" fill="${c}"/>
        <path d="M -18.4 3.4 L -23 10 L -18.8 10 L -10.6 4 Z" fill="${t}"/>
        <path d="M 17.4 -3.6 Q 21 -2.4 24 -0.6 Q 21 1.4 17.4 2.8 Q 18.6 -0.4 17.4 -3.6 Z" fill="${t}"/>
        <path d="M -18 0.6 L 16.6 0.6" stroke="${t}" stroke-width="1"/>
        <circle cx="9.6" cy="-1.8" r="1.9" fill="${t}"/><circle cx="9.6" cy="-1.8" r="1.2" fill="#9fdcff"/>
        <path d="M -15 -3.9 L 8 -3.9 Q 13 -3.9 17 -2.2" stroke="rgba(255,255,255,0.3)" stroke-width="0.8" fill="none"/>
        <path d="M -9 4 V 8.4 M 8 4 V 8.4" stroke="#9aa3b5" stroke-width="1.1"/>
        <path d="M -13 8.4 L 15 8.4 Q 19.4 8.4 20 6" stroke="${t}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
    },
    bathtub: {
      dy: -1.6, cargo: [-8.6, -5.4], hitch: [16.4, -3], left: -21,
      body: (c, t) => `
        <path d="M -15.6 -5.2 V -9.4 Q -15.6 -12.4 -12.6 -12.4 Q -10.2 -12.4 -10.2 -10" stroke="${t}" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <rect x="-11.3" y="-10.4" width="2.2" height="1.2" rx="0.4" fill="${t}"/>
        <path d="M -17.6 -8.6 H -13.6 M -15.6 -9.6 V -7.6" stroke="${t}" stroke-width="0.9" stroke-linecap="round"/>
        <path d="M -17.8 -4.8 L 16.2 -4.8 Q 15.2 2.6 9 4.6 L -11 4.6 Q -16.6 2.6 -17.8 -4.8 Z" fill="${c}"/>
        <path d="M -15.4 -2 Q -13.8 2 -10.6 3.4" stroke="rgba(255,255,255,0.3)" stroke-width="0.9" fill="none" stroke-linecap="round"/>
        <rect x="-18.6" y="-6.6" width="35.6" height="2.2" rx="1.1" fill="#f6f6f2"/>
        <path d="M -10.6 4.2 Q -12.6 6 -13 8 L -9.2 8 Q -9.6 6.2 -8.2 4.2 Z M 6.6 4.2 Q 8 6.2 7.6 8 L 11.4 8 Q 10.8 6 8.8 4.2 Z" fill="${t}"/>
        <path d="M -16.4 8.7 L 13 8.7 Q 19.4 8.7 19.8 4.4" stroke="${t}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`,
      over: () => `<g fill="#ffffff">${[[-6.4, -7.4, 1.9], [-3.6, -8.4, 2.3], [-0.4, -7.6, 2.2], [3, -8.2, 2], [5.8, -7.2, 1.6], [-8.6, -6.8, 1.3], [8.6, -6.9, 1.2]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
        <g fill="#dff2ff">${[[-2, -12.4, 0.9], [6.4, -11.6, 0.7], [-7.4, -11, 0.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>
        <g transform="translate(13.4 -7.8)"><ellipse cx="0" cy="0" rx="2.1" ry="1.3" fill="#ffd23f"/><circle cx="1.3" cy="-1.6" r="1.05" fill="#ffd23f"/><path d="M 2.2 -1.7 L 3.3 -1.3 L 2.2 -1 Z" fill="#ff8a1e"/></g>`,
    },
  };

  // The team, ahead of the sleigh: one, two in a line, or four (two lines of two, the far pair a
  // little higher and in shadow). Each: where it is, and which pulls in front.
  const TEAM = {
    1: [{ x: 34, y: -1, lead: true }],
    2: [{ x: 34, y: -1 }, { x: 56, y: -3, lead: true }],
    4: [{ x: 39, y: -4.6, far: true }, { x: 61, y: -6.6, far: true, lead: true }, { x: 34, y: -1 }, { x: 56, y: -3, lead: true }],
  };
  const PLAIN = { style: 'classic', paint: null, trim: null, coat: 'brown', team: 2, deer: 'none', cargo: 'none' };
  // The drawing's box: from the back of the sleigh to the lead reindeer's nose. `ax`, `ay` is the
  // middle the game flies (the hitbox's); `scale` keeps a team of four about as long as two.
  function boxOf(look) {
    const team = TEAM[look.team] ? look.team : 2;
    const left = (STYLE_ART[look.style] || STYLE_ART.classic).left;
    const right = team === 1 ? 55 : team === 2 ? 77 : 82;
    return { x: left, y: -30, w: right - left, h: 43, ax: (-19 + right) / 2, ay: -5, scale: team === 4 ? 0.88 : 1 };
  }
  const viewBox = (b) => `${b.x} ${b.y} ${b.w} ${b.h}`;
  // The whole sleigh in a colour (its paint, or the flier's own).
  function sleighSvg(look, color, frame = null) {
    const L = { ...PLAIN, ...look };
    const st = STYLE_ART[L.style] || STYLE_ART.classic;
    const c = L.paint || color;
    const t = L.trim || GOLD;
    const team = TEAM[L.team] || TEAM[2];
    const [hx, hy] = st.hitch;
    const near = team.filter((d) => !d.far);
    const first = near[0];
    const deer = (d, i) => `<g transform="translate(${d.x} ${d.y})">${reindeerSvg(L.coat, L.deer, { lead: d.lead && !d.far, far: d.far, i, frame })}</g>`;
    const trace = (d) => `M ${hx} ${hy} L ${d.x + 5} ${d.y - 1.4}`;
    const [cx, cy] = st.cargo;
    return `
      ${st.under ? st.under(c, t, frame) : ''}
      ${team.filter((d) => d.far).map((d, i) => deer(d, i + 2)).join('')}
      <path d="${team.map(trace).join(' ')} ${near.length > 1 ? `M ${first.x + 8} ${first.y - 2} L ${near[1].x + 5} ${near[1].y - 1.4}` : ''}" stroke="#e8d7a8" stroke-width="0.55" fill="none"/>
      ${near.map((d, i) => deer(d, i)).join('')}
      <g transform="translate(${cx} ${cy})">${(CARGO_ART[L.cargo] || CARGO_ART.none)()}</g>
      ${riderSvg(c, st.dy)}
      <path d="M 10 ${-5.4 + st.dy} L ${first.x + 9} ${first.y - 5}${near[1] ? ` M 10 ${-5.4 + st.dy} L ${near[1].x + 9} ${near[1].y - 5}` : ''}" stroke="#e8d7a8" stroke-width="0.4" fill="none" opacity="0.8"/>
      ${st.body(c, t)}
      ${st.over ? st.over(c, t) : ''}`;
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

  // Everyone's sleigh as they picked it (the plain one till they do).
  const lookOf = (id) => ({ ...PLAIN, ...(PB.state.game?.looks?.[id] || {}) });
  // Twinkling lights, a glowing nose and a rocket's flicker: two stills, swapped as they fly.
  const twinkles = (look) => look.deer === 'lights' || look.deer === 'nose' || look.style === 'rocket';

  // A sleigh drawing as an image for the canvas (made once a look, colour and still).
  const sprites = {};
  function sprite(look, color, frame) {
    const key = JSON.stringify([look, color, frame]);
    if (sprites[key]) return sprites[key];
    const b = boxOf(look);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox(b)}" width="${Math.round(b.w * 5)}" height="${Math.round(b.h * 5)}">${sleighSvg(look, color, frame)}</svg>`)}`;
    sprites[key] = img;
    return img;
  }
  // A little picture of someone's sleigh, for the lists.
  const chip = (id) => {
    const look = lookOf(id);
    return `<span class="sl-chip"><svg viewBox="${viewBox(boxOf(look))}" aria-hidden="true">${sleighSvg(look, colorOf(id), 0)}</svg></span>`;
  };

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
        tumble(cx, id, X(g.crash[id]), Y(Math.min(1.2, y0 + 1.2 * since * since)), unit, since, ghost ? 0.35 : 0.8);
      } else {
        sleigh(cx, id, X(x), Y(remoteY(id, g.y[id] ?? ph.START_Y)), unit, 0, ghost ? 0.45 : 1);
      }
      if (!ghost) label(cx, id, out ? X(g.crash[id]) : X(x), out ? null : Y(remoteY(id, g.y[id] ?? ph.START_Y)), unit);
    }
    if (mine) {
      if (me.alive) sleigh(cx, mine, X(x), Y(me.y), unit, me.tilt, 1);
      else {
        const since = (performance.now() - me.crashAt) / 1000;
        tumble(cx, mine, X(me.crashX), Y(Math.min(1.2, me.y + 1.2 * since * since)), unit, since, 1);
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
  // Its look is only for show: whatever it is, the middle of the hitbox is at (px, py), and a
  // drawing unit is the same size (a team of four a little smaller, so it doesn't hide what's ahead).
  function sleigh(cx, id, px, py, unit, tilt, alpha) {
    const look = lookOf(id);
    const img = sprite(look, colorOf(id), twinkles(look) ? Math.floor(performance.now() / 320) % 2 : 0);
    if (!img.complete || !img.naturalWidth) return;
    const b = boxOf(look);
    const k = ((unit * 0.13) / 88) * b.scale;
    cx.save();
    cx.globalAlpha = alpha;
    cx.translate(px, py);
    cx.rotate(tilt);
    cx.drawImage(img, (b.x - b.ax) * k, (b.y - b.ay) * k, b.w * k, b.h * k);
    cx.restore();
  }
  // A crashed sleigh, falling and spinning away.
  function tumble(cx, id, px, py, unit, since, alpha) {
    if (since > 2.5) return;
    sleigh(cx, id, px, py, unit, since * 6, alpha * Math.max(0, 1 - since / 2.5));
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
    // (Just behind the sleigh, wherever its back is.)
    const b = boxOf(lookOf(id));
    const lx = px + Math.min(-0.066, (b.x + 2 - b.ax) * ((0.13 / 88) * b.scale)) * unit;
    cx.strokeText(n, lx, py + unit * 0.01);
    cx.fillText(n, lx, py + unit * 0.01);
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


  // ---------- Your sleigh ----------
  //
  // The garage (as Track Racing's): pick a style, a paint and a trim, the reindeer's coat, how many
  // pull it, an extra for them and something to ride along, with the sleigh bobbing along above.
  // Each tap goes straight to the server, and into this phone's memory, so the next game starts
  // with the same sleigh (sent as soon as it starts). Pass and play: whoever's up picks theirs.
  const STYLE_NAMES = { classic: '🛷 Classic', toboggan: '🪵 Wooden toboggan', royal: '👑 Royal sleigh', rocket: '🚀 Rocket sleigh', bathtub: '🛁 Bathtub on skis' };
  const COAT_NAMES = { brown: 'Brown', chestnut: 'Chestnut', dark: 'Dark', arctic: 'Arctic white', golden: 'Golden' };
  const TEAM_NAMES = { 1: '🦌 One', 2: '🦌🦌 Two', 4: '🦌🦌🦌🦌 Four' };
  const DEER_NAMES = { none: 'Nothing', nose: '🔴 Glowing red nose', bells: '🔔 Jingle bells', scarves: '🧣 Scarves', hats: '🎅 Santa hats', wreath: '💚 Wreath collars', lights: '✨ Antler fairy lights' };
  const CARGO_NAMES = { none: 'Nothing', sack: '🎒 Sack of presents', tree: '🎄 Little Christmas tree', snowman: '⛄ Snowman passenger', gifts: '🎁 Stack of gifts', puppy: '🐶 Puppy in a bow' };
  const TRIM_NAMES = { '#f1c75b': 'Gold', '#c9d1dc': 'Silver' };
  const LOOK_KEYS = ['style', 'paint', 'trim', 'coat', 'team', 'deer', 'cargo'];
  const SAVED = 'sl-sleigh';
  const saved = () => { try { return JSON.parse(localStorage.getItem(SAVED) || 'null'); } catch { return null; } };
  let draft = null; // what the garage shows (yours, as far as this phone knows)
  let draftFor = null; // (whose: pass and play hands the phone round)
  let seenLook = '';
  let garageOpen = {}; // id -> open or not (unset: open if they've never picked one)
  let editing = false; // the results screen: "Edit sleigh" tapped (till the next round)
  let autoSent = false;

  function myDraft(s) {
    const g = s.game;
    // (What the server has wins when it changes: picked on another screen, or a reload.)
    const theirs = JSON.stringify(g.myLook);
    if (!draft || draftFor !== s.me || theirs !== seenLook) {
      seenLook = theirs;
      draftFor = s.me;
      draft = { ...PLAIN, ...(g.myLook || (!PB.passAndPlay && saved()) || {}) };
    }
    return draft;
  }

  function garage(s) {
    const g = s.game;
    const look = myDraft(s);
    const parts = g.sleighParts;
    const open = garageOpen[s.me] ?? !(g.myLook || (!PB.passAndPlay && saved()));
    const own = colorOf(s.me);
    const chips = (k, list, names, dot) => list.map((v) => `<button class="${look[k] === v ? 'selected' : ''}" data-sl="look" data-k="${k}" data-v="${esc(v)}">${dot ? `<i class="sl-dot" style="--sw:${esc(dot(v))}"></i>` : ''}${esc(names[v] || v)}</button>`).join('');
    const swatches = (k, first, list, firstColor) => [[null, first], ...list.map((c) => [c, ''])].map(([v, label]) => `<button class="tr-swatch ${look[k] === v ? 'selected' : ''} ${v ? '' : 'none'}" data-sl="look" data-k="${k}" data-v="${esc(v || '')}" style="--sw:${esc(v || firstColor)}" aria-label="${esc(label || TRIM_NAMES[v] || v)}">${label ? `<span>${esc(label)}</span>` : ''}</button>`).join('');
    const summary = [STYLE_NAMES[look.style], `${look.team} reindeer`, look.deer !== 'none' && DEER_NAMES[look.deer], look.cargo !== 'none' && CARGO_NAMES[look.cargo]].filter(Boolean).join(' · ');
    return `<details class="card tr-garage sl-garage" data-who="${esc(s.me)}" ${open ? 'open' : ''}>
      <summary>🛷 ${PB.passAndPlay ? `${who(s.me)}'s sleigh` : 'Your sleigh'} <small>${esc(summary)}</small></summary>
      <div class="tr-garage-in">
        <div class="sl-garage-pic" role="img" aria-label="${esc(summary)}">${previewSvg(look, own)}</div>
        <div class="tr-garage-opts">
          <h3>Sleigh</h3><div class="tr-chips">${chips('style', parts.styles, STYLE_NAMES)}</div>
          <h3>Paint</h3><div class="tr-swatches">${swatches('paint', 'Yours', parts.paints, own)}</div>
          <h3>Trim</h3><div class="tr-swatches">${swatches('trim', 'Gold', parts.trims.filter((c) => c !== GOLD), GOLD)}</div>
          <h3>Reindeer</h3><div class="tr-chips">${chips('coat', parts.coats, COAT_NAMES, (v) => (COATS[v] || COATS.brown)[0])}</div>
          <h3>Team</h3><div class="tr-chips">${chips('team', parts.teams, TEAM_NAMES)}</div>
          <h3>For the reindeer</h3><div class="tr-chips">${chips('deer', parts.deer, DEER_NAMES)}</div>
          <h3>Riding along</h3><div class="tr-chips">${chips('cargo', parts.cargo, CARGO_NAMES)}</div>
        </div>
      </div>
    </details>`;
  }
  // The garage's picture: the sleigh bobbing along, legs galloping, lights twinkling.
  const previewSvg = (look, color) => {
    const b = boxOf(look);
    return `<svg viewBox="${b.x - 3} ${b.y - 2} ${b.w + 6} ${b.h + 4}"><g class="sl-bob">${sleighSvg(look, color, null)}</g></svg>`;
  };

  // A tap in the garage: the sleigh changes here at once, and goes to the server.
  function pickPart(s, k, v) {
    const look = myDraft(s);
    look[k] = k === 'team' ? Number(v) : v || null;
    const send = Object.fromEntries(LOOK_KEYS.map((key) => [key, look[key]]));
    if (!PB.passAndPlay) { try { localStorage.setItem(SAVED, JSON.stringify(send)); } catch {} }
    PB.act('sleigh', send);
  }

  // A new game: this phone's sleigh, as it was last time (it's only remembered once it's picked).
  function sendSaved(s) {
    if (autoSent || PB.isTV || PB.passAndPlay || s.game.myLook || !s.game.sleighParts || s.phase === 'flying' || s.phase === 'countdown') return;
    autoSent = true;
    const look = saved();
    if (look) PB.act('sleigh', look);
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
      ${PB.passAndPlay && !g.flier ? '' : garage(s)}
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
      <div class="drink win sl-winner" style="--pc:${esc(colorOf(over ? champ : winners[0]))}">${head}
        <div class="sl-banner">${(over ? [champ] : winners).map((id) => previewSvg(lookOf(id), colorOf(id))).join('')}</div></div>
      ${PB.isTV || over ? '' : s.isHost
        ? `<button data-act="next">🛷 Next round (${g.round + 1} of ${g.rounds})</button>`
        : `<p class="center muted">${esc(name(s.hostId))} starts the next round…</p>`}
      ${PB.isTV || over || PB.passAndPlay ? '' : editing ? garage(s) : '<button class="secondary tr-small sl-edit" data-sl="garage">🛷 Edit sleigh</button>'}
      <div class="card sl-results"><h2>🏁 Round ${g.round}</h2>${rows}</div>
      ${champTable(s, { title: over ? '🏆 Final standings' : '🏆 Championship' })}
      ${PB.isTV ? '' : PB.feed(4)}`;
  }

  // What would change a screen enough to draw it again (the flying itself never does).
  const keyOf = (s) => {
    const g = s.game;
    const live = s.phase === 'countdown' || s.phase === 'flying';
    return JSON.stringify([s.phase === 'countdown' ? 'flying' : s.phase, g.round, g.flier, g.startAt, live ? flying(s) : '', PB.landscape(), live ? '' : [g.looks, s.me, editing]]);
  };
  let shownKey = '';

  PB.register('sleighRace', {
    reset() {
      Object.assign(me, { key: null, alive: false });
      Object.assign(remote, { round: null, samples: {}, crashAt: {} });
      shownKey = '';
      draft = null;
      draftFor = null;
      seenLook = '';
      garageOpen = {};
      editing = false;
      autoSent = false;
    },
    // (For tests and the gallery: the drawings.)
    art: { sleighSvg, previewSvg, boxOf, PLAIN, STYLE_NAMES, COAT_NAMES, TEAM_NAMES, DEER_NAMES, CARGO_NAMES },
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
      if (s.phase === 'countdown' || s.phase === 'flying') editing = false;
      sendSaved(s);
      bindGarage(s);
      if (document.getElementById('sl-canvas')) run();
      const full = document.getElementById('sl-full');
      if (full) {
        full.addEventListener('pointerdown', (e) => { e.preventDefault(); flap(); });
        full.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      }
    },
  });

  // The garage's taps: the picture and the choices change here at once (just the garage drawn
  // again, so the view above carries on), and the pick goes to the server.
  function bindGarage(s) {
    const box = document.querySelector('.sl-garage');
    box?.addEventListener('toggle', () => { garageOpen[box.dataset.who] = box.open; });
    document.querySelectorAll('[data-sl]').forEach((b) => {
      b.onclick = (e) => {
        e.preventDefault();
        if (b.dataset.sl === 'garage') {
          editing = true;
          garageOpen[s.me] = true;
          shownKey = '';
          PB.rerender();
          return;
        }
        pickPart(s, b.dataset.k, b.dataset.v);
        const el = document.querySelector('.sl-garage');
        if (el) {
          el.outerHTML = garage(PB.state);
          bindGarage(PB.state);
        }
      };
    });
  }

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
.sl-chip svg { width: 50px; height: 26px; }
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
.sl-garage-pic { width: 100%; height: 150px; border-radius: 12px; overflow: hidden; background: radial-gradient(ellipse at 50% 120%, #3b3570 0%, #1a2150 45%, #060a22 100%); display: flex; align-items: center; justify-content: center; }
.sl-garage-pic svg { width: 100%; height: 100%; display: block; }
.sl-dot { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: var(--sw); margin-right: 6px; vertical-align: -1px; box-shadow: inset 0 0 0 1px rgba(0,0,0,0.25); }
.tr-swatch.none[data-k="trim"] span { color: #2a1c06; text-shadow: none; }
.sl-edit { align-self: center; }
.sl-bob { animation: sl-bob 1.4s ease-in-out infinite; }
@keyframes sl-bob { 0%, 100% { transform: translateY(-1.1px) rotate(-0.6deg); } 50% { transform: translateY(1.1px) rotate(0.6deg); } }
.sr-leg { transform-box: fill-box; transform-origin: 50% 0; animation: sr-gallop 0.5s ease-in-out infinite alternate; }
.sr-leg.f { animation-delay: -0.25s; }
.sr-leg.b.far { animation-delay: -0.12s; }
.sr-leg.f.far { animation-delay: -0.37s; }
@keyframes sr-gallop { from { transform: rotate(-28deg); } to { transform: rotate(24deg); } }
.sr-nose-glow { animation: sr-glow 0.9s ease-in-out infinite alternate; }
@keyframes sr-glow { from { opacity: 0.25; } to { opacity: 0.6; } }
.sr-tw0, .sr-tw1 { animation: sr-twinkle 0.7s steps(1) infinite; }
.sr-tw1 { animation-delay: -0.35s; }
@keyframes sr-twinkle { 0% { opacity: 1; } 50% { opacity: 0.4; } }
.sr-flame { transform-box: fill-box; transform-origin: 100% 50%; animation: sr-flame 0.18s ease-in-out infinite alternate; }
@keyframes sr-flame { from { transform: scaleX(0.85); } to { transform: scaleX(1.1); } }
.sl-banner { display: flex; justify-content: center; gap: 8px; margin-top: 6px; }
.sl-banner svg { width: min(260px, 70vw); height: auto; aspect-ratio: 88 / 46; border-radius: 16px; background: radial-gradient(ellipse at 50% 120%, #3b3570 0%, #1a2150 50%, #0b1030 100%); }
@media (orientation: landscape) and (min-width: 560px) {
  .sl-garage .sl-garage-pic { width: 42%; height: 170px; flex: none; }
}
.sl-winner .big { display: flex; align-items: center; justify-content: center; gap: 10px; flex-wrap: wrap; }
`;
    document.head.append(css);
  }
})();
