// Screens for Naughty or Nice. Server logic: games/naughtyOrNice.js
//
// Everything sits on a parchment scroll, Santa's list: cream paper, red and green ink, a wax seal.
// It brings its own colours, so it reads the same in any venue; in the Christmas room it picks up
// the room's handwriting font and a sprig of holly.
(() => {
  const { esc, name } = PB;

  // ---------- Styles (kept with the game, so it needs nothing in the shared stylesheets) ----------

  if (!document.getElementById('nn-style')) {
    const style = document.createElement('style');
    style.id = 'nn-style';
    style.textContent = `
.nn-scroll { --ink: #3b2414; --paper: #f6e7c4; --paper-2: #ead3a2; --red: #b3261e; --green: #1f6b3a; position: relative; color: var(--ink);
  background: radial-gradient(ellipse at 30% 20%, rgba(255,255,255,0.45), transparent 60%), radial-gradient(ellipse at 80% 90%, rgba(150,100,40,0.18), transparent 55%), linear-gradient(var(--paper), var(--paper-2));
  border-radius: 6px; padding: 26px 18px 20px; margin: 14px 4px; box-shadow: 0 6px 22px rgba(0,0,0,0.35), inset 0 0 30px rgba(120,70,20,0.25); font-family: Georgia, 'Times New Roman', serif; }
.nn-scroll::before, .nn-scroll::after { content: ''; position: absolute; left: -8px; right: -8px; height: 16px; border-radius: 8px;
  background: linear-gradient(#d9bb80, #b48a4a 55%, #8c6430); box-shadow: 0 2px 5px rgba(0,0,0,0.35); }
.nn-scroll::before { top: -8px; }
.nn-scroll::after { bottom: -8px; }
.nn-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.85rem; text-transform: uppercase; letter-spacing: 0.08em; color: #7a5a3a; }
.nn-title { font-size: 1.5rem; text-align: center; color: var(--red); margin: 2px 0 4px; font-weight: 700; letter-spacing: 0.02em; }
.nn-tag { display: inline-block; padding: 2px 10px; border-radius: 999px; font-weight: 700; color: #fff; background: var(--red); letter-spacing: 0.06em; }
.nn-tag.nice { background: var(--green); }
.nn-scroll.nice .nn-title { color: var(--green); }
.nn-prompt { font-size: 1.55rem; line-height: 1.25; text-align: center; font-weight: 700; margin: 10px 0 6px; font-style: italic; }
.nn-rule { border: 0; border-top: 2px dashed rgba(90,60,30,0.35); margin: 12px 0; }
.nn-note { text-align: center; color: #7a5a3a; font-size: 0.95rem; margin: 6px 0; }
.nn-note .timer { color: var(--ink); font-weight: 700; }
.nn-seal { position: absolute; right: 12px; bottom: -6px; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-size: 22px;
  background: radial-gradient(circle at 35% 30%, #e0544a, #9c1a14 70%); box-shadow: 0 2px 6px rgba(0,0,0,0.4), inset 0 0 0 4px rgba(0,0,0,0.12); transform: rotate(-12deg); }
.nn-holly { display: none; position: absolute; left: 10px; top: 6px; font-size: 22px; transform: rotate(-18deg); }
html[data-room^="christmas"] .nn-holly { display: block; }
html[data-room^="christmas"] .nn-head { padding-left: 22px; }
html[data-room^="christmas"] .nn-title, html[data-room^="christmas"] .nn-stamp b, html[data-room^="christmas"] .nn-crown b { font-family: "Mountains of Christmas", Georgia, serif; font-weight: 700; }
html[data-room^="christmas"] .nn-title { font-size: 1.9rem; }
.nn-votes { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.nn-votes li { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-bottom: 1px dotted rgba(90,60,30,0.3); font-size: 1.05rem;
  animation: nn-in 0.45s ease-out both; }
.nn-votes li .av { flex: none; }
.nn-votes li .nn-arrow { color: #9a7a5a; }
.nn-votes li b { font-weight: 700; }
.nn-votes li.win b.nn-to { color: var(--red); }
.nn-scroll.nice .nn-votes li.win b.nn-to { color: var(--green); }
.nn-drum { text-align: center; font-style: italic; color: #7a5a3a; animation: nn-drum 0.25s ease-in-out infinite alternate, nn-out 0.3s ease-in both; }
.nn-stamp { text-align: center; margin: 12px auto 2px; padding: 8px 14px; border: 4px double var(--red); color: var(--red); border-radius: 10px; max-width: 92%;
  transform: rotate(-3deg); animation: nn-stamp 0.5s cubic-bezier(.2,1.6,.4,1) both; background: rgba(255,255,255,0.25); }
.nn-stamp b { display: block; font-size: 1.6rem; text-transform: uppercase; letter-spacing: 0.06em; }
.nn-stamp span { display: block; font-size: 1.05rem; color: var(--ink); }
.nn-stamp.nice { border-color: var(--green); color: var(--green); transform: rotate(2deg); }
.nn-stamp.none { border-color: #9a7a5a; color: #7a5a3a; }
.nn-after { animation: nn-in 0.4s ease-out both; }
.nn-pick .vote-grid button.selected { border-color: #e0544a; }
.nn-list { list-style: none; margin: 6px 0; padding: 0; }
.nn-list li { display: grid; grid-template-columns: auto 1fr auto auto auto; align-items: center; gap: 8px; padding: 6px 4px; border-bottom: 1px dotted rgba(90,60,30,0.35);
  animation: nn-in 0.45s ease-out both; }
.nn-list li .nn-name { font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nn-list li .nn-n { font-variant-numeric: tabular-nums; min-width: 2.6em; text-align: right; }
.nn-list li .nn-n.naughty { color: var(--red); font-weight: 700; }
.nn-list li .nn-n.nice { color: var(--green); font-weight: 700; }
.nn-list li .nn-n.sips { color: #7a5a3a; font-size: 0.85em; min-width: 3.2em; }
.nn-list li.top { background: rgba(179,38,30,0.09); }
.nn-list .nn-cols { animation: none; border-bottom: 2px solid rgba(90,60,30,0.4); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.06em; color: #7a5a3a; }
.nn-crowns { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 10px 0 4px; }
.nn-crown { text-align: center; padding: 10px 6px; border-radius: 10px; border: 3px solid var(--red); background: rgba(255,255,255,0.3); animation: nn-stamp 0.5s cubic-bezier(.2,1.6,.4,1) both; }
.nn-crown.nice { border-color: var(--green); }
.nn-crown small { display: block; text-transform: uppercase; letter-spacing: 0.08em; font-size: 0.7rem; color: #7a5a3a; }
.nn-crown b { display: block; font-size: 1.25rem; color: var(--red); margin-top: 2px; }
.nn-crown.nice b { color: var(--green); }
.nn-unroll { transform-origin: top; animation: nn-unroll 0.9s ease-out both; }
.nn-check { color: var(--text); }
.nn-check h2 { margin: 0 0 6px; }
.nn-check ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.nn-check li { display: flex; align-items: center; gap: 8px; font-size: 1.05rem; }
.nn-check li .nn-nm { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nn-box { flex: none; width: 1.3em; height: 1.3em; border: 2px solid currentColor; border-radius: 4px; display: grid; place-items: center; font-weight: 900; opacity: 0.6; }
.nn-check li.done .nn-box { opacity: 1; background: #1f6b3a; border-color: #1f6b3a; color: #fff; }
.nn-verdicts li { align-items: flex-start; }
.nn-verdicts li .nn-nm { white-space: normal; display: flex; flex-direction: column; }
.nn-verdicts li small { color: var(--muted); font-size: 0.78rem; line-height: 1.2; }
.nn-verdicts li b { font-size: 0.95rem; }
.nn-check li em { font-style: normal; font-size: 0.9rem; color: var(--muted); white-space: nowrap; }
.nn-was, .nn-now { display: inline-block; overflow: hidden; vertical-align: bottom; max-width: 3em; }
.nn-was { animation: nn-gone 0.01s linear both; }
.nn-now { animation: nn-pop 0.5s ease-out both; color: var(--accent); font-weight: 800; }
@keyframes nn-gone { to { max-width: 0; } }
@keyframes nn-pop { 0% { max-width: 0; opacity: 0; } 1% { max-width: 3em; opacity: 0; transform: scale(2.4); } 100% { max-width: 3em; opacity: 1; transform: none; } }
@keyframes nn-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes nn-out { to { opacity: 0; height: 0; margin: 0; } }
@keyframes nn-drum { from { transform: translateX(-2px); } to { transform: translateX(2px); } }
@keyframes nn-stamp { from { opacity: 0; transform: scale(2.2) rotate(-12deg); } to { opacity: 1; } }
@keyframes nn-unroll { from { transform: scaleY(0.05); opacity: 0.4; } to { transform: none; opacity: 1; } }
#tv-center .nn-scroll { margin: 14px 6px; }
#tv-center .nn-prompt { font-size: 1.9rem; }
@media (prefers-reduced-motion: reduce) { .nn-votes li, .nn-stamp, .nn-crown, .nn-list li, .nn-unroll, .nn-after { animation-duration: 0.01s !important; } .nn-drum { animation: nn-out 0.01s both; } }
`;
    document.head.appendChild(style);
  }

  // ---------- The drumroll ----------
  // A reveal reads the votes out one at a time, then stamps the verdict. Screens are redrawn all
  // the time (someone handing out, the TV catching up), so the animations run on the server's clock
  // from when the reveal began (result.at): a redraw, or a TV that joins late, carries on where the
  // room is instead of starting again.
  const elapsed = (r) => (r?.at ? Math.max(0, (PB.now() - r.at) / 1000) : 99);
  // The pacing comes with the result (games/naughtyOrNice.js: the verdict lands on the server then).
  const T = (r) => r?.timing || { drum: 1.4, step: 0.9, verdict: 1.9 };
  const delay = (at, el) => `animation-delay:${(at - el).toFixed(2)}s`;

  const who = (id) => (id === PB.state.me && !PB.passAndPlay ? 'you' : esc(name(id)));
  const Who = (id) => (id === PB.state.me && !PB.passAndPlay ? 'You' : esc(name(id)));
  const names = (ids) => ids.map((id) => esc(name(id))).join(' & ');
  const here = (s) => s.players.filter((p) => p.connected);

  function head(s) {
    const g = s.game;
    return `<div class="nn-head"><span>Round ${g.round} of ${g.rounds}</span><span class="nn-tag ${g.kind}">${g.kind === 'nice' ? '😇 Nice' : '😈 Naughty'}</span></div>
      <div class="nn-title">${g.kind === 'nice' ? 'Who’s on the Nice list?' : 'Who’s been naughty?'}</div>`;
  }

  function promptScroll(s, inner = '') {
    const g = s.game;
    return `<div class="nn-scroll ${g.kind}"><span class="nn-holly">🌿</span>${head(s)}
      <div class="nn-prompt">“${esc(g.prompt)}”</div>${inner}<span class="nn-seal">${g.kind === 'nice' ? '😇' : '🎅'}</span></div>`;
  }

  // The votes, read out one by one, and the verdict.
  function revealBody(s) {
    const g = s.game;
    const r = g.result;
    const el = elapsed(r);
    const { drum, step, verdict: at } = T(r);
    const rows = r.votes.map(([from, to], i) => `
      <li class="${r.winners.includes(to) ? 'win' : ''}" style="${delay(drum + i * step, el)}">${PB.avatar(from, 'sm')}<b>${esc(name(from))}</b><span class="nn-arrow">voted for</span>${PB.avatar(to, 'sm')}<b class="nn-to">${esc(name(to))}</b></li>`).join('');
    const nice = r.kind === 'nice';
    const verdict = !r.winners.length
      ? `<div class="nn-stamp none" style="${delay(at, el)}"><b>No votes</b><span>Santa’s none the wiser</span></div>`
      : `<div class="nn-stamp ${nice ? 'nice' : ''}" style="${delay(at, el)}"><b>${nice ? '😇 Nice list' : '🎅 Naughty list'}</b>
          <span>${names(r.winners)} · ${PB.plural(r.top, 'vote')}${r.winners.length > 1 ? ' each (tie)' : ''}</span>
          <span><b style="display:inline;font-size:1.1em">${nice ? `${r.winners.length > 1 ? 'each hand' : 'hands'} out ${PB.plural(r.sips, 'sip')}` : `${r.winners.length > 1 ? 'all drink' : 'drinks'} ${PB.plural(r.sips, 'sip')}`}</b></span></div>`;
    return `<hr class="nn-rule"><div class="nn-drum" style="animation-delay:0s, ${(drum - el).toFixed(2)}s">🥁 Drumroll please…</div>
      <ul class="nn-votes">${rows}</ul>${verdict}`;
  }

  const after = (s) => {
    const g = s.game;
    return delay(T(g.result).verdict + 0.4, elapsed(g.result));
  };

  // ---------- Phone screens ----------

  function voteScreen(s) {
    const g = s.game;
    const voted = g.voted.length;
    const all = here(s).length;
    const waiting = here(s).filter((p) => !g.voted.includes(p.id)).map((p) => who(p.id));
    const exclude = s.players.filter((p) => p.id === s.me || !p.connected).map((p) => p.id);
    return `
      <div class="turn">${g.kind === 'nice' ? '😇' : '🎅'} Round ${g.round} of ${g.rounds}<span>${g.canVote ? (g.myVote ? `You voted for ${esc(name(g.myVote))}. Tap someone else to change.` : 'Vote in secret: who fits it best?') : 'Everyone’s voting…'} ${PB.timer()}</span></div>
      ${promptScroll(s, `<p class="nn-note">${g.kind === 'nice' ? 'Most votes hands out a sip per vote' : 'Most votes drinks a sip per vote'}${g.cap ? ` (${g.cap} at most)` : ''}</p>`)}
      ${g.canVote ? `<div class="nn-pick">${PB.playerPicker('vote', { exclude, selected: g.myVote })}</div>` : ''}
      <p class="center muted">${voted} / ${all} voted${waiting.length ? ` · waiting on ${waiting.join(', ')}` : ''}</p>
      ${s.isHost && !PB.passAndPlay ? '<button class="link" data-act="revealNow" data-confirm="Reveal without the stragglers’ votes?">Reveal now</button>' : ''}
      ${PB.feed(3)}`;
  }

  function revealScreen(s) {
    const g = s.game;
    const owed = Object.entries(g.payout).filter(([id, p]) => !p.done && s.players.find((x) => x.id === id)?.connected).map(([id]) => id);
    let below = '';
    if (owed.includes(s.me)) {
      below = PB.giveSips(s, { from: s.me, sips: g.payout[s.me].total, key: `nn:${g.round}:${s.me}`, title: '😇 Nice list!' });
    } else if (owed.length) {
      below = PB.giveWait(s, owed, owed.length === 1 ? g.payout[owed[0]].total : 0, '😇 Nice list');
    } else {
      below = s.isHost
        ? `<button data-act="next">${g.round < g.rounds ? 'Next prompt' : '📜 The Naughty list'}</button>`
        : `<p class="center muted">${esc(name(s.hostId))} moves on…</p>`;
    }
    return `
      <div class="turn">${g.kind === 'nice' ? '😇' : '🎅'} Round ${g.round} of ${g.rounds}<span>The votes are in</span></div>
      ${promptScroll(s, revealBody(s))}
      <div class="nn-after" style="${after(s)}">${below}</div>
      ${PB.feed(3)}`;
  }

  // The final list: everyone's tally, the Naughtiest and the Nicest.
  function finalScroll(s) {
    const f = s.game.final;
    const rows = f.rows.map((r, i) => `
      <li class="${f.naughtiest.includes(r.id) ? 'top' : ''}" style="animation-delay:${(0.9 + i * 0.25).toFixed(2)}s">${PB.avatar(r.id, 'sm')}<span class="nn-name">${esc(name(r.id))}</span>
        <span class="nn-n naughty">${r.naughty}</span><span class="nn-n nice">${r.nice}</span><span class="nn-n sips">${r.drank}🍺</span></li>`).join('');
    const crownAt = (0.9 + f.rows.length * 0.25 + 0.3).toFixed(2);
    return `<div class="nn-scroll nn-unroll"><span class="nn-holly">🌿</span>
      <div class="nn-head"><span>${PB.plural(s.game.rounds, 'prompt')}</span><span>Checked twice ✓✓</span></div>
      <div class="nn-title">📜 The Naughty List</div>
      <ul class="nn-list"><li class="nn-cols"><span></span><span>Name</span><span class="nn-n">😈</span><span class="nn-n">😇</span><span class="nn-n">Sips</span></li>${rows}</ul>
      <div class="nn-crowns">
        <div class="nn-crown" style="animation-delay:${crownAt}s"><small>Naughtiest of the night</small><b>🎅 ${f.naughtiest.length ? names(f.naughtiest) : 'Nobody!'}</b></div>
        <div class="nn-crown nice" style="animation-delay:${crownAt}s"><small>Nicest of the night${f.niceBy === 'fewest' ? ' (fewest naughty votes)' : ''}</small><b>😇 ${f.nicest.length ? names(f.nicest) : 'Nobody'}</b></div>
      </div>
      <span class="nn-seal">🎅</span></div>`;
  }

  function overScreen(s) {
    const f = s.game.final;
    return `
      <div class="turn">📜 The Naughty list<span>${f.naughtiest.length ? `${names(f.naughtiest)} ${f.naughtiest.length > 1 ? 'are' : 'is'} the Naughtiest of the night` : 'A very good year'}</span></div>
      ${finalScroll(s)}
      ${s.isHost ? '<button data-act="playAgain">Play again</button>' : ''}
      ${PB.feed(4)}`;
  }

  // ---------- TV ----------

  // Santa's checklist down the left: who's voted (ticked off), or everyone's tally at the end.
  function checklist(s) {
    const g = s.game;
    if (s.phase === 'vote') {
      return `<div class="card nn-check"><h2>✍️ Santa’s checklist</h2><ul>${here(s).map((p) => `
        <li class="${g.voted.includes(p.id) ? 'done' : ''}"><span class="nn-box">${g.voted.includes(p.id) ? '✓' : ''}</span>${PB.avatar(p.id, 'sm')}<span class="nn-nm">${esc(p.name)}</span></li>`).join('')}</ul></div>`;
    }
    // At the end: each prompt and who it went to.
    if (s.phase === 'over') {
      return `<div class="card nn-check nn-verdicts"><h2>📜 Tonight’s verdicts</h2><ul>${g.history.map((h) => `
        <li><span class="nn-k">${h.kind === 'nice' ? '😇' : '😈'}</span><span class="nn-nm"><small>${esc(h.prompt.replace(/^Most likely to /, '…'))}</small><b>${h.winners.length ? names(h.winners) : '—'}</b></span></li>`).join('')}</ul></div>`;
    }
    // So far this game. While a round is revealed its votes only join the tally as the verdict
    // is stamped (the old count fades out, the new one in), so the list doesn't give it away.
    const r = s.phase === 'reveal' ? g.result : null;
    const at = r && delay(T(r).verdict, elapsed(r));
    const count = (kind, id) => {
      const now = g.tally[kind][id] || 0;
      const before = now - (r && r.kind === kind ? r.counts[id] || 0 : 0);
      return before === now ? `${now}` : `<span class="nn-was" style="${at}">${before}</span><span class="nn-now" style="${at}">${now}</span>`;
    };
    const rows = s.players.slice().sort((a, b) => (g.tally.naughty[b.id] || 0) - (g.tally.naughty[a.id] || 0) || (g.tally.nice[a.id] || 0) - (g.tally.nice[b.id] || 0));
    return `<div class="card nn-check"><h2>📜 So far</h2><ul>${rows.map((p) => `
      <li>${PB.avatar(p.id, 'sm')}<span class="nn-nm">${esc(p.name)}</span><em>😈 ${count('naughty', p.id)} · 😇 ${count('nice', p.id)}</em></li>`).join('')}</ul></div>`;
  }

  function tvScreen(s) {
    const g = s.game;
    if (s.phase === 'vote') {
      return `${checklist(s)}${promptScroll(s, `<hr class="nn-rule"><p class="nn-note">📱 Vote in secret on your phones · ${PB.timer()}</p>
        <p class="nn-note">${g.kind === 'nice' ? 'Most votes hands out a sip per vote' : 'Most votes drinks a sip per vote'} · ${g.voted.length} / ${here(s).length} voted</p>`)}`;
    }
    if (s.phase === 'reveal') {
      const owed = Object.entries(g.payout).filter(([id, p]) => !p.done && s.players.find((x) => x.id === id)?.connected).map(([id]) => id);
      return `${checklist(s)}${promptScroll(s, `${revealBody(s)}${owed.length
        ? `<p class="nn-note nn-after" style="${after(s)}">😇 Waiting for ${names(owed)} to hand out… ${PB.timer()}</p>` : ''}`)}`;
    }
    if (s.phase === 'over') return `${checklist(s)}${finalScroll(s)}`;
    return undefined;
  }

  // ---------- Sounds: a rattle for the drumroll, a flick per vote read out, a bell for the verdict ----------

  function drumroll(s) {
    const r = s.game.result;
    const { drum, step, verdict } = T(r);
    const play = (name, at) => setTimeout(() => window.Prefs?.play(name), at * 1000);
    for (let t = 0; t < drum - 0.2; t += 0.35) play('dice', t);
    for (let i = 0; i < (r?.votes.length || 0); i++) play('card', drum + i * step);
    play('bell', verdict);
  }

  PB.register('naughtyOrNice', {
    stage: '.nn-scroll',
    tvTable: false,
    tvLeft: '.nn-check',
    tv: tvScreen,
    sounds(prev, s) {
      if (s.phase === 'reveal' && prev.phase !== 'reveal') { drumroll(s); return []; }
      if (s.phase === 'vote' && prev.phase !== 'vote') return ['turn'];
      return [];
    },
    render(s) {
      if (s.phase === 'vote') return voteScreen(s);
      if (s.phase === 'reveal') return revealScreen(s);
      if (s.phase === 'over') return overScreen(s);
      return '';
    },
  });
})();
