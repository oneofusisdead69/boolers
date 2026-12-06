// Screens for Bool Jeopardy. Server logic: games/jeopardy.js
(() => {
  const { esc, name } = PB;
  // The wager being built on this phone ($, on a Daily Double or in the Final), with its own
  // limits, reset for each new one.
  let dollars = null;
  let dollarsFor = null;
  let limits = { lo: 0, hi: 0 };
  const money = (n) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US')}`;
  const signed = (n) => (n > 0 ? `+${money(n)}` : money(n));
  const isMe = (s, id) => id === s.me && !PB.passAndPlay && !PB.isTV;
  // The player's own name (PB.name says "You" for yourself).
  const realName = (s, id) => s.players.find((p) => p.id === id)?.name ?? '???';
  const here = (s, id) => s.players.find((p) => p.id === id)?.connected;
  const colour = (id) => esc(PB.look(id).color);
  const LETTERS = ['A', 'B', 'C', 'D'];
  // Hard questions on: a small badge wherever the board or a clue is.
  const hardTag = (s) => (s.game.hard ? '<span class="jp-hard">🔥 Hard</span>' : '');

  // ---------- Pieces ----------

  // Everyone's $ along the bottom, the picker marked.
  function scores(s) {
    const g = s.game;
    const rows = g.order.map((id) => s.players.find((p) => p.id === id)).filter(Boolean)
      .sort((a, b) => (g.scores[b.id] || 0) - (g.scores[a.id] || 0));
    return `<div class="jp-scores">${rows.map((p) => {
      return `<div class="jp-score ${p.id === g.pickerId && ['board', 'ddWager'].includes(s.phase) ? 'picker' : ''} ${p.connected ? '' : 'offline'}" style="--pc:${colour(p.id)}">
        ${PB.avatar(p.id, 'sm')}<span>${esc(p.name)}${isMe(s, p.id) ? ' (you)' : ''}</span>
        <b class="${(g.scores[p.id] || 0) < 0 ? 'neg' : ''}">${money(g.scores[p.id] || 0)}</b>
      </div>`;
    }).join('')}</div>`;
  }

  // The board: category names over their $ values; picked clues are blank.
  function board(s, { tappable = false, tv = false } = {}) {
    const g = s.game;
    const cols = g.board.length;
    // (The house category, about the venue, wears the venue's emoji.)
    const heads = g.board.map((c) => `<div class="jp-cat ${c.emoji ? 'house' : ''}">${c.emoji ? `<i>${esc(c.emoji)}</i>` : ''}<span>${esc(c.name)}</span></div>`).join('');
    let cells = '';
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < cols; c++) {
        const x = g.board[c].cells[r];
        const last = g.clue && g.clue.c === c && g.clue.r === r;
        if (x.used) cells += `<div class="jp-cell used ${last ? 'last' : ''}"></div>`;
        else if (tappable) cells += `<button class="jp-cell" data-act="pick" data-c="${c}" data-r="${r}">$${x.value}</button>`;
        else cells += `<div class="jp-cell">$${x.value}</div>`;
      }
    }
    return `${g.hard ? `<div class="jp-board-tag">${hardTag(s)}</div>` : ''}<div class="jp-board ${tv ? 'tv' : ''} ${tappable ? 'mine' : ''}" style="--cols:${cols}">${heads}${cells}</div>`;
  }

  // How the last clue went, in a line.
  function lastLine(s) {
    const l = s.game.last;
    if (!l) return '';
    const parts = l.results.map((x) => `${x.right ? '✅' : x.left ? '🚪' : '❌'} ${esc(realName(s, x.id))}${x.delta ? ` ${signed(x.delta)}` : ''}`);
    return `<p class="jp-last">Last: ${esc(l.cat)} $${l.value}${l.dd ? ` (Daily Double${l.wager ? `, ${money(l.wager)} wagered` : ''})` : ''} · ${parts.length ? parts.join(' · ') : 'nobody buzzed'} · it was <b>${esc(l.answer)}</b></p>`;
  }

  function clueCard(s, { big = false } = {}) {
    const k = s.game.clue;
    return `<div class="jp-clue ${big ? 'big' : ''} ${k.dd ? 'dd' : ''}">
      <div class="jp-clue-head"><span>${esc(k.cat)} ${hardTag(s)}</span><b>${k.dd ? `Daily Double${k.wager ? ` · ${money(k.wager)}` : ''}` : `$${k.value}`}</b></div>
      <p class="jp-q">${esc(k.q || '')}</p>
    </div>`;
  }

  // The four options: tappable for whoever's answering, else just shown. Wrong picks are crossed
  // out; at the reveal, the right one lights up.
  // Only whoever's answering gets buttons; everyone else sees a plain list (with who picked what).
  function options(s, list, { act = null, answer = null, wrong = [], mine = null, picks = [] } = {}) {
    if (!list) return '';
    return `<div class="jp-options ${act ? '' : 'watching'}">${list.map((o, i) => {
      const cls = [answer === i ? 'right' : '', wrong.includes(i) ? 'wrong' : '', mine === i ? 'mine' : ''].join(' ');
      const tag = act && !wrong.includes(i) ? 'button' : 'div';
      const who = picks.filter((x) => x.pick === i).map((x) => PB.avatar(x.id, 'sm')).join('');
      return `<${tag} class="jp-opt ${cls}" ${tag === 'button' ? `data-act="${act}" data-i="${i}"` : ''}><i>${LETTERS[i]}</i><span>${esc(o)}</span>${who ? `<em class="jp-who">${who}</em>` : ''}</${tag}>`;
    }).join('')}</div>`;
  }

  // Who got what on this clue.
  function results(s, list) {
    if (!list?.length) return '';
    return `<ul class="jp-results">${list.map((x) => {
      const what = x.right ? 'got it' : x.left ? 'left' : x.timeout ? 'ran out of time' : 'missed';
      return `<li class="${x.right ? 'ok' : 'bad'}">${PB.avatar(x.id, 'sm')}<span><b>${esc(realName(s, x.id))}</b> ${what}</span><em>${x.delta ? signed(x.delta) : ''}</em></li>`;
    }).join('')}</ul>`;
  }

  // A wager in $, like the show: − / + $100, a middle amount, or all in (the most you can: your
  // score, or $1000 if that's more). `key` starts a fresh one; `allIn` names the all-in button.
  function moneyPicker({ key, lo, hi, start, act, allIn }) {
    if (dollarsFor !== key) { dollars = start; dollarsFor = key; }
    limits = { lo, hi };
    dollars = Math.min(hi, Math.max(lo, dollars));
    const mid = Math.min(hi, 500);
    return `<div class="card jp-wager">
      <div class="ld-qty jp-dollars">
        <button class="secondary" data-jp="step" data-step="-100" ${dollars <= lo ? 'disabled' : ''}>−</button>
        <b>${money(dollars)}</b>
        <button class="secondary" data-jp="step" data-step="100" ${dollars >= hi ? 'disabled' : ''}>+</button>
      </div>
      <div class="sp-quick">
        ${lo === 0 ? `<button class="secondary" data-jp="set" data-to="0">$0</button>` : ''}
        <button class="secondary" data-jp="set" data-to="${mid}">${money(mid)}</button>
        <button class="secondary jp-allin" data-jp="set" data-to="${hi}">${allIn} (${money(hi)})</button>
      </div>
      <button data-act="${act}" data-amount="${dollars}">Wager ${money(dollars)}<small>Right: +${money(dollars)} · Wrong: −${money(dollars)}</small></button>
    </div>`;
  }

  // The Daily Double's wager: $5 up to your score or $1000.
  function ddPicker(s) {
    const k = s.game.clue;
    return moneyPicker({ key: `dd:${s.game.clueNo}`, lo: k.ddMin, hi: k.ddMax, start: Math.min(k.ddMax, 500), act: 'wager', allIn: 'True Daily Double' });
  }
  const ddLine = (s) => `<p class="center">Wager $${s.game.clue.ddMin} to ${money(s.game.clue.ddMax)} before you see the clue. Only you answer.</p>`;

  // The Final's wager: $0 up to your score or $1000.
  function finalPicker(s) {
    const f = s.game.finalRound;
    return moneyPicker({ key: `final:${s.me}`, lo: f.min, hi: f.max, start: Math.min(f.max, Math.round(f.max / 300) * 100), act: 'finalWager', allIn: 'All in' });
  }

  const banner = (title, sub = '') => `<div class="turn jp-head">${title}${sub ? `<span>${sub}</span>` : ''}</div>`;

  // ---------- Phone screens ----------

  function voteScreen(s) {
    const g = s.game;
    const v = g.vote;
    const locked = v.lockedIn.includes(s.me);
    const waiting = s.players.filter((p) => p.connected && !v.lockedIn.includes(p.id)).map((p) => esc(realName(s, p.id)));
    if (s.phase === 'voted') {
      return `${banner('🗳️ The votes are in', 'Here’s your board')}
        ${voteGrid(s, { result: true })}
        ${houseLine(g.vote)}
        ${scores(s)}`;
    }
    return `${banner(`🗳️ Pick the categories ${hardTag(s)}`, `Tap up to ${g.maxPicks}: the top ${v.voted} make the board ${g.relaxed ? '' : PB.timer()}`)}
      ${PB.passAndPlay ? `<p class="center jp-whose">${PB.avatar(s.me, 'sm')} <b>${esc(name(s.me))}</b>’s picks</p>` : ''}
      ${voteGrid(s, { tappable: !locked })}
      ${houseLine(v)}
      ${locked
        ? `<p class="center muted">✓ Locked in${waiting.length ? ` · waiting on ${waiting.join(', ')}` : ''}</p>`
        : `<button class="jp-lock" data-act="lockIn">🔒 Lock in (${v.mine.length}/${g.maxPicks})</button>`}
      ${scores(s)}`;
  }

  // The fifth column, which isn't voted on: the venue's own.
  const houseLine = (v) => `<p class="jp-house">+ the house category: <b>${esc(v.house.emoji)} ${esc(v.house.name)}</b></p>`;

  function voteGrid(s, { tappable = false, result = false, counts = false } = {}) {
    const v = s.game.vote;
    const order = result ? v.pool.map((_, i) => i).sort((a, b) => (v.chosen.includes(b) - v.chosen.includes(a)) || v.counts[b] - v.counts[a]) : v.pool.map((_, i) => i);
    const most = Math.max(1, ...v.counts);
    return `<div class="jp-vote-grid ${result ? 'result' : ''}">${order.map((i) => {
      const on = v.mine.includes(i) && !PB.isTV;
      const won = result && v.chosen.includes(i);
      const n = v.counts[i];
      const tag = tappable ? 'button' : 'div';
      const show = counts || result;
      return `<${tag} class="jp-vote ${on ? 'on' : ''} ${won ? 'won' : ''} ${result && !won ? 'lost' : ''}" ${tappable ? `data-act="toggle" data-i="${i}"` : ''}>
        <span>${esc(v.pool[i])}</span>${on && !result ? '<i>✓</i>' : ''}
        ${show ? `<b>${PB.plural(n, 'vote')}</b><em style="width:${Math.round((n / most) * 100)}%"></em>` : ''}
      </${tag}>`;
    }).join('')}</div>`;
  }

  function boardScreen(s) {
    const g = s.game;
    const mine = g.pickerId === s.me;
    const head = !g.left
      ? banner('🏁 Board cleared', g.final ? 'The Final is next' : 'That’s the game')
      : PB.turn(g.pickerId, mine ? 'Pick a clue' : 'Picking a clue…');
    return `${head}
      ${lastLine(s)}
      ${board(s, { tappable: mine && !PB.isTV })}
      ${scores(s)}`;
  }

  function ddScreen(s) {
    const g = s.game;
    const k = g.clue;
    const mine = g.pickerId === s.me;
    return `<div class="jp-dd"><b>DAILY<br>DOUBLE!</b><span>${esc(k.cat)} · $${k.value}</span></div>
      ${hardTag(s) ? `<p class="center">${hardTag(s)}</p>` : ''}
      ${mine
        ? `${ddLine(s)}${ddPicker(s)}`
        : `<p class="center muted">${PB.avatar(g.pickerId, 'sm')} ${esc(name(g.pickerId))} is wagering up to ${money(k.ddMax)}…</p>`}
      ${scores(s)}`;
  }

  // The clue, the buzzer and the answer.
  function clueScreen(s) {
    const g = s.game;
    const k = g.clue;
    let below = '';
    if (g.stage === 'read') {
      below = `<button class="jp-buzz wait" disabled>${k.dd ? `${esc(realName(s, g.pickerId))} answers…` : 'Get ready…'}</button>`;
    } else if (g.stage === 'open') {
      if (PB.passAndPlay) {
        const can = s.players.filter((p) => p.connected && !k.locked.includes(p.id));
        below = `<div class="card jp-ring"><b>🔔 Who rang in first? ${PB.timer()}</b>
          <div class="jp-ring-grid">${can.map((p) => `<button data-act="buzz" data-who="${esc(p.id)}" style="--pc:${colour(p.id)};--pc-ink:${PB.inkOn(PB.look(p.id).color)}">${PB.avatar(p.id, 'sm')}<span>${esc(p.name)}</span></button>`).join('')}</div></div>`;
      } else if (k.locked.includes(s.me)) {
        below = `<div class="jp-buzz out">🔒 You’re out of this one</div><p class="center muted">The others can still buzz in ${PB.timer()}</p>`;
      } else {
        below = `<button class="jp-buzz live" data-act="buzz" style="--pc:${colour(s.me)};--pc-ink:${PB.inkOn(PB.look(s.me).color)}">BUZZ!</button><p class="center muted">First to buzz answers ${PB.timer()}</p>`;
      }
    } else if (g.stage === 'answer') {
      const id = k.buzzerId;
      if (id === s.me) {
        below = `<div class="jp-in mine" style="--pc:${colour(id)}">🔔 ${PB.passAndPlay ? `${esc(name(id))}, you’re in!` : 'You’re in!'} Pick one ${PB.timer()}</div>
          ${options(s, k.options, { act: 'answer', wrong: k.wrong })}`;
      } else {
        below = `<div class="jp-in" style="--pc:${colour(id)}">${PB.avatar(id, 'sm')} ${esc(name(id))} is answering… ${PB.timer()}</div>
          ${options(s, k.options, { wrong: k.wrong, picks: k.results })}`;
      }
    }
    // (The options only show once someone's buzzed in: after a miss, they stay up with it crossed out.)
    const between = g.stage === 'open' && k.options ? options(s, k.options, { wrong: k.wrong, picks: k.results }) : '';
    return `${clueCard(s)}
      ${below}
      ${between}
      ${results(s, k.results)}
      ${scores(s)}`;
  }

  function revealScreen(s) {
    const g = s.game;
    const k = g.clue;
    const right = k.results.find((x) => x.right);
    const mine = k.results.find((x) => x.id === s.me && !PB.passAndPlay)?.pick ?? null;
    return `${banner(right ? `✅ ${esc(realName(s, right.id))} got it!` : k.results.length ? '❌ Nobody got it' : '⏱ Nobody buzzed in', `It was ${esc(k.options[k.answer])}`)}
      ${PB.passAndPlay ? '' : myResult(s)}
      ${clueCard(s)}
      ${options(s, k.options, { answer: k.answer, wrong: k.wrong, mine, picks: k.results })}
      ${results(s, k.results)}
      ${scores(s)}`;
  }

  function finalWagerScreen(s) {
    const g = s.game;
    const f = g.finalRound;
    const waiting = s.players.filter((p) => p.connected && !f.wagered.includes(p.id)).map((p) => esc(realName(s, p.id)));
    return `<div class="jp-final-cat"><small>🏁 The Final · the category is</small><b>${esc(f.cat)}</b></div>
      ${f.myWager !== null
        ? `<p class="center">Your wager: <b>${money(f.myWager)}</b></p><p class="center muted">Waiting on ${waiting.join(', ') || 'nobody'}… ${g.relaxed ? '' : PB.timer()}</p>`
        : `<p class="center">${PB.passAndPlay ? `<b>${esc(name(s.me))}</b>, wager` : 'Wager'} in secret, before you see the clue: $0 to ${money(f.max)}. ${g.relaxed ? '' : PB.timer()}</p>${finalPicker(s)}`}
      ${scores(s)}`;
  }

  function finalAnswerScreen(s) {
    const g = s.game;
    const f = g.finalRound;
    const canAnswer = f.myWager !== null && f.myAnswer === null;
    const waiting = s.players.filter((p) => p.connected && f.wagered.includes(p.id) && !f.answered.includes(p.id)).map((p) => esc(realName(s, p.id)));
    return `<div class="jp-clue final"><div class="jp-clue-head"><span>🏁 Final · ${esc(f.cat)}</span><b>${f.myWager !== null ? money(f.myWager) : ''}</b></div><p class="jp-q">${esc(f.q)}</p></div>
      ${canAnswer
        ? `<p class="center">${PB.passAndPlay ? `<b>${esc(name(s.me))}</b>, pick` : 'Pick'} your answer in secret ${g.relaxed ? '' : PB.timer()}</p>${options(s, f.options, { act: 'finalAnswer' })}`
        : `<p class="center muted">${f.myAnswer !== null ? '✓ Answer locked in. ' : ''}Waiting on ${waiting.join(', ') || 'nobody'}… ${g.relaxed ? '' : PB.timer()}</p>`}
      ${scores(s)}`;
  }

  function standings(s) {
    const g = s.game;
    const rows = g.order.map((id) => s.players.find((p) => p.id === id)).filter(Boolean).sort((a, b) => (g.scores[b.id] || 0) - (g.scores[a.id] || 0));
    const fr = Object.fromEntries((g.finalRound?.results || []).map((r) => [r.id, r]));
    return `<ol class="jp-standings">${rows.map((p, i) => {
      const r = fr[p.id];
      const pickText = r ? (r.pick === null ? 'no answer' : esc(g.finalRound.options[r.pick])) : '';
      return `<li class="${g.winners?.includes(p.id) ? 'won' : ''}" style="--pc:${colour(p.id)}"><i>${i + 1}</i>${PB.avatar(p.id, 'sm')}
        <span><b>${esc(p.name)}</b>${r ? `<small>${r.right ? '✅' : '❌'} ${pickText} · wagered ${money(r.wager)}${r.delta ? ` · ${signed(r.delta)}` : ''}</small>` : ''}</span>
        <em class="${(g.scores[p.id] || 0) < 0 ? 'neg' : ''}">${money(g.scores[p.id] || 0)}</em></li>`;
    }).join('')}</ol>`;
  }

  function overScreen(s) {
    const g = s.game;
    const f = g.finalRound;
    const names = (g.winners || []).map((id) => esc(name(id))).join(' & ');
    return `<div class="turn jp-head jp-win">🏆 ${names || 'Nobody'} ${g.winners?.length === 1 && !isMe(s, g.winners[0]) ? 'wins' : 'win'}!<span>Bool Jeopardy champion${g.winners?.length === 1 ? '' : 's'}</span></div>
      ${f ? `<div class="jp-clue final"><div class="jp-clue-head"><span>🏁 Final · ${esc(f.cat)}</span><b></b></div><p class="jp-q">${esc(f.q)}</p></div>
        ${options(s, f.options, { answer: f.answer, mine: PB.passAndPlay ? null : f.myAnswer })}` : ''}
      <div class="card"><h2>Final standings</h2>${standings(s)}</div>
      ${PB.feed(4)}`;
  }


  // ---------- With a TV: the phone is a controller ----------
  // The TV has the board, the clue and the scores. A phone only has what its player does: tick
  // categories, pick a clue, BUZZ, answer, wager. Everything else is a pointer to the
  // TV and how you're doing.

  const controller = (s) => s.tv && !PB.isTV && !PB.passAndPlay;

  // "👀 Look at the TV": what's going on, in a line, with whoever it's about.
  const lookUp = (id, text, sub = '') => `<div class="card jp-look" ${id ? `style="--pc:${colour(id)}"` : ''}>
    <small>📺 On the TV</small>
    <b>${id ? PB.avatar(id, 'lg') : ''}${text}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

  // You, at the bottom: your $ and where that puts you.
  function meBar(s) {
    const g = s.game;
    const rank = g.order.slice().sort((a, b) => (g.scores[b] || 0) - (g.scores[a] || 0)).indexOf(s.me) + 1;
    return `<div class="jp-me" style="--pc:${colour(s.me)}">
      ${PB.avatar(s.me, 'sm')}${hardTag(s)}<b class="${(g.scores[s.me] || 0) < 0 ? 'neg' : ''}">${money(g.scores[s.me] || 0)}</b><small>${rank ? `#${rank} of ${g.order.length}` : ''}</small></div>`;
  }

  // The vote as a checklist.
  function ctlVote(s) {
    const g = s.game;
    const v = g.vote;
    const locked = v.lockedIn.includes(s.me);
    if (s.phase === 'voted') {
      const names = [...v.chosen.map((i) => esc(v.pool[i])), `${esc(v.house.emoji)} ${esc(v.house.name)}`];
      return `${lookUp(null, '🗳️ The votes are in', names.join(' · '))}${meBar(s)}`;
    }
    const waiting = s.players.filter((p) => p.connected && !v.lockedIn.includes(p.id)).map((p) => esc(realName(s, p.id)));
    return `${banner(`🗳️ Pick the categories ${hardTag(s)}`, `Up to ${g.maxPicks}: the top ${v.voted} make the board ${PB.timer()}`)}
      <div class="jp-checklist ${locked ? 'locked' : ''}">${v.pool.map((n, i) => {
        const on = v.mine.includes(i);
        return locked
          ? `<div class="jp-check ${on ? 'on' : ''}"><i>${on ? '✓' : ''}</i><span>${esc(n)}</span></div>`
          : `<button class="jp-check ${on ? 'on' : ''}" data-act="toggle" data-i="${i}"><i>${on ? '✓' : ''}</i><span>${esc(n)}</span></button>`;
      }).join('')}</div>
      ${houseLine(v)}
      ${locked
        ? `<p class="center muted">✓ Locked in${waiting.length ? ` · waiting on ${waiting.join(', ')}` : ''}</p>`
        : `<button class="jp-lock" data-act="lockIn">🔒 Lock in (${v.mine.length}/${g.maxPicks})</button>`}
      ${meBar(s)}`;
  }

  // The picker picks: each category, then its values left (no show board: that's on the TV).
  function ctlBoard(s) {
    const g = s.game;
    if (!g.left) return `${lookUp(null, '🏁 Board cleared', g.final ? 'The Final is next' : '')}${meBar(s)}`;
    if (g.pickerId !== s.me) return `${lookUp(g.pickerId, `${esc(name(g.pickerId))} is picking a clue`)}${meBar(s)}`;
    return `${PB.turn(g.pickerId, 'Pick a clue')}
      <div class="jp-picklist">${g.board.map((c, ci) => {
        const left = c.cells.map((x, r) => ({ ...x, r })).filter((x) => !x.used);
        if (!left.length) return '';
        return `<div class="jp-pickrow"><b>${c.emoji ? `${esc(c.emoji)} ` : ''}${esc(c.name)}</b>
          <div>${left.map((x) => `<button data-act="pick" data-c="${ci}" data-r="${x.r}">$${x.value}</button>`).join('')}</div></div>`;
      }).join('')}</div>
      ${meBar(s)}`;
  }

  function ctlDd(s) {
    const g = s.game;
    const k = g.clue;
    if (g.pickerId !== s.me) return `${lookUp(g.pickerId, `💥 ${esc(name(g.pickerId))} found the Daily Double`, `Wagering up to ${money(k.ddMax)}: only they answer this one`)}${meBar(s)}`;
    return `<div class="jp-dd"><b>DAILY<br>DOUBLE!</b><span>${esc(k.cat)} · $${k.value}</span></div>
      ${ddLine(s)}
      ${ddPicker(s)}
      ${meBar(s)}`;
  }

  // How the clue went for you, in a line (no reveal of the others' screens: the TV has that).
  function myResult(s) {
    const g = s.game;
    const k = g.clue;
    const r = k.results.find((x) => x.id === s.me);
    if (!r) return '';
    return `<div class="jp-mine ${r.right ? 'ok' : 'bad'}">${r.right ? '✅ You got it' : r.timeout ? '⏱ Out of time' : '❌ You missed'}
      <b>${r.delta ? signed(r.delta) : ''}</b></div>`;
  }

  function ctlClue(s) {
    const g = s.game;
    const k = g.clue;
    // The clue itself, on every phone too (not only the TV), so nobody has to look up to read it.
    const head = `<p class="jp-ctl-head"><span>${esc(k.cat)}</span><b>${k.dd ? `Daily Double${k.wager ? ` · ${money(k.wager)}` : ''}` : `$${k.value}`}</b></p>${k.q ? `<p class="jp-ctl-q">${esc(k.q)}</p>` : ''}`;
    const me = colour(s.me);
    const ink = PB.inkOn(PB.look(s.me).color);
    if (g.stage === 'answer' && k.buzzerId === s.me) {
      return `${head}
        <div class="jp-in mine" style="--pc:${me}">🔔 You’re in! Pick one ${PB.timer()}</div>
        ${options(s, k.options, { act: 'answer', wrong: k.wrong })}
        ${meBar(s)}`;
    }
    let main;
    if (k.dd) main = lookUp(g.pickerId, `💥 ${esc(name(g.pickerId))} is answering alone`, PB.timer());
    else if (g.stage === 'read') main = '<button class="jp-buzz giant wait" disabled>Get ready…</button>';
    else if (g.stage === 'answer') main = lookUp(k.buzzerId, `${esc(name(k.buzzerId))} is answering…`, PB.timer());
    else if (k.locked.includes(s.me)) main = `<div class="jp-buzz giant out">🔒<span>You’re out of this one</span></div>`;
    else main = `<button class="jp-buzz giant live" data-act="buzz" style="--pc:${me};--pc-ink:${ink}">BUZZ!</button>`;
    return `${head}${main}${myResult(s)}${meBar(s)}`;
  }

  function ctlReveal(s) {
    const g = s.game;
    const k = g.clue;
    const right = k.results.find((x) => x.right);
    const title = right ? `✅ ${esc(name(right.id))} got it` : k.results.length ? '❌ Nobody got it' : '⏱ Nobody buzzed in';
    return `${lookUp(right?.id, title, `It was <b>${esc(k.options[k.answer])}</b>`)}${myResult(s)}${meBar(s)}`;
  }

  function ctlFinal(s) {
    const g = s.game;
    const f = g.finalRound;
    const head = `<p class="jp-ctl-head"><span>🏁 The Final</span><b>${esc(f.cat)}</b></p>`;
    if (s.phase === 'finalWager') {
      if (f.myWager !== null) {
        const waiting = s.players.filter((p) => p.connected && !f.wagered.includes(p.id)).map((p) => esc(realName(s, p.id)));
        return `${head}${lookUp(null, `✓ You wagered ${money(f.myWager)}`, `Waiting on ${waiting.join(', ') || 'nobody'}… ${PB.timer()}`)}${meBar(s)}`;
      }
      return `${head}<p class="center">Wager in secret, before you see the clue: $0 to ${money(f.max)} ${PB.timer()}</p>${finalPicker(s)}${meBar(s)}`;
    }
    if (f.myWager !== null && f.myAnswer === null) {
      return `${head}${f.q ? `<p class="jp-ctl-q">${esc(f.q)}</p>` : ''}<p class="center">Pick your answer in secret ${PB.timer()}</p>${options(s, f.options, { act: 'finalAnswer' })}${meBar(s)}`;
    }
    const waiting = s.players.filter((p) => p.connected && f.wagered.includes(p.id) && !f.answered.includes(p.id)).map((p) => esc(realName(s, p.id)));
    return `${head}${lookUp(null, f.myAnswer !== null ? `✓ Locked in: ${esc(f.options[f.myAnswer])}` : 'The Final', `Waiting on ${waiting.join(', ') || 'nobody'}… ${PB.timer()}`)}${meBar(s)}`;
  }

  function ctlOver(s) {
    const g = s.game;
    const names = (g.winners || []).map((id) => esc(name(id))).join(' & ');
    const won = g.winners?.includes(s.me);
    const r = g.finalRound?.results?.find((x) => x.id === s.me);
    const final = r ? `<div class="jp-mine ${r.right ? 'ok' : 'bad'}">🏁 Final: ${r.right ? '✅ right' : '❌ wrong'} <b>${r.delta ? signed(r.delta) : '$0'}</b></div>` : '';
    return `<div class="turn jp-head jp-win">${won ? '🏆 You win!' : `🏆 ${names || 'Nobody'} win${g.winners?.length === 1 ? 's' : ''}`}<span>Bool Jeopardy</span></div>
      ${final}
      <div class="card"><h2>Final standings</h2>${standings(s)}</div>
      ${meBar(s)}`;
  }

  function controllerScreen(s) {
    switch (s.phase) {
      case 'vote': case 'voted': return ctlVote(s);
      case 'board': return ctlBoard(s);
      case 'ddWager': return ctlDd(s);
      case 'clue': return ctlClue(s);
      case 'reveal': return ctlReveal(s);
      case 'finalWager': case 'finalAnswer': return ctlFinal(s);
      case 'over': return ctlOver(s);
      default: return '';
    }
  }

  // ---------- TV ----------

  // Scores down the side.
  function tvSide(s) {
    const g = s.game;
    const rows = g.order.map((id) => s.players.find((p) => p.id === id)).filter(Boolean).sort((a, b) => (g.scores[b.id] || 0) - (g.scores[a.id] || 0));
    return `<div class="jp-side">${rows.map((p) => {
      const active = (s.phase === 'board' || s.phase === 'ddWager') && p.id === g.pickerId ? 'picker'
        : g.clue?.buzzerId === p.id && s.phase === 'clue' ? 'buzzer' : '';
      return `<div class="jp-podium ${active} ${p.connected ? '' : 'offline'}" style="--pc:${colour(p.id)}">
        ${PB.avatar(p.id, '')}<span>${esc(p.name)}</span><b class="${(g.scores[p.id] || 0) < 0 ? 'neg' : ''}">${money(g.scores[p.id] || 0)}</b>
      </div>`;
    }).join('')}</div>`;
  }

  function tvScreen(s) {
    const g = s.game;
    const turnFor = (id, text) => `<div class="turn jp-tv-turn" style="--pc:${colour(id)}">${PB.avatar(id, 'sm')} ${esc(name(id))} ${text}</div>`;
    let main = '';
    switch (s.phase) {
      case 'vote':
      case 'voted': {
        const v = g.vote;
        main = `<div class="jp-tv-title">${s.phase === 'vote' ? `🗳️ Vote for the categories on your phones ${g.relaxed ? '' : PB.timer()}` : '🗳️ The votes are in'} ${hardTag(s)}</div>
          ${voteGrid(s, { counts: true, result: s.phase === 'voted' })}
          ${houseLine(v)}
          ${s.phase === 'vote' ? `<p class="jp-tv-locked">${v.lockedIn.length ? `Locked in: ${v.lockedIn.map((id) => PB.avatar(id, 'sm')).join('')}` : `Up to ${g.maxPicks} picks each: the top ${v.voted} make the board`}</p>` : ''}`;
        break;
      }
      case 'board':
        main = `${g.left ? turnFor(g.pickerId, 'picks') : ''}
          ${board(s, { tv: true })}
          ${g.left ? `<p class="jp-tv-status">${PB.avatar(g.pickerId, 'sm')} ${esc(name(g.pickerId))} is picking a clue…</p>` : `<p class="jp-tv-status">🏁 Board cleared!</p>`}
          ${lastLine(s)}`;
        break;
      case 'ddWager':
        main = `${turnFor(g.pickerId, 'found the Daily Double!')}<div class="jp-dd tv"><b>DAILY<br>DOUBLE!</b><span>${esc(g.clue.cat)} · ${esc(name(g.pickerId))} is wagering $${g.clue.ddMin} to ${money(g.clue.ddMax)}…</span><small>Right wins the wager, wrong loses it.</small></div>`;
        break;
      case 'clue': {
        const k = g.clue;
        let status = '';
        if (g.stage === 'read') status = `<div class="jp-tv-status">${k.dd ? `💥 ${esc(name(g.pickerId))} answers this one alone, for ${money(k.wager)}` : 'Buzzers open in a moment…'}</div>`;
        else if (g.stage === 'open') status = `<div class="jp-tv-status live">🔔 BUZZERS OPEN ${PB.timer()}</div>`;
        else status = `<div class="jp-tv-status in" style="--pc:${colour(k.buzzerId)}">${PB.avatar(k.buzzerId, '')} ${esc(name(k.buzzerId))} is in! ${PB.timer()}</div>`;
        main = `${k.buzzerId ? turnFor(k.buzzerId, 'is answering') : ''}${clueCard(s, { big: true })}${status}
          ${options(s, k.options, { wrong: k.wrong })}
          ${results(s, k.results)}`;
        break;
      }
      case 'reveal': {
        const k = g.clue;
        const right = k.results.find((x) => x.right);
        main = `${clueCard(s, { big: true })}
          ${options(s, k.options, { answer: k.answer, wrong: k.wrong })}
          <div class="jp-tv-status ${right ? 'in' : ''}" ${right ? `style="--pc:${colour(right.id)}"` : ''}>${right ? `✅ ${esc(name(right.id))} got it! ${signed(right.delta)}` : k.results.length ? '❌ Nobody got it' : '⏱ Nobody buzzed in'}</div>
          ${results(s, k.results)}`;
        break;
      }
      case 'finalWager': {
        const f = g.finalRound;
        main = `<div class="jp-final-cat tv"><small>🏁 The Final · the category is</small><b>${esc(f.cat)}</b></div>
          <p class="jp-tv-status">Wager in secret on your phones ${g.relaxed ? '' : PB.timer()}</p>
          <p class="jp-tv-locked">${f.wagered.length ? `Wagered: ${f.wagered.map((id) => PB.avatar(id, 'sm')).join('')}` : ''}</p>`;
        break;
      }
      case 'finalAnswer': {
        const f = g.finalRound;
        main = `<div class="jp-clue big final"><div class="jp-clue-head"><span>🏁 Final · ${esc(f.cat)}</span><b></b></div><p class="jp-q">${esc(f.q)}</p></div>
          ${options(s, f.options)}
          <p class="jp-tv-status">Answer on your phones ${g.relaxed ? '' : PB.timer()}</p>
          <p class="jp-tv-locked">${f.answered.length ? `Answered: ${f.answered.map((id) => PB.avatar(id, 'sm')).join('')}` : ''}</p>`;
        break;
      }
      case 'over': {
        const f = g.finalRound;
        const names = (g.winners || []).map((id) => esc(name(id))).join(' & ');
        main = `<div class="jp-tv-title">🏆 ${names} win${g.winners?.length === 1 ? 's' : ''} Bool Jeopardy!</div>
          ${f ? `<div class="jp-clue final"><div class="jp-clue-head"><span>🏁 Final · ${esc(f.cat)}</span><b></b></div><p class="jp-q">${esc(f.q)}</p></div>${options(s, f.options, { answer: f.answer })}` : ''}
          ${standings(s)}`;
        break;
      }
      default:
    }
    return `<div class="jp-tv">${main}</div>${tvSide(s)}`;
  }

  // ---------- Register ----------

  PB.register('jeopardy', {
    reset() {
      dollars = null;
      dollarsFor = null;
    },
    // Sideways: the board or the clue on the left.
    stage: '.jp-board, .jp-clue, .jp-dd, .jp-final-cat, .jp-vote-grid, .jp-house, .jp-last',
    tv: tvScreen,
    tvTable: false,
    tvLeft: '.jp-side',
    sounds(prev, s) {
      const a = prev.game;
      const b = s.game;
      if (s.phase === 'voted' && prev.phase === 'vote') return ['card'];
      if (s.phase === 'ddWager' && prev.phase !== 'ddWager') return ['bell'];
      if (b.clueNo !== a.clueNo && s.phase === 'clue') return ['card'];
      if (s.phase === 'clue' && b.clue?.buzzerId && b.clue.buzzerId !== a.clue?.buzzerId) {
        // You won the buzz: your phone buzzes in your hand (on phones that can; not iPhones).
        if (b.clue.buzzerId === s.me && !PB.isTV) { try { navigator.vibrate?.([220, 80, 220]); } catch {} }
        return ['bell'];
      }
      if (s.phase === 'clue' && b.stage === 'open' && a.stage !== 'open') return ['turn'];
      if (s.phase === 'reveal' && prev.phase !== 'reveal' && b.clue?.results.some((x) => x.right)) return ['win'];
      if (s.phase === 'finalWager' && prev.phase !== 'finalWager') return ['bell'];
      return [];
    },
    render(s) {
      if (controller(s)) return controllerScreen(s);
      switch (s.phase) {
        case 'vote': case 'voted': return voteScreen(s);
        case 'board': return boardScreen(s);
        case 'ddWager': return ddScreen(s);
        case 'clue': return clueScreen(s);
        case 'reveal': return revealScreen(s);
        case 'finalWager': return finalWagerScreen(s);
        case 'finalAnswer': return finalAnswerScreen(s);
        case 'over': return overScreen(s);
        default: return '';
      }
    },
    afterRender(s) {
      // Building a wager stays on this phone until it's sent.
      document.querySelectorAll('[data-jp]').forEach((b) => {
        b.onclick = () => {
          // In hundreds (a Daily Double's $5 goes up to $100 first).
          if (b.dataset.jp === 'step') {
            const up = Number(b.dataset.step) > 0;
            const to = up ? (dollars < 100 ? 100 : dollars + 100) : dollars - 100;
            dollars = Math.min(limits.hi, Math.max(limits.lo, to));
          } else if (b.dataset.jp === 'set') dollars = Number(b.dataset.to);
          PB.rerender();
        };
      });
    },
  });
})();
