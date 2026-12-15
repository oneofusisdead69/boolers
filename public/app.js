// Bool Games phone client. This file handles joining, the lobby, and shared UI pieces.
// Each game's screens live in /games/<gameId>.js and are loaded the first time they're needed.
// See /games/README.md in the repo for how to write one.

const socket = io();
const $app = document.getElementById('app');
const params = new URLSearchParams(location.search);
const urlRoom = params.get('room');

// ?seat=N gives each tab/iframe its own identity (used by dev.html to fake several phones).
const seat = params.get('seat');
const prefix = seat ? `pb${seat}_` : 'pb_';
const store = {
  get(k) { try { return localStorage.getItem(prefix + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(prefix + k, v); } catch {} },
  del(k) { try { localStorage.removeItem(prefix + k); } catch {} },
};

let playerId = store.get('id');
if (!playerId) {
  playerId = Math.random().toString(36).slice(2) + Date.now().toString(36);
  store.set('id', playerId);
}
// A secret only this phone knows, so nobody else can take over your seat with your (public) id.
let playerKey = store.get('key');
if (!playerKey) {
  playerKey = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  store.set('key', playerKey);
}

// Your avatar and colour, remembered on this phone. Until you pick one yourself, the room hands
// you one nobody else has (and the phone remembers that).
function myLook() {
  let look = { avatar: store.get('avatar'), color: store.get('color') };
  if (!LOOKS.AVATARS.includes(look.avatar) || !LOOKS.COLORS.includes(look.color)) {
    look = LOOKS.choose(look, [], true);
    store.set('avatar', look.avatar);
    store.set('color', look.color);
  }
  return look;
}
// The drink you have in front of you on the TV (none: whatever the room's drinking).
const myDrink = () => (LOOKS.DRINKS.includes(store.get('drink')) ? store.get('drink') : null);
const lookToSend = () => ({ ...(store.get('lookPicked') ? myLook() : {}), ...(myDrink() ? { drink: myDrink() } : {}) });

let homeError = '';

// Shared screen helpers (cards, dice, pickers…) live in /pb.js; this page plugs in the server.
PB.socket = socket;
PB.send = (type, data) => socket.emit('action', { type, ...data });
PB.redraw = () => render();

// ---------- Full screen ----------
// Browsers that allow it (Android) go full screen when you create, join or start a game, and
// show a button to get back to it. iPhone Safari doesn't allow websites to go full screen.

const fullscreen = {
  canRequest() {
    const el = document.documentElement;
    return !!(el.requestFullscreen || el.webkitRequestFullscreen);
  },
  active() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  },
  // Must run inside a tap. Quietly does nothing where it isn't allowed.
  enter() {
    if (seat || fullscreen.active() || !fullscreen.canRequest()) return;
    const el = document.documentElement;
    try {
      (el.requestFullscreen || el.webkitRequestFullscreen).call(el, { navigationUI: 'hide' })?.catch?.(() => {});
    } catch {}
  },
};

// ---------- Keep screen on ----------
// A screen wake lock stops the phone sleeping (and dropping out of the game). The setting is
// remembered per phone; the browser releases the lock when you switch apps, so it's taken
// again when you come back.

const stayOn = {
  supported: 'wakeLock' in navigator,
  wanted: store.get('stayOn') === '1',
  lock: null,
  async acquire() {
    if (!stayOn.supported || !stayOn.wanted || stayOn.lock || document.visibilityState !== 'visible') return;
    try {
      stayOn.lock = await navigator.wakeLock.request('screen');
      stayOn.lock.addEventListener('release', () => { stayOn.lock = null; stayOn.update(); });
    } catch {
      stayOn.lock = null; // not allowed right now (e.g. low battery); tried again on the next tap
    }
    stayOn.update();
  },
  async toggle() {
    stayOn.wanted = !stayOn.wanted;
    store.set('stayOn', stayOn.wanted ? '1' : '0');
    if (stayOn.wanted) await stayOn.acquire();
    else await stayOn.lock?.release().catch(() => {});
    stayOn.update();
  },
  // Updates the button text in place.
  update() {
    document.querySelectorAll('.stay-btn').forEach((b) => {
      b.textContent = stayOn.label();
      b.classList.toggle('on', stayOn.wanted);
    });
  },
  label() {
    if (!stayOn.wanted) return '☀️ Keep screen on: Off';
    return stayOn.lock ? '☀️ Keep screen on: On' : '☀️ Keep screen on: On (tap anywhere)';
  },
};
document.addEventListener('visibilitychange', () => stayOn.acquire());
// Some phones only allow it after a tap, so try again on any tap until it sticks.
document.addEventListener('click', () => stayOn.acquire());
stayOn.acquire();

