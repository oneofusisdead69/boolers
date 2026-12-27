// Screens for Top Answers. Server logic: games/topAnswers.js
//
// Phones: the board, compact, over a text box (the keyboard comes up by itself where the phone
// allows) with a Send button and the clock. While you're typing, new states only redraw the parts
// around the box (data-ta-part), so the box, what's in it and the keyboard stay put.
// TV: our own game-show board (numbered slots that flip over to the answer and its share), the
// team scores either side, the pot in the middle, big strike crosses.
(() => {
  const { esc } = PB;
  const TEAM_NAMES = ['Red', 'Blue'];

  // What's being typed, kept between redraws (and which box it's for).
  let draft = { key: null, text: '' };
  let focusedKey = null;
  let curKey = null;
  // When each slot flipped and the last strike landed (on this screen), for the animations: a
  // redraw part-way through carries them on from where they were (a negative animation-delay).
  const flipAt = {};
  let strikeSeen = null;
  let strikeAt = 0;
  let reviewTimer = null;

  const g = (s) => s.game;
  const realName = (s, id) => s.players.find((p) => p.id === id)?.name ?? '???';
  const teamColour = (s, t) => esc(g(s).teams[t]?.color || '#888');
  const teamName = (s, t) => `Team ${esc(g(s).teams[t]?.name || TEAM_NAMES[t])}`;
  const mine = (s, id) => id === s.me && !PB.isTV;
  const since = (at) => Date.now() - at;

  // ---------- Pieces ----------

  // The two teams' scores either side, the pot in the middle.
  function scoreBar(s, { big = false } = {}) {
    const x = g(s);
    const team = (t) => `<div class="ta-team ${x.control === t && ['play', 'decide', 'steal'].includes(s.phase) ? 'on' : ''} ${x.myTeam === t && !PB.isTV && !PB.passAndPlay ? 'me' : ''}" style="--team:${teamColour(s, t)}">
      <span>${teamName(s, t)}</span><b>${x.scores[t]}</b></div>`;
    const showPot = x.board && s.phase !== 'over' && s.phase !== 'lightning';
    return `<div class="ta-bar ${big ? 'big' : ''}" data-ta-part="bar">${team(0)}
      <div class="ta-pot">${showPot ? `<small>Pot${x.mult > 1 ? ' ×2' : ''}</small><b>${x.pot}</b>` : `<small>Round</small><b>${Math.min(x.round, x.roundsTotal) || '–'}/${x.roundsTotal}</b>`}</div>
      ${team(1)}</div>`;
  }

  function question(s, { big = false } = {}) {
    const x = g(s);
    if (!x.board) return '';
    const b = x.board;
    return `<div class="ta-q ${big ? 'big' : ''}" data-ta-part="q">
      <small>${esc(b.emoji)} ${esc(b.cat)} · Round ${x.round} of ${x.roundsTotal}${b.house ? ' · house round' : ''}${x.mult > 1 ? ' · <em>double points</em>' : ''}</small>
      <p>${esc(b.q)}</p></div>`;
  }

  // The board: numbered slots, two columns, that flip over to the answer and its share.
  function board(s, { tv = false } = {}) {
    const x = g(s);
    const b = x.board;
    if (!b) return '';
    const n = b.slots.length;
    const half = Math.ceil(n / 2);
    let late = 0;
    const cells = b.slots.map((slot, i) => {
      const key = `${x.round}:${b.q}:${i}`;
      if (!slot) { delete flipAt[key]; return `<div class="ta-slot hidden"><i>${i + 1}</i></div>`; }
      // A slot found by a team flips now; the rest flip one after another at the end of the round.
      let delay = 0;
      if (slot.late) delay = 0.5 * late++;
      flipAt[key] ??= Date.now();
      const ago = since(flipAt[key]) / 1000;
      const anim = ago < delay + 0.6 ? `style="animation-delay:${(delay - ago).toFixed(2)}s"` : 'data-done';
      const by = slot.by === null || slot.by === undefined ? '' : `style="--team:${teamColour(s, slot.by)}"`;
      const size = slot.label.length > 16 ? 'xlong' : slot.label.length > 10 ? 'long' : '';
      return `<div class="ta-slot open ${slot.late ? 'late' : 'found'}" ${by}><div class="ta-face" ${anim}><span class="${size}">${esc(slot.label)}</span><b>${slot.share}</b></div></div>`;
    });
    // Column-wise: 1–4 down the left, 5–8 down the right.
    const ordered = [];
    for (let r = 0; r < half; r++) {
      ordered.push(cells[r]);
      ordered.push(cells[r + half] ?? '<div class="ta-slot blank"></div>');
    }
    return `<div class="ta-board ${tv ? 'tv' : ''}" data-ta-part="board" style="--rows:${half}">${ordered.join('')}</div>`;
  }

  // ✗ ✗ ✗: the strikes so far, and a big one across the screen as one lands.
  function strikes(s) {
    const x = g(s);
    if (!['play', 'steal'].includes(s.phase) && !(s.phase === 'roundEnd' && x.strikes)) return '';
    return `<div class="ta-strikes" data-ta-part="strikes">${[0, 1, 2].map((i) => `<i class="${i < x.strikes ? 'on' : ''}">✗</i>`).join('')}</div>`;
  }
  function bigStrike(s) {
    const x = g(s);
    if (strikeSeen === null) strikeSeen = x.strikeNo;
    if (x.strikeNo !== strikeSeen) { strikeSeen = x.strikeNo; strikeAt = Date.now(); }
    const ago = since(strikeAt);
    if (ago > 1300 || !x.strikes) return '<div data-ta-part="x"></div>';
    return `<div data-ta-part="x"><div class="ta-x" style="animation-delay:${(-ago / 1000).toFixed(2)}s">${'✗'.repeat(Math.max(1, Math.min(3, x.strikes)))}</div></div>`;
  }

  const banner = (title, sub = '', colour = null) => `<div class="ta-banner" ${colour ? `style="--team:${colour}"` : ''}><b>${title}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

  // The text box: autofocused, "send" on the keyboard, a Send button, the clock.
  function typeBox(s, key, { placeholder = 'Type your answer', clock = true, extra = '' } = {}) {
    curKey = key;
    if (draft.key !== key) draft = { key, text: '' };
    return `<form class="ta-type" data-key="${esc(key)}" autocomplete="off">
      <input id="ta-in" type="text" maxlength="60" enterkeyhint="send" autocomplete="off" autocorrect="on" autocapitalize="sentences" spellcheck="true" placeholder="${esc(placeholder)}" value="${esc(draft.text)}" aria-label="Your answer">
      <button type="submit">Send</button>
      ${clock && !g(s).relaxed ? `<span class="ta-clock">${PB.timer()}</span>` : ''}
      ${extra}
    </form>`;
  }

  // What happened with the latest guesses, in a line.
  function lastLine(s) {
    const x = g(s);
    const l = x.lastGuess;
    if (!l || s.phase !== 'play') return '';
    const who = esc(realName(s, l.id));
    if (!l.text) return `<p class="ta-last bad">⏱ ${who} ran out of time</p>`;
    return `<p class="ta-last ${l.slot >= 0 ? 'ok' : 'bad'}">${l.slot >= 0 ? '✅' : '❌'} ${who}: “${esc(l.text)}”${l.slot >= 0 ? ` → #${l.slot + 1}` : l.repeat ? ' (already up)' : ''}</p>`;
  }

  // The host's override, right after a typed answer is judged: accept it (as which answer?) or
  // reject it. Gone after a few seconds.
  function review(s) {
    const r = g(s).review;
    if (!r || PB.isTV) return '<div data-ta-part="review"></div>';
    const who = esc(realName(s, r.id));
    return `<div data-ta-part="review"><div class="ta-review">
      ${r.slot >= 0
        ? `<p>🧑‍⚖️ ${who}’s “${esc(r.text)}” counted as <b>${esc(r.matched)}</b>.</p><button class="secondary" data-act="reject">✋ Reject it</button>`
        : `<p>🧑‍⚖️ ${who}’s “${esc(r.text)}” didn’t match. Fair answer? Accept it as:</p>
          <div class="ta-accept">${r.options.map((o) => `<button class="secondary" data-act="accept" data-slot="${o.i}">${esc(o.label)}</button>`).join('')}</div>`}
    </div></div>`;
  }

  // The phone's screen sits on a dark panel, so it reads over any venue's scenery.
  const wrap = (html) => `<div class="ta-wrap">${html}</div>`;

  const waitLine = (text) => `<p class="ta-wait" data-ta-part="wait">${text}</p>`;

  // ---------- Teams ----------

  function teamsScreen(s) {
    const x = g(s);
    const movable = s.isHost && !PB.isTV;
    const cols = x.teams.map((t, i) => `<div class="ta-roster" style="--team:${esc(t.color)}"><h3>Team ${esc(t.name)}</h3>
      ${t.ids.map((id) => movable
        ? `<button class="ta-player" data-act="move" data-target-id="${esc(id)}">${PB.avatar(id, 'sm')}<span>${esc(realName(s, id))}</span><em>⇄</em></button>`
        : `<div class="ta-player">${PB.avatar(id, 'sm')}<span>${esc(realName(s, id))}</span></div>`).join('') || '<p class="muted">Nobody yet</p>'}</div>`).join('');
    const myT = x.myTeam >= 0 && !PB.passAndPlay && !PB.isTV ? x.teams[x.myTeam] : null;
    return wrap(`${banner('📋 Top Answers', myT ? `You’re on Team ${esc(myT.name)}` : 'Two teams, one survey')}
      <div class="ta-rosters">${cols}</div>
      ${movable
        ? `<p class="muted center">Tap someone to move them to the other team.</p>
          <div class="row"><button class="secondary" data-act="shuffle">🔀 New teams</button><button data-act="go" ${x.teams.every((t) => t.ids.length) ? '' : 'disabled'}>▶️ Start</button></div>`
        : `<p class="muted center">Waiting for ${esc(realName(s, s.hostId))} to start…</p>`}`);
  }

  // ---------- Phone screens ----------

  function faceScreen(s) {
    const x = g(s);
    const f = x.face;
    const [a, b] = f.ids;
    const vs = `<div class="ta-vs" data-ta-part="vs"><span style="--team:${teamColour(s, 0)}">${PB.avatar(a, 'sm')} ${esc(realName(s, a))}</span><b>FACE-OFF</b><span style="--team:${teamColour(s, 1)}">${esc(realName(s, b))} ${PB.avatar(b, 'sm')}</span></div>`;
    const said = f.answers.map((ans) => `<p class="ta-last ${ans.slot >= 0 ? 'ok' : 'bad'}">${ans.slot >= 0 ? '✅' : '❌'} ${esc(realName(s, ans.id))}: ${ans.text ? `“${esc(ans.text)}”` : 'no answer'}${ans.slot >= 0 ? ` → #${ans.slot + 1}` : ''}</p>`).join('');
    let main = '';
    if (f.stage === 'read') main = waitLine(f.pass === 2 ? '🔁 Neither is up there. Buzzers again…' : 'Get ready to buzz…');
    else if (f.stage === 'buzz') {
      main = f.ids.includes(s.me) && !PB.isTV
        ? `<div data-ta-part="wait"><button class="ta-buzz" data-act="buzz" style="--team:${teamColour(s, x.myTeam)}">BUZZ!</button><p class="center muted">First to buzz answers ${PB.timer()}</p></div>`
        : waitLine(`🔔 Buzzers open for ${esc(realName(s, a))} and ${esc(realName(s, b))} ${PB.timer()}`);
    } else if (f.stage === 'answer') {
      main = mine(s, f.answering)
        ? `<p class="ta-you" data-ta-part="wait" style="--team:${teamColour(s, x.myTeam)}">${PB.passAndPlay ? `${esc(realName(s, s.me))}, you’re` : 'You’re'} up! Name a top answer</p>${typeBox(s, `face:${x.round}:${f.pass}:${f.answers.length}`)}`
        : waitLine(`✍️ ${esc(realName(s, f.answering))} is typing… ${PB.timer()}`);
    }
    return wrap(`${scoreBar(s)}${question(s)}${vs}${board(s)}<div data-ta-part="said">${said}</div>${main}${review(s)}${bigStrike(s)}`);
  }

  function decideScreen(s) {
    const x = g(s);
    const f = x.face;
    const t = x.control;
    const main = mine(s, f.decider)
      ? `<div data-ta-part="wait"><p class="ta-you" style="--team:${teamColour(s, t)}">You won the face-off! ${PB.timer()}</p>
        <div class="ta-choice"><button data-act="decide" data-choice="play">▶️ Play</button><button class="secondary" data-act="decide" data-choice="pass">👉 Pass</button></div></div>`
      : waitLine(`${teamName(s, t)} won the face-off: play or pass? ${PB.timer()}`);
    return wrap(`${scoreBar(s)}${question(s)}${board(s)}${banner(`🎯 ${teamName(s, t)} has control`, '', teamColour(s, t))}${main}${review(s)}`);
  }

  function playScreen(s) {
    const x = g(s);
    const t = x.control;
    let main;
    if (mine(s, x.turnId)) {
      main = `<p class="ta-you" data-ta-part="wait" style="--team:${teamColour(s, t)}">${PB.passAndPlay ? `${esc(realName(s, s.me))}, your` : 'Your'} guess!</p>${typeBox(s, `play:${x.round}:${x.guessNo}`)}`;
    } else {
      main = waitLine(`✍️ ${esc(realName(s, x.turnId))} is guessing for ${teamName(s, t)}… ${PB.timer()}`);
    }
    return wrap(`${scoreBar(s)}${question(s)}${board(s)}${strikes(s)}<div data-ta-part="lastline">${lastLine(s)}</div>${main}${review(s)}${bigStrike(s)}`);
  }

  function stealScreen(s) {
    const x = g(s);
    const thief = 1 - x.control;
    let main;
    if (mine(s, x.stealId)) {
      main = `<p class="ta-you" data-ta-part="wait" style="--team:${teamColour(s, thief)}">🦹 Steal it! Talk it over, then type your team’s answer</p>${typeBox(s, `steal:${x.round}`, { placeholder: 'Your team’s answer' })}`;
    } else if (x.myTeam === thief && !PB.isTV && !PB.passAndPlay) {
      main = waitLine(`🦹 Steal! Help ${esc(realName(s, x.stealId))} pick one answer that’s up there ${PB.timer()}`);
    } else {
      main = waitLine(`🦹 ${teamName(s, thief)} is trying to steal: ${esc(realName(s, x.stealId))} types ${PB.timer()}`);
    }
    return wrap(`${scoreBar(s)}${question(s)}${board(s)}${strikes(s)}${main}${review(s)}${bigStrike(s)}`);
  }

  function resultTitle(s) {
    const r = g(s).result;
    if (!r) return '';
    const t = teamName(s, r.team);
    const pts = `${r.award} point${r.award === 1 ? '' : 's'}${r.mult > 1 ? ' (doubled)' : ''}`;
    if (r.how === 'clear') return banner(`🧹 ${t} cleared the board!`, `+${pts}`, teamColour(s, r.team));
    if (r.how === 'steal') return banner(`🦹 ${t} stole it!`, `+${pts}`, teamColour(s, r.team));
    return banner(`💰 ${t} banks the pot`, `+${pts}`, teamColour(s, r.team));
  }

  function roundEndScreen(s) {
    const x = g(s);
    const st = x.steal?.text ? `<p class="ta-last ${x.steal.slot >= 0 ? 'ok' : 'bad'}">🦹 Steal: “${esc(x.steal.text)}”${x.steal.slot >= 0 ? ` → #${x.steal.slot + 1}` : ': not there'}</p>` : '';
    return wrap(`${scoreBar(s)}${question(s)}${board(s)}<div data-ta-part="result">${resultTitle(s)}${st}</div>${review(s)}`);
  }

  // ---------- Lightning Round ----------

  function lrTable(s, { tv = false } = {}) {
    const lr = g(s).lr;
    const row = (p) => lr.answers[p].map((a, i) => {
      if (!a) return '<li class="empty"><span>…</span><b></b></li>';
      if (a.covered) return '<li class="covered"><span>■■■■■</span><b>■■</b></li>';
      if (a.skipped) return '<li class="skip"><span>(passed)</span><b>0</b></li>';
      return `<li class="${a.points ? 'ok' : 'bad'}" style="animation-delay:${(i * 0.5).toFixed(1)}s"><span>${esc(a.text)}${a.label && a.label.toLowerCase() !== a.text.toLowerCase() ? ` <small>(${esc(a.label)})</small>` : ''}</span><b>${a.points}</b></li>`;
    }).join('');
    return `<div class="ta-lr-table ${tv ? 'tv' : ''}" data-ta-part="lrtable">
      ${[0, 1].map((p) => `<div><h4>${PB.avatar(lr.ids[p], 'sm')} ${esc(realName(s, lr.ids[p]))}</h4><ol>${row(p)}</ol></div>`).join('')}
      <div class="ta-lr-total"><small>Total</small><b>${lr.stage === 'play' && lr.part === 1 ? '?' : lr.total}</b><span>${lr.target}+ wins ${lr.bonusPoints} bonus points${lr.bonus ? ' ✅' : ''}</span></div>
    </div>`;
  }

  function lightningScreen(s) {
    const x = g(s);
    const lr = x.lr;
    const who = lr.ids[lr.part];
    const head = banner('⚡ Lightning Round', `${teamName(s, lr.team)}: ${esc(realName(s, lr.ids[0]))} then ${esc(realName(s, lr.ids[1]))}`, teamColour(s, lr.team));
    let main = '';
    if (lr.stage === 'intro' || lr.stage === 'between') {
      main = waitLine(lr.stage === 'intro' ? `Five quick questions each. ${esc(realName(s, lr.ids[0]))} goes first: 20 seconds!` : `Now ${esc(realName(s, lr.ids[1]))}: 25 seconds, and no repeats!`);
    } else if (lr.stage === 'ready') {
      main = mine(s, who)
        ? `<div data-ta-part="wait"><p class="ta-you">${esc(realName(s, who))}: five questions, ${lr.part ? 25 : 20} seconds${lr.part ? ', and don’t repeat an answer' : ''}.</p><button class="ta-go" data-act="lrGo">⚡ Start my clock</button></div>`
        : waitLine(`Waiting for ${esc(realName(s, who))}…`);
    } else if (lr.stage === 'play') {
      const q = `<div class="ta-q" data-ta-part="q"><small>Question ${lr.idx + 1} of ${lr.qs.length}</small><p>${esc(lr.q)}</p></div>`;
      if (mine(s, who)) {
        const dup = lr.dup?.text ? `<p class="ta-dup">🔁 “${esc(lr.dup.text)}” was already said: try again!</p>` : '';
        main = `${q}<div data-ta-part="dup">${dup}</div>${typeBox(s, `lr:${lr.part}:${lr.n}:${lr.dup?.n || 0}`, { extra: '<button type="button" class="secondary ta-skip" data-act="lrSkip">Pass</button>' })}`;
      } else {
        main = `${q}${waitLine(`⚡ ${esc(realName(s, who))} is answering… ${PB.timer()}`)}`;
      }
    } else {
      main = waitLine(lr.bonus ? `🎉 ${lr.total} points: that’s the ${lr.bonusPoints} bonus too!` : `⚡ ${lr.total} points for ${teamName(s, lr.team)}`);
    }
    return wrap(`${scoreBar(s)}${head}${main}${lrTable(s)}${review(s)}`);
  }

  // ---------- The end ----------

  function overScreen(s) {
    const x = g(s);
    const won = x.winTeams || [];
    const title = won.length === 1 ? `🏆 ${teamName(s, won[0])} wins!` : '🤝 It’s a tie!';
    const rows = x.teams.map((t, i) => `<div class="ta-final ${won.includes(i) && won.length === 1 ? 'won' : ''}" style="--team:${esc(t.color)}">
      <h3>Team ${esc(t.name)}</h3><b>${x.scores[i]}</b>
      <div>${t.ids.map((id) => `<span>${PB.avatar(id, 'sm')} ${esc(realName(s, id))}</span>`).join('')}</div></div>`).join('');
    const hist = (x.history || []).map((h) => `<li><span>${esc(h.q)}</span><b style="color:${teamColour(s, h.team)}">+${h.award}</b></li>`).join('');
    const lr = x.lr ? `<li><span>⚡ Lightning Round${x.lr.bonus ? ` (+${x.lr.bonus} bonus)` : ''}</span><b style="color:${teamColour(s, x.lr.team)}">+${x.lr.total + x.lr.bonus}</b></li>` : '';
    return `${banner(title, 'Top Answers', won.length === 1 ? teamColour(s, won[0]) : null)}
      <div class="ta-finals">${rows}</div>
      <div class="card"><h2>Round by round</h2><ol class="ta-history">${hist}${lr}</ol></div>
      ${PB.isTV ? '' : PB.feed(4)}`;
  }

  // ---------- TV ----------

  // Both teams down the left, their players and scores.
  function tvSide(s) {
    const x = g(s);
    const busy = new Set([x.turnId, x.stealId, x.face?.answering, ...(x.face?.stage === 'buzz' ? x.face.ids : []), x.lr && x.lr.stage === 'play' ? x.lr.ids[x.lr.part] : null].filter(Boolean));
    return `<div class="ta-side">${x.teams.map((t, i) => `<div class="ta-side-team ${x.control === i && ['play', 'decide', 'steal'].includes(s.phase) ? 'on' : ''}" style="--team:${esc(t.color)}">
      <h3>Team ${esc(t.name)}<b>${x.scores[i]}</b></h3>
      ${t.ids.map((id) => `<div class="${busy.has(id) ? 'busy' : ''} ${s.players.find((p) => p.id === id)?.connected ? '' : 'offline'}">${PB.avatar(id, 'sm')}<span>${esc(realName(s, id))}</span></div>`).join('')}</div>`).join('')}</div>`;
  }

  function tvStatus(s) {
    const x = g(s);
    const f = x.face;
    switch (s.phase) {
      case 'faceoff':
        if (f.stage === 'read') return f.pass === 2 ? '🔁 Neither is on the board: buzzers again…' : `🎤 Face-off: ${esc(realName(s, f.ids[0]))} v ${esc(realName(s, f.ids[1]))}`;
        if (f.stage === 'buzz') return `🔔 BUZZERS OPEN: ${esc(realName(s, f.ids[0]))} v ${esc(realName(s, f.ids[1]))} ${PB.timer()}`;
        return `✍️ ${esc(realName(s, f.answering))} is typing… ${PB.timer()}`;
      case 'decide': return `🎯 ${teamName(s, x.control)} won the face-off: play or pass? ${PB.timer()}`;
      case 'play': return `✍️ ${esc(realName(s, x.turnId))} is guessing for ${teamName(s, x.control)} ${PB.timer()}`;
      case 'steal': return `🦹 ${teamName(s, 1 - x.control)} can steal it all: talk it over! ${esc(realName(s, x.stealId))} types ${PB.timer()}`;
      default: return '';
    }
  }

  function tvScreen(s) {
    const x = g(s);
    let main;
    if (s.phase === 'teams') {
      main = `<div class="ta-tv-title">📋 Top Answers</div>
        <div class="ta-rosters tv">${x.teams.map((t) => `<div class="ta-roster" style="--team:${esc(t.color)}"><h3>Team ${esc(t.name)}</h3>${t.ids.map((id) => `<div class="ta-player">${PB.avatar(id, 'sm')}<span>${esc(realName(s, id))}</span></div>`).join('')}</div>`).join('')}</div>
        <p class="ta-tv-status">The host picks the teams on their phone, then starts.</p>`;
    } else if (s.phase === 'lightning') {
      const lr = x.lr;
      const q = lr.stage === 'play' ? `<div class="ta-q big"><small>⚡ ${esc(realName(s, lr.ids[lr.part]))} · question ${lr.idx + 1} of ${lr.qs.length}</small><p>${esc(lr.q)}</p></div>` : '';
      const status = lr.stage === 'play' ? `⚡ ${esc(realName(s, lr.ids[lr.part]))} is answering ${PB.timer()}` : lr.stage === 'done' ? (lr.bonus ? `🎉 ${lr.total} points: that’s the bonus!` : `⚡ ${lr.total} points`) : `⚡ The Lightning Round: ${teamName(s, lr.team)}`;
      main = `${scoreBar(s, { big: true })}<div class="ta-tv-title">⚡ Lightning Round</div>${q}<p class="ta-tv-status">${status}</p>${lrTable(s, { tv: true })}`;
    } else if (s.phase === 'over') {
      main = overScreen(s);
    } else {
      const res = s.phase === 'roundEnd' ? resultTitle(s) : `<p class="ta-tv-status">${tvStatus(s)}</p>`;
      main = `${scoreBar(s, { big: true })}${question(s, { big: true })}${board(s, { tv: true })}${strikes(s)}${res}${bigStrike(s)}`;
    }
    return `<div class="ta-tv">${main}</div>${tvSide(s)}`;
  }

  // ---------- Phone ----------

  function phone(s) {
    curKey = null;
    switch (s.phase) {
      case 'teams': return teamsScreen(s);
      case 'faceoff': return faceScreen(s);
      case 'decide': return decideScreen(s);
      case 'play': return playScreen(s);
      case 'steal': return stealScreen(s);
      case 'roundEnd': return roundEndScreen(s);
      case 'lightning': return lightningScreen(s);
      case 'over': return wrap(overScreen(s));
      default: return '';
    }
  }

  // While you're typing in the same box: swap only the parts around it, and keep the box.
  function patch(html) {
    const box = document.querySelector('form.ta-type');
    if (!box || box.dataset.key !== curKey || document.activeElement !== box.querySelector('input')) return false;
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    const parts = [...tpl.content.querySelectorAll('[data-ta-part]')];
    const now = [...document.querySelectorAll('[data-ta-part]')];
    if (parts.length !== now.length || parts.some((p, i) => p.dataset.taPart !== now[i].dataset.taPart)) return false;
    parts.forEach((p, i) => { if (now[i].outerHTML !== p.outerHTML) now[i].replaceWith(p); });
    const clock = tpl.content.querySelector('.ta-clock');
    const mineClock = box.querySelector('.ta-clock');
    if (!!clock !== !!mineClock) return false;
    return true;
  }

  PB.register('topAnswers', {
    reset() {
      draft = { key: null, text: '' };
      focusedKey = null;
      strikeSeen = null;
    },
    stage: '.ta-board, .ta-q, .ta-bar, .ta-lr-table',
    tv: tvScreen,
    tvTable: false,
    tvLeft: '.ta-side',
    // The TV sidebar's scores: each team's total, beside its players.
    tvBoard(s) {
      const x = g(s);
      if (!x?.teams) return null;
      const order = [0, 1].sort((a, b) => x.scores[b] - x.scores[a]);
      return {
        title: `📋 ${x.teams[0].name} ${x.scores[0]} · ${x.teams[1].name} ${x.scores[1]}`,
        rows: order.flatMap((t) => x.teams[t].ids.map((id) => ({ id, value: x.scores[t], note: `Team ${x.teams[t].name}` }))),
      };
    },
    sounds(prev, s) {
      const a = prev.game;
      const b = s.game;
      const out = [];
      if (b.strikeNo > (a.strikeNo || 0)) out.push('strike');
      if (b.flips > (a.flips || 0) && b.board && b.board.slots.filter(Boolean).length > (a.board?.slots.filter(Boolean).length || 0) && s.phase !== 'roundEnd') out.push('reveal');
      if (s.phase === 'roundEnd' && prev.phase !== 'roundEnd') out.push(b.result?.how === 'held' ? 'card' : 'win');
      if (s.phase === 'faceoff' && b.face?.stage === 'buzz' && a.face?.stage !== 'buzz') out.push('beep');
      if (s.phase === 'faceoff' && b.face?.stage === 'answer' && a.face?.stage === 'buzz') {
        // You won the buzz: your phone buzzes in your hand (on phones that can; not iPhones).
        if (b.face.answering === s.me && !PB.isTV) { try { navigator.vibrate?.([220, 80, 220]); } catch {} }
        out.push('bell');
      }
      if (s.phase === 'lightning' && prev.phase !== 'lightning') out.push('go');
      if (s.phase === 'lightning' && b.lr?.n > (a.lr?.n || 0)) out.push('card');
      if (s.phase === 'steal' && prev.phase !== 'steal') out.push('bell');
      return out;
    },
    render(s) {
      const html = phone(s);
      if (!PB.isTV && patch(html)) return null;
      return html;
    },
    afterRender(s) {
      if (PB.isTV) return;
      const form = document.querySelector('form.ta-type');
      if (form) {
        const input = form.querySelector('input');
        input.addEventListener('input', () => { draft.text = input.value; });
        form.onsubmit = (e) => {
          e.preventDefault();
          const text = input.value.trim();
          if (!text) return;
          draft.text = '';
          input.value = '';
          PB.act('answer', { text });
        };
        // A new box: the keyboard comes up (where the phone lets a page do that), the box in view.
        if (focusedKey !== form.dataset.key) {
          focusedKey = form.dataset.key;
          try { input.focus({ preventScroll: true }); } catch {}
          setTimeout(() => form.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
        }
      }
      // The override buttons go when their window does.
      clearTimeout(reviewTimer);
      if (s.game.review) reviewTimer = setTimeout(() => PB.rerender(), s.game.review.left + 100);
      // (And the big ✗ and the flips finish without waiting for the next state.)
      if (document.querySelector('.ta-x')) setTimeout(() => { if (Date.now() - strikeAt > 1300) PB.rerender(); }, 1400);
    },
  });
})();