function fullscreenButtons() {
  if (seat) return Prefs.button();
  const fs = !fullscreen.active() && fullscreen.canRequest() ? '<button class="fs-btn secondary" id="fs">⛶ Full screen</button>' : '';
  const stay = stayOn.supported ? `<button class="stay-btn secondary ${stayOn.wanted ? 'on' : ''}" id="stay">${stayOn.label()}</button>` : '';
  return fs + stay + Prefs.button() + Prefs.feedbackButton();
}

function bindFullscreenButtons() {
  document.getElementById('fs')?.addEventListener('click', () => fullscreen.enter());
  document.getElementById('stay')?.addEventListener('click', (e) => {
    e.stopPropagation(); // the tap-anywhere retry shouldn't race the toggle
    stayOn.toggle();
  });
}

// Hide the button once full screen (no full redraw, so typed text isn't lost).
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) {
  document.addEventListener(ev, () => document.querySelectorAll('.fs-btn').forEach((b) => (b.hidden = fullscreen.active())));
}

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), 2500);
}

function joinUrl() {
  return `${location.origin}/?room=${PB.state.code}`;
}

function leaveRoom() {
  socket.emit('leave');
  store.del('room');
  PB.state = null;
  history.replaceState(null, '', seat ? `/?seat=${seat}` : '/');
  render();
}

// Taps on anything with data-act send a game action; data-cmd sends a room command.
PB.onTaps($app, (cmd, data) => {
  if (cmd === 'leaveRoom') return leaveRoom();
  // The host's venue is remembered for their next room; picking one closes the venue list.
  if (cmd === 'setStyle') {
    store.set('lastVenue', data.style);
    if (venuesOpen) { venuesOpen = false; render(); }
  }
  socket.emit(cmd, data);
});
// The venue list's "…" opens it; ✕, or a tap outside the list, closes it.
$app.addEventListener('click', (e) => {
  const v = e.target.closest('[data-venues]');
  if (!v || (v.classList.contains('venue-pop') && e.target !== v)) return;
  venuesOpen = v.dataset.venues === 'open';
  render();
});

// ---------- Connection ----------

// The server closing the connection itself (a deploy) means: reconnect now.
socket.on('disconnect', (reason) => reason === 'io server disconnect' && socket.connect());
// Turned away by a server that's handing over to a new one: try again in a moment (it won't on its own).
socket.on('connect_error', () => { if (!socket.active) setTimeout(() => socket.connect(), 800 + Math.random() * 800); });

// A phone that's been locked or in another app can hold a dead connection for a while without
// noticing: when you come back to it, ask the room for where things are now.
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return void (hiddenAt = Date.now());
  if (Date.now() - hiddenAt < 3000) return;
  if (!socket.connected) return void socket.connect();
  const room = store.get('room');
  if (room) socket.emit('join', { code: room, playerId, key: playerKey, name: store.get('name'), ...lookToSend() }, () => {});
});

// A new version of the site: reload, once any game in progress is over (see PB.checkBuild).
const midGame = () => !!PB.state && PB.state.phase !== 'lobby';
socket.on('build', (build) => PB.checkBuild(build, midGame));

socket.on('connect', () => {
  // Rejoin automatically after a refresh or a dropped connection.
  const room = store.get('room');
  if (room) {
    socket.emit('join', { code: room, playerId, key: playerKey, name: store.get('name'), ...lookToSend() }, (res) => {
      if (res.error) {
        store.del('room');
        PB.state = null;
        render();
      }
    });
  }
});

// The list of games comes once, when we connect (see server.js); every state gets it added.
let gameList = [];
socket.on('games', (list) => { gameList = list; });

socket.on('state', (s) => {
  s.games = gameList;
  PB.track(s);
  PB.clockOffset = s.serverNow - Date.now();
  playSounds(PB.state, s);
  PB.state = s;
  store.set('room', s.code);
  if (!s.players.some((p) => p.id === playerId)) return leaveRoom();
  // Keep the look the room gave you, if you haven't picked your own.
  const meNow = s.players.find((p) => p.id === playerId);
  if (!store.get('lookPicked') && meNow.avatar) {
    store.set('avatar', meNow.avatar);
    store.set('color', meNow.color);
  }
  render();
});

socket.on('kicked', () => {
  store.del('room');
  PB.state = null;
  homeError = 'You were removed from the room';
  render();
});

// ---------- Avatar picker ----------
// Opened from your avatar on the home screen or in the lobby. In a room, changes go straight to
// everyone else.

let lookPicker = null;
function openLookPicker() {
  const look = myLook();
  if (!lookPicker) {
    lookPicker = document.createElement('div');
    lookPicker.className = 'prefs-overlay';
    lookPicker.addEventListener('click', (e) => {
      if (e.target === lookPicker || e.target.closest('[data-look-done]')) {
        lookPicker.remove();
        const typed = document.getElementById('name')?.value.trim();
        if (typed) store.set('name', typed); // the home screen redraws; keep what was typed
        return render();
      }
      const b = e.target.closest('[data-av], [data-color], [data-drink]');
      if (!b) return;
      if (b.dataset.drink !== undefined) {
        if (b.dataset.drink) store.set('drink', b.dataset.drink);
        else store.del('drink');
      } else {
        store.set('lookPicked', '1');
        if (b.dataset.av) store.set('avatar', b.dataset.av);
        if (b.dataset.color) store.set('color', b.dataset.color);
      }
      if (PB.state) socket.emit('setLook', { ...myLook(), drink: myDrink() });
      openLookPicker();
    });
  }
  lookPicker.innerHTML = `
    <div class="prefs-panel look-panel" role="dialog" aria-modal="true" aria-label="Your avatar">
      <header><h2>Your avatar</h2>${PB.avatarOf(look, 'lg')}</header>
      <div class="look-colors">${LOOKS.COLORS.map((c) => `
        <button class="${c === look.color ? 'on' : ''}" data-color="${c}" style="--pc:${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
      <div class="look-avatars">${LOOKS.AVATARS.map((a) => `
        <button class="${a === look.avatar ? 'on' : ''}" data-av="${a}" style="--pc:${look.color}">${a}</button>`).join('')}</div>
      <h3>Your drink <small class="muted">on the TV's table</small></h3>
      <div class="look-avatars look-drinks">
        <button class="house ${myDrink() ? '' : 'on'}" data-drink="" style="--pc:${look.color}">${PB.esc(ROOM_STYLES.STYLES[PB.state?.look || PB.state?.style]?.drink || '🍺')}<small>House</small></button>${LOOKS.DRINKS.map((d) => `
        <button class="${d === myDrink() ? 'on' : ''}" data-drink="${d}" style="--pc:${look.color}">${d}</button>`).join('')}</div>
      <button data-look-done>Done</button>
    </div>`;
  if (!lookPicker.isConnected) document.body.appendChild(lookPicker);
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-look]')) openLookPicker();
});

// ---------- Sound effects ----------
// Compares each new state with the last: a game's screens say which of its moments make a sound
// (dice rolled, card flipped), and the app adds "your turn" and the game ending.

// "Your turn" is when the game starts waiting on you (s.waiting, from each game's waitingOn). A
// moment that waits on nobody (the dice spinning, a ball in the air) isn't the turn moving on, so
// rolling again or your second ball doesn't chime.
let waitedOn = false;
function playSounds(prev, s) {
  const was = waitedOn;
  if (!s.game || s.waiting?.length) waitedOn = !!s.waiting?.includes(s.me);
  // It's just become your turn: a buzz in your pocket (even with a TV playing the sounds), and
  // the "YOUR TURN" banner pulses (PB.turn).
  if (waitedOn && !was && s.game && prev?.game && prev.code === s.code) {
    PB.turnAt = Date.now();
    PB.buzz('turn');
  }
  if (s.tv) return; // the TV plays the sounds
  if (!prev || !s.game || prev.gameType !== s.gameType || prev.code !== s.code) return;
  const sounds = PB.soundsFor(prev, s);
  if (waitedOn && !was) sounds.add('turn');
  const pick = PB.loudest(sounds);
  if (pick) Prefs.play(pick);
  if (pick !== 'turn' && pick !== 'win' && sounds.has('turn')) setTimeout(() => Prefs.play('turn'), 600);
}

// Quick updates a game sends without the whole state (where a dart is aimed).
socket.on('aim', (aim) => PB.screens[PB.state?.gameType]?.onAim?.(aim));
// Where the cars are in a race, many times a second (games/trackRacing.js).
socket.on('cars', (cars) => PB.screens[PB.state?.gameType]?.onCars?.(cars));
// The shooting gallery's crosshairs, new targets and shots, every tick (games/shootingGallery.js).
socket.on('gallery', (d) => PB.screens[PB.state?.gameType]?.onGallery?.(d));

// Full-screen "drink!" alert when someone hands you sips.
socket.on('drink', ({ sips, reason, from, title }) => {
  navigator.vibrate?.([200, 100, 200]);
  if (!PB.state?.tv) Prefs.play('drink'); // with a TV, the TV buzzes
  // Sips someone handed you say so first: "Ann gave you 3 sips".
  const given = from && sips && !title ? `<div class="drink-from"><b>${PB.esc(from)}</b> gave you ${PB.esc(PB.plural(sips, 'sip'))}</div>` : '';
  showAlert(`${given}<div class="big">🍺 ${PB.esc(PB.drinkTitle({ sips, title }))}</div><div>${from && !given ? `from ${PB.esc(from)}` : ''}${from && !given && reason ? ' · ' : ''}${PB.esc(reason)}</div>`, '', 4000);
});

// A message for the whole room. The water reminder between games is a banner across the top.
socket.on('notice', ({ kind, title, text }) => {
  if (kind === 'water') return showBanner(`💧 ${text}`);
  navigator.vibrate?.([100, 60, 100]);
  showAlert(`<div class="big">${PB.esc(title)}</div><div>${PB.esc(text)}</div>`, 'water', 8000);
});

function showBanner(text) {
  let el = document.getElementById('banner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'banner';
    el.className = 'water-banner';
    el.onclick = () => el.classList.remove('show');
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.classList.add('show');
  navigator.vibrate?.(60);
  clearTimeout(el.t);
  el.t = setTimeout(() => el.classList.remove('show'), 7000);
}

function showAlert(html, kind, ms) {
  const el = document.getElementById('drink-alert');
  el.className = `drink-alert ${kind}`;
  el.innerHTML = `${html}<small>tap to dismiss</small>`;
  el.hidden = false;
  compactAlert();
  clearTimeout(el.t);
  el.t = setTimeout(() => (el.hidden = true), ms);
}

// While it's your turn, a drink alert is a strip across the top instead of covering the screen,
// so it never swallows your throw or tap (your cup's just been sunk, and now you throw). Checked
// again with every state: the drink comes in just before the state that makes it your turn. The
// same while a game has the whole screen (you're driving: falling off Rainbow Road mid-race).
function compactAlert() {
  const el = document.getElementById('drink-alert');
  const s = PB.state;
  if (!el.hidden && el.classList.contains('water')) return;
  el.classList.toggle('compact', !!(s?.game && s.phase !== 'over' && (s.waiting?.includes(s.me) || PB.screens[s.gameType]?.fullscreen)));
}
document.getElementById('drink-alert').onclick = (e) => (e.currentTarget.hidden = true);

// ---------- Screens ----------

function renderHome() {
  // Redrawing (e.g. turning the phone) keeps whatever's been typed.
  const typedName = document.getElementById('name')?.value;
  const typedCode = document.getElementById('code')?.value;
  const typedRoomName = document.getElementById('room-name')?.value;
  const savedName = typedName ?? (store.get('name') || (seat ? `Player ${seat}` : ''));
  $app.innerHTML = `
    <h1 class="ls-l"><span class="logo-emoji">🍻</span> Bool <span>Games</span> <span class="logo-emoji">🎲</span></h1>
    <p class="tagline ls-l">Drinking games for your phones</p>
    <div class="card name-card ls-l">
      <button class="av-btn" data-look aria-label="Pick your avatar">${PB.avatarOf(myLook(), 'lg')}</button>
      <input id="name" placeholder="Your name" maxlength="16" autocomplete="off" value="${PB.esc(savedName)}">
    </div>
    <div class="card ls-l">
      <input id="code" class="code" placeholder="CODE" maxlength="12" autocomplete="off" autocapitalize="characters" value="${PB.esc(typedCode ?? urlRoom ?? '')}">
      <button id="join">Join room</button>
    </div>
    <p class="or ls-l">or</p>
    <div class="card ls-l">
      <input id="room-name" placeholder="Room name (optional)" maxlength="16" autocomplete="off" autocapitalize="characters" aria-describedby="room-name-hint" value="${PB.esc(typedRoomName ?? '')}">
      <p class="muted room-name-hint" id="room-name-hint">Friends type this to join. 3 to 12 letters or numbers, or leave it blank for a random code.</p>
      <button id="create" class="secondary">Create a new room</button>
    </div>
    <p class="tv-note ls-l">📺 <b>Got a TV or a laptop?</b> Open <b>${PB.esc(location.host)}/tv</b> on it and enter your room code. The table, the scores and the sound go on the big screen.</p>
    <p class="error ls-l" id="err">${PB.esc(homeError)}</p>
    <div class="card">
      <h2>📱 Pass and play</h2>
      <p class="muted">One phone, passed around. No room code needed.</p>
      <div class="segmented game-menus pp-menus">${MENUS.map(([id, label], i) => `
        <button class="${i ? '' : 'selected'}" data-pp-menu="${id}">${label}</button>`).join('')}</div>
      <div class="pass-play" data-pp-list="notBool" hidden>
        <a class="btn-link" href="/play/local.html?game=darts">🎯 Darts</a>
        <a class="btn-link" href="/play/local.html?game=jeopardy">🟦 Bool Jeopardy</a>
      </div>
      <div class="pass-play" data-pp-list="bool">
        <a class="btn-link" href="/play/local.html?game=slevens">🎲 Slevens</a>
        <a class="btn-link" href="/play/local.html?game=madMax">🃏 Mad Max</a>
        <a class="btn-link" href="/play/local.html?game=rideTheBus">🚌 Ride the Bus</a>
        <a class="btn-link" href="/play/local.html?game=kingsCup">👑 Kings Cup</a>
        <a class="btn-link" href="/play/local.html?game=liarsDice">🤥 Liar's Dice</a>
        <a class="btn-link" href="/play/local.html?game=shotPoker">☠️ Shot Poker</a>
        <a class="btn-link" href="/play/local.html?game=horseRace">🏇 Horse Race</a>
        <a class="btn-link" href="/play/local.html?game=aceRace">♠️ Ace Race</a>
        <a class="btn-link" href="/play/local.html?game=boatRace">🚣 Boat Race</a>
        <a class="btn-link" href="/play/local.html?game=beerPong">🏓 Beer Pong</a>
        <a class="btn-link" href="/play/local.html?game=quarters">🪙 Quarters</a>
      </div>
    </div>
    <div class="spacer"></div>
    ${fullscreenButtons()}
  `;
  PB.layout($app, '.ls-l');
  // Pass and play's two menus: the toggle shows one list or the other.
  $app.querySelectorAll('[data-pp-menu]').forEach((b) => {
    b.onclick = () => {
      $app.querySelectorAll('[data-pp-menu]').forEach((x) => x.classList.toggle('selected', x === b));
      $app.querySelectorAll('[data-pp-list]').forEach((l) => { l.hidden = l.dataset.ppList !== b.dataset.ppMenu; });
    };
  });
  bindFullscreenButtons();
  const $name = document.getElementById('name');
  const $code = document.getElementById('code');
  const $err = document.getElementById('err');

  function go(event, payload) {
    const name = $name.value.trim();
    if (!name) { $err.textContent = 'Enter your name'; $name.focus(); return; }
    store.set('name', name);
    fullscreen.enter();
    const style = event === 'create' ? store.get('lastVenue') || undefined : undefined;
    socket.emit(event, { ...payload, name, playerId, key: playerKey, style, ...lookToSend() }, (res) => {
      if (res.error) { $err.textContent = res.error; return; }
      homeError = '';
      store.set('room', res.code);
      if (!seat) history.replaceState(null, '', `/?room=${res.code}`);
    });
  }

  document.getElementById('join').onclick = () => {
    // (Codes are letters and numbers; the server checks them the same way.)
    const code = $code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 3) { $err.textContent = 'Enter the room code'; $code.focus(); return; }
    go('join', { code });
  };
  // A room name the host picks becomes the room's code (the server checks it); blank is random.
  const $roomName = document.getElementById('room-name');
  document.getElementById('create').onclick = () => go('create', { roomName: $roomName.value });
  $code.addEventListener('keydown', (e) => e.key === 'Enter' && document.getElementById('join').click());
  $roomName.addEventListener('keydown', (e) => e.key === 'Enter' && document.getElementById('create').click());
  if (!seat) (urlRoom && !savedName ? $name : urlRoom ? $code : $name).focus();
}

// Bots the host can add (lib/bots.js), up to three.
const BOT_LEVELS = { booler: { name: 'Booler', tag: 'great' }, baller: { name: 'Baller', tag: 'medium' }, npc: { name: 'NPC', tag: 'bad' } };
function botRow(s) {
  if (!s.isHost) return '';
  const count = s.players.filter((p) => p.bot).length;
  if (count >= 3) return '<p class="muted bot-row">🤖 Three bots is the most a room can have.</p>';
  return `<div class="bot-row"><span class="muted">Add a bot</span><div class="segmented">${Object.entries(BOT_LEVELS).map(([level, b]) => `
    <button class="secondary" data-cmd="addBot" data-level="${level}">${b.name}<small>${b.tag}</small></button>`).join('')}</div></div>`;
}

function playerList({ showKick }) {
  const s = PB.state;
  return `<ul class="players">${s.players.map((p) => `
    <li class="${p.connected ? '' : 'offline'}">
      ${p.id === s.me ? `<button class="av-btn" data-look aria-label="Change your avatar">${PB.avatar(p.id)}</button>` : PB.avatar(p.id)}
      <span class="name">${PB.esc(p.name)}${p.id === s.me ? ' (you) <small class="muted">tap your avatar to change it</small>' : ''}</span>
      ${p.id === s.hostId ? '<span class="tag">👑 host</span>' : ''}
      ${PB.isBirthday(p.id) ? '<span class="tag bday">🎂 birthday</span>' : ''}
      ${p.bot ? `<span class="tag bot">🤖 ${PB.esc(BOT_LEVELS[p.bot]?.tag || 'bot')}</span>` : ''}
      ${!p.connected ? '<span class="tag">offline</span>' : ''}
      ${showKick && p.id !== s.me && p.connected && !p.bot ? `<button class="make-host" data-cmd="makeHost" data-player-id="${PB.esc(p.id)}" data-confirm="Make ${PB.esc(p.name)} the host? They'll pick the games and settings." >👑 Make host</button>` : ''}
      ${showKick && p.id !== s.me ? `<button class="kick" data-cmd="kick" data-player-id="${PB.esc(p.id)}" data-confirm="Remove ${PB.esc(p.name)}?">✕</button>` : ''}
    </li>`).join('')}</ul>`;
}

function renderOptions() {
  const s = PB.state;
  const values = Object.fromEntries(s.options.map((o) => [o.id, o.value]));
  return PB.optionsHtml(s.options, values, { readOnly: !s.isHost });
}

// Around the World, between games: the vote for the next stop.
function renderTrip() {
  $app.innerHTML = `${Trip.html(PB.state)}<div class="spacer"></div><div class="game-foot">${PB.tabButton()}${Prefs.button()}${PB.leaveButton()}</div>`;
  Trip.bind($app, (event, data) => socket.emit(event, data), render);
}

// The end-of-night recap, while the host has it open.
function renderRecap() {
  $app.innerHTML = `${Recap.html(PB.state)}<div class="game-foot">${PB.leaveButton()}</div>`;
  PB.layout($app, '.recap-head, .recap-awards');
  document.getElementById('recap-share').onclick = async (e) => {
    e.currentTarget.disabled = true;
    await Recap.share(PB.state);
    e.currentTarget.disabled = false;
  };
}

// The host picks how the room looks; everyone's phone (and the TV) follows.
// The full venue list pops up from the lobby's "…" button.
let venuesOpen = false;

function roomStyleCard(s) {
  const { STYLES } = ROOM_STYLES;
  const style = STYLES[s.look] || STYLES[s.style] || STYLES.classic;
  // At the Birthday venue: whose birthday it is (lib/birthday.js).
  const bday = s.birthday ? `<p class="center bday-line">🎂 It's <b>${PB.esc(s.birthday.name)}</b>'s birthday! 🎉</p>` : '';
  if (!s.isHost) {
    if (!style.welcome && !s.venue) return bday;
    return `<p class="center room-welcome"><b>${PB.esc(style.emoji)} ${PB.esc(s.venue || style.label)}</b>${style.welcome ? `<br><span class="muted">${PB.esc(style.welcome)}</span>` : ''}</p>${bday}`;
  }
  return `<div class="card room-style-card">
      <h2>Venue &amp; style</h2>
      <input id="venue" maxlength="32" placeholder="Name it, e.g. Noah's Basement" value="${PB.esc(s.venue)}" autocomplete="off">
      ${PB.venuePicker(s.randomStyle ? 'random' : s.style, s.style, (id) => `data-cmd="setStyle" data-style="${PB.esc(id)}"`, { open: venuesOpen })}
      ${s.randomStyle ? `<p class="muted center">🔀 Now: ${PB.esc(STYLES[s.style]?.label || '')} · somewhere new every game</p>` : ''}
      ${style.welcome ? `<p class="muted center">${PB.esc(style.welcome)}</p>` : ''}
      ${birthdayPicker(s)}
    </div>`;
}

// At the Birthday venue the host picks whose birthday it is, from everyone in the room (or nobody).
function birthdayPicker(s) {
  if (s.style !== 'birthday' || s.randomStyle) return '';
  const on = s.birthday?.id || '';
  return `<label class="bday-pick"><span>🎂 Birthday:</span>
      <select id="bday" aria-label="Whose birthday is it?">
        <option value="" ${on ? '' : 'selected'}>Nobody picked</option>${s.players.map((p) => `
        <option value="${PB.esc(p.id)}" ${p.id === on ? 'selected' : ''}>${PB.esc(p.avatar || '')} ${PB.esc(p.name)}${p.id === s.me ? ' (you)' : ''}</option>`).join('')}
      </select></label>
    ${on ? '<p class="muted center bday-note">🥳 Their name\'s on the cake, and in the Bool Games they hand out +1 sip.</p>' : ''}`;
}

// The lobby's two game menus: Bool Games (the drinking games) and (Not) Bool Games (group games
// that aren't about drinking). Which one the host is looking at; null = the selected game's.
const MENUS = [['bool', '🍻 Bool Games'], ['notBool', '🎲 (Not) Bool Games']];
let lobbyMenu = null;

function gamePicker(s) {
  const selected = s.games.find((g) => g.id === s.selectedGame);
  const menu = lobbyMenu || selected?.menu || 'bool';
  const list = s.games.filter((g) => (g.menu || 'bool') === menu);
  return `
    <div class="segmented game-menus">${MENUS.map(([id, label]) => `
      <button class="${id === menu ? 'selected' : ''}" data-menu="${id}">${label}</button>`).join('')}</div>
    <div class="games">${list.map((g) => `
      <button class="game-option ${g.id === s.selectedGame ? 'selected' : ''}" data-cmd="selectGame" data-game-id="${PB.esc(g.id)}">
        ${PB.esc(g.name)}${g.bestWithTv ? '<span class="tv-best">📺 Best with a TV</span>' : ''}<small>${PB.esc(g.description)}</small>
      </button>`).join('') || '<p class="muted center">More coming soon.</p>'}</div>`;
}

// A game can add its own panel to the lobby (Shooting Gallery: your gun), from its screens'
// lobby(state); its screens load the first time it's picked.
function lobbyPanel(game) {
  if (!game?.lobbyPanel) return '';
  const screens = PB.screens[game.id];
  if (!screens) { PB.loadScreens(game.id, render); return ''; }
  return screens.lobby?.(PB.state) || '';
}

function renderLobby() {
  const s = PB.state;
  // Someone joining redraws the lobby: keep the venue name the host is typing.
  const typing = document.activeElement?.id === 'venue' ? document.activeElement : null;
  const draft = typing && { value: typing.value, from: typing.selectionStart, to: typing.selectionEnd };
  const host = s.isHost;
  const game = s.games.find((g) => g.id === s.selectedGame);
  const online = s.players.filter((p) => p.connected).length;
  const canStart = online >= game.minPlayers;

  $app.innerHTML = `
    <div class="card center ls-l">
      <h2>Room code</h2>
      <div class="room-code${s.code.length > 6 ? ' long' : ''}">${PB.esc(s.code)}</div>
      <img class="qr" src="/qr/${PB.esc(s.code)}" alt="QR code to join">
      <button id="share" class="secondary">Share invite link</button>
    </div>
    <div class="card ls-l">
      <h2 class="players-head">Players (${s.players.length})${PB.tvBadge()}</h2>
      ${playerList({ showKick: host })}
      ${botRow(s)}
    </div>
    <div class="card">
      ${host ? Trip.toggle() : ''}
      ${host && Trip.isOn() ? Trip.setup(s) : `
      <h2>Game</h2>
      ${host
        ? gamePicker(s)
        : `<p class="muted game-menu-tag">${game.menu === 'notBool' ? '🎲 (Not) Bool Games' : '🍻 Bool Games'}</p><p><strong>${PB.esc(game.name)}</strong>${game.bestWithTv ? ' <span class="tv-best">📺 Best with a TV</span>' : ''}</p><p class="muted">${PB.esc(game.description)}</p>`}
      ${PB.howToPlay(game.rules, `How to play ${game.name}`)}
      ${renderOptions()}
      ${lobbyPanel(game)}
      ${host && s.custom.length ? `
        <div class="custom-row">
          <small>${PB.hasCustom(game.id) ? '✏️ Using your edits' : 'Write your own questions and rules'}</small>
          <button class="secondary" id="customize">✏️ Customize</button>
        </div>` : ''}`}
    </div>
    ${roomStyleCard(s)}
    <div class="card tv-card">
      ${s.tv
        ? '<p>📺 <b>TV connected.</b> The table, scores and sounds are on the big screen.</p>'
        : `<p>📺 <b>Got a TV?</b> Open <b>${PB.esc(location.host)}/tv</b> on it and enter <b>${PB.esc(s.code)}</b>.</p>`}
    </div>
    ${s.players.some((p) => p.total || p.finished) ? PB.tab() : ''}
    ${host && s.players.some((p) => p.total || p.finished)
      ? '<button class="secondary" data-cmd="recap" data-open="true">🏁 Wrap up the night</button>' : ''}
    ${host && Trip.isOn()
      ? '<button id="trip-start">🏆 Start the tournament</button>'
      : host
      ? `<button id="start" ${canStart ? '' : 'disabled'}>${canStart ? 'Start game' : `Need ${PB.plural(game.minPlayers - online, 'more player')}`}</button>`
      : `<p class="center muted">Waiting for ${PB.esc(PB.name(s.hostId))} to start…</p>`}
    ${fullscreenButtons()}
    <button id="leave" class="link">Leave room</button>
  `;
  PB.layout($app, '.ls-l');
  bindFullscreenButtons();
  // Switching menus picks that menu's first game, unless the selected one is already in it.
  $app.querySelectorAll('[data-menu]').forEach((b) => {
    b.onclick = () => {
      lobbyMenu = b.dataset.menu;
      const inMenu = s.games.filter((g) => (g.menu || 'bool') === lobbyMenu);
      if (inMenu.length && !inMenu.some((g) => g.id === s.selectedGame)) socket.emit('selectGame', { gameId: inMenu[0].id });
      render();
    };
  });
  Trip.bind($app, (event, data) => socket.emit(event, data), render);
  // The venue's name is saved when you finish typing it.
  const venue = document.getElementById('venue');
  if (venue && draft) {
    venue.value = draft.value;
    venue.focus();
    venue.setSelectionRange(draft.from, draft.to);
  }
  document.getElementById('bday')?.addEventListener('change', (e) => socket.emit('setBirthday', { playerId: e.target.value }));
  if (venue) {
    const save = () => venue.value.trim() !== (PB.state.venue || '') && socket.emit('setVenue', { venue: venue.value });
    venue.addEventListener('change', save);
    venue.addEventListener('keydown', (e) => e.key === 'Enter' && venue.blur());
  }

  document.getElementById('share').onclick = async () => {
    const url = joinUrl();
    if (navigator.share) {
      try { await navigator.share({ title: 'Join my Bool Games room', text: `Room code ${s.code}`, url }); } catch {}
    } else {
      try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast(url); }
    }
  };
  document.getElementById('leave').onclick = leaveRoom;
  $app.querySelectorAll('[data-option]').forEach((b) => {
    b.onclick = () => socket.emit('setOption', { id: b.dataset.option, value: JSON.parse(b.dataset.value) });
  });
  PB.screens[game.id]?.lobbyBind?.();
  document.getElementById('customize')?.addEventListener('click', () => PB.editCustom(game.id, game.name, s.custom, render));
  const $start = document.getElementById('start');
  if ($start) {
    $start.onclick = () => {
      fullscreen.enter();
      socket.emit('start', { custom: PB.customFor(game.id) }, (res) => res.error && toast(res.error));
    };
  }
}

function renderGame() {
  const s = PB.state;
  const screens = PB.screens[s.gameType];
  if (!screens) {
    $app.innerHTML = '<p class="center muted">Loading…</p>';
    return PB.loadScreens(s.gameType, render, () => { $app.innerHTML = `<p class="error">Couldn't load ${PB.esc(s.gameType)}</p>`; });
  }
  // A screen returns null to keep what's showing (e.g. while a finger is mid-gesture). One that
  // can't draw (a bug, or a game saved by an older version) still leaves a way out: End game, Leave.
  let html;
  try {
    html = screens.render(s);
  } catch (err) {
    console.error(err);
    html = '<p class="center muted">Something went wrong showing this game.</p>';
  }
  if (html === null) return;
  // (A (Not) Bool game isn't about drinking: no 🍺 Tab button under it.)
  const notBool = s.games?.find((g) => g.id === s.gameType)?.menu === 'notBool';
  // Full-screen games place PB.endButton() themselves.
  $app.innerHTML = screens.fullscreen ? html : `
    ${html}
    <div class="spacer"></div>
    ${Trip.chip(s)}
    <div class="game-foot">${PB.tvBadge()}${notBool ? '' : PB.tabButton()}${Prefs.button()}${PB.endButton()}</div>
  `;
  if (!screens.fullscreen) PB.layout($app, screens.stage);
  screens.afterRender?.(s);
}

// While the game is waiting on you, the edge of the screen glows in your colour (style.css), so a
// glance at the phone on the table says whether it's you.
function turnGlow() {
  const s = PB.state;
  const mine = !!(s?.game && s.phase !== 'over' && s.waiting?.includes(s.me));
  document.body.classList.toggle('my-turn', mine);
  if (mine) document.body.style.setProperty('--me-color', PB.look(s.me).color);
}

function render() {
  PB.reloadIfDue(midGame);
  turnGlow();
  compactAlert();
  ROOM_STYLES.apply(PB.state?.look || PB.state?.style);
  if (!PB.state) return renderHome();
  if (PB.state.phase === 'lobby' && PB.state.trip) return renderTrip();
  if (PB.state.phase === 'lobby' && PB.state.recap) return renderRecap();
  if (PB.state.phase === 'lobby') return renderLobby();
  renderGame();
  PB.tickTimer();
}

render();
