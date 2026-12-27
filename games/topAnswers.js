// Top Answers: our own survey game. Two teams guess the most popular answers to a survey question
// ("Name something people bring to a Christmas party"), typed in on their phones.
//
// Teams: everyone's dealt into two (lib/teams.js), the host can move people about, then starts.
//
// Each round is one question with 4 to 8 hidden answers, each worth its share of the 100 people
// "surveyed" (lib/topAnswersQuestions.js: our best guess, not real poll data). The board is on the
// TV and every phone.
//
//   Face-off: one player from each team (taking turns through each team) at the buzzers. The first
//   to buzz types an answer. The #1 answer wins control outright; otherwise the other player
//   answers too and the higher-ranked answer wins control. Neither on the board: the buzzers open
//   once more, then the team that buzzed first gets control. (Pass and play has no buzzer race:
//   the two answer in turn, the team going first alternating each round.) Every answer found goes
//   on the board and into the round's pot.
//   Play or pass: the team in control plays the board or hands it over (10 s; Play if nobody picks).
//   Playing the board: the team's players take turns typing guesses, 15 s each. A right answer
//   flips its slot and adds its share to the pot; a wrong one, a repeat or no answer is a strike.
//   Clearing the board wins the pot. Three strikes: the other team gets one steal (20 s to talk it
//   over, then one of them types): on the board, they take the whole pot; otherwise the team in
//   control keeps it. Then the rest of the board is revealed, half a second an answer.
//   The last round can be worth double (an option).
//
// The Lightning Round (an option, on by default; not in a Quick game): two players from the team
// in front answer five quick questions each against the clock (20 s for the first, 25 s for the
// second), one at a time, typed on their phone. Points are the shares of their answers; the
// second can't give the same answer as the first ("try again"). 200 or more between them: +100.
//
// The host can overrule the matcher for a few seconds after each typed answer: "Accept it" (and
// pick which slot it counts as) or "Reject it". Play doesn't wait for them.
//
// Points only, in the (Not) Bool menu: nothing to drink. The team with the most points wins.
//
// Matching typed answers: lib/answerMatch.js. Writing a question on one line: lib/topAnswersParse.js.

const { shuffle, pick, steady } = require('../lib/random');
const { optionValues } = require('../lib/options');
const { isActive } = require('../lib/turns');
const teams = require('../lib/teams');
const { match, same } = require('../lib/answerMatch');
const { parseQuestion } = require('../lib/topAnswersParse');
const { QUESTIONS, DARK, houseFor, venueOf } = require('../lib/topAnswersQuestions');

const { TEAMS } = teams;

const READ_MS = 1500; // the question on screen before the buzzers open
const BUZZ_MS = 8 * 1000;
const FACE_MS = 12 * 1000; // a face-off answer
const DECIDE_MS = 10 * 1000; // play or pass
const GUESS_MS = 15 * 1000; // a guess on the board
const STEAL_MS = 20 * 1000;
const BEAT_MS = 1500; // between moments
const REVEAL_STEP_MS = 500; // each answer still hidden at the end of a round
const ROUND_END_MIN_MS = 4000; // the round's result stays up at least this long (the host's window)
const OVERRIDE_MS = 4000; // the host's window to accept or reject a typed answer
const LR_MS = [20 * 1000, 25 * 1000];
const LR_QUESTIONS = 5;
const LR_TARGET = 200; // Lightning Round points for the bonus
const LR_BONUS = 100;
const STRIKES = 3;
const MAX_TEXT = 60;

// ---------- Questions ----------

// The host's own (Customize): one question a line, answers after it (lib/topAnswersParse.js).
function customQuestions(lines = []) {
  return lines.map((line, i) => {
    const q = parseQuestion(line);
    return q && { id: `custom:${i}:${q.q}`, cat: 'custom', catName: 'House rules', emoji: '✏️', ...q };
  }).filter(Boolean);
}

// The questions a room has had tonight, by id (never twice in a night, while there are others).
const seenOf = (room) => (room.topAnswersSeen ||= []);

// A question from `pool` the room hasn't had tonight, its category spread: the category used least
// this game, never the same as the last one (if there's any other). Marks it seen.
function draw(room, pool, g) {
  const seen = seenOf(room);
  const taken = new Set([...seen, ...g.used]);
  let fresh = pool.filter((q) => !taken.has(q.id));
  // The host's own questions first, while there are any left.
  const mine = fresh.filter((q) => q.cat === 'custom');
  if (mine.length) fresh = mine;
  if (!fresh.length) fresh = pool.filter((q) => !g.used.includes(q.id)); // (a long night: they come round again)
  if (!fresh.length) fresh = pool;
  const cats = [...new Set(fresh.map((q) => q.cat))];
  const usedCount = (c) => g.cats.filter((x) => x === c).length;
  const notLast = cats.filter((c) => c !== g.cats[g.cats.length - 1]);
  const choices = notLast.length ? notLast : cats;
  const least = Math.min(...choices.map(usedCount));
  const cat = pick(choices.filter((c) => usedCount(c) === least));
  const q = pick(fresh.filter((x) => x.cat === cat));
  g.used.push(q.id);
  g.cats.push(q.cat);
  if (!seen.includes(q.id)) seen.push(q.id);
  return q;
}

// ---------- Teams and turns ----------

const teamOf = (g, id) => teams.teamOf(g, id);
const activeIn = (room, team) => room.game.teams[team].filter((id) => isActive(room, id));

// The next player along on a team (its players take turns), from the counter `key`.
function nextOn(room, team, key) {
  const g = room.game;
  const ids = activeIn(room, team);
  if (!ids.length) return null;
  const id = ids[g[key][team] % ids.length];
  g[key][team] += 1;
  return id;
}

// ---------- Matching ----------

const clean = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT);

// Which slot a typed answer is: { slot, how } (slot −1 for none).
function judge(g, text) {
  const m = match(text, g.q.answers, { question: g.q.q });
  return m ? { slot: m.index, how: m.how } : { slot: -1, how: null };
}

function flip(g, slot, by) {
  if (slot < 0 || g.flipped[slot]) return false;
  g.flipped[slot] = { team: by.team, id: by.id };
  g.pot += g.q.answers[slot].share;
  g.flips += 1;
  return true;
}
function unflip(g, slot) {
  if (slot < 0 || !g.flipped[slot]) return;
  g.flipped[slot] = null;
  g.pot -= g.q.answers[slot].share;
  g.flips += 1;
}
const allFlipped = (g) => g.flipped.every(Boolean);
const multiplier = (g) => (g.double && g.round === g.roundsTotal ? 2 : 1);

// Remembers the latest typed answer for the host's override (only the latest, for a few seconds).
function remember(room, entry) {
  const g = room.game;
  g.guessNo += 1;
  g.last = { n: g.guessNo, round: g.round, until: Date.now() + OVERRIDE_MS, done: false, ...entry };
  return g.last;
}

const label = (g, slot) => g.q.answers[slot].label;
// "“vino” = Wine (#1, 30)", or just "Wine (#1, 30)" when that's what they typed.
const hitText = (g, typed, slot) => {
  const a = g.q.answers[slot];
  return `${typed.toLowerCase() === a.label.toLowerCase() ? a.label : `“${typed}” = ${a.label}`} (#${slot + 1}, ${a.share})`;
};

// ---------- Rounds ----------

function startRound(room, ctx) {
  const g = room.game;
  g.round += 1;
  // The last round is the house round: one about the venue (unless the host's own are in play).
  const house = g.round === g.roundsTotal && !g.customOnly;
  g.q = draw(room, house ? houseFor(room.style) : g.pool, g);
  g.house = house;
  g.flipped = g.q.answers.map(() => null);
  g.pot = 0;
  g.strikes = 0;
  g.control = null;
  g.turnId = null;
  g.stealId = null;
  g.result = null;
  g.last = null;
  g.steal = null;
  // The face-off: the next player along on each team.
  const ids = [nextOn(room, 0, 'faceNext'), nextOn(room, 1, 'faceNext')];
  const first = g.round % 2 === 1 ? g.firstTeam : 1 - g.firstTeam; // (who answers first in pass and play)
  g.face = { ids, pass: 1, answers: [], buzzTeam: null, stage: 'read', answering: null, first, decider: null };
  g.phase = 'faceoff';
  ctx.log(room, `🎤 Round ${g.round}${multiplier(g) > 1 ? ' (double points!)' : ''}: ${g.q.q}`);
  arm(room, ctx);
}

// The timer for wherever the game is (also after a restart, or the host's override).
function arm(room, ctx) {
  const g = room.game;
  const f = g.face;
  switch (g.phase) {
    case 'faceoff':
      if (f.stage === 'read') return ctx.setTimer(room, READ_MS, () => openFace(room, ctx));
      if (f.stage === 'buzz') return ctx.setTimer(room, BUZZ_MS, () => noBuzz(room, ctx));
      if (f.stage === 'answer') {
        if (g.relaxed) return ctx.clearTimer(room);
        const id = f.answering;
        return ctx.setTimer(room, FACE_MS, () => faceAnswer(room, ctx, id, null));
      }
      return undefined;
    case 'decide':
      if (g.relaxed) return ctx.clearTimer(room);
      return ctx.setTimer(room, DECIDE_MS, () => decide(room, ctx, 'play'));
    case 'play': {
      if (g.relaxed) return ctx.clearTimer(room);
      const id = g.turnId;
      return ctx.setTimer(room, GUESS_MS, () => guess(room, ctx, id, null));
    }
    case 'steal': {
      if (g.relaxed) return ctx.clearTimer(room);
      const id = g.stealId;
      return ctx.setTimer(room, STEAL_MS, () => stealGuess(room, ctx, id, null));
    }
    case 'roundEnd': {
      const hidden = g.flipped.filter((x) => !x).length;
      return ctx.setTimer(room, Math.max(ROUND_END_MIN_MS, BEAT_MS + hidden * REVEAL_STEP_MS), () => nextRound(room, ctx));
    }
    case 'lightning':
      return armLightning(room, ctx);
    default:
      return ctx.clearTimer(room);
  }
}

// ---------- Face-off ----------

function openFace(room, ctx) {
  const g = room.game;
  const f = g.face;
  if (g.phase !== 'faceoff') return;
  // Pass and play: no race, the two answer in turn.
  if (g.relaxed) return setAnswering(room, ctx, f.ids[f.pass === 1 ? f.first : f.buzzTeam ?? f.first]);
  f.stage = 'buzz';
  f.answering = null;
  arm(room, ctx);
}

// Nobody buzzed: one of the two answers anyway.
function noBuzz(room, ctx) {
  const g = room.game;
  const f = g.face;
  if (g.phase !== 'faceoff' || f.stage !== 'buzz') return;
  const here = f.ids.filter((id) => isActive(room, id));
  if (!here.length) return controlTo(room, ctx, Math.random() < 0.5 ? 0 : 1);
  const id = pick(here);
  ctx.log(room, `⏱ Nobody buzzed: ${ctx.name(room, id)} answers`);
  if (f.pass === 1) f.buzzTeam = teamOf(g, id);
  setAnswering(room, ctx, id);
}

function setAnswering(room, ctx, id) {
  const g = room.game;
  g.face.stage = 'answer';
  g.face.answering = id;
  arm(room, ctx);
}

// A face-off answer (null: out of time, or they've gone).
function faceAnswer(room, ctx, id, text) {
  const g = room.game;
  const f = g.face;
  if (g.phase !== 'faceoff' || f.stage !== 'answer' || f.answering !== id) return;
  ctx.clearTimer(room);
  const team = teamOf(g, id);
  const typed = text === null ? null : clean(text);
  let { slot, how } = typed ? judge(g, typed) : { slot: -1, how: null };
  const repeat = slot >= 0 && !!g.flipped[slot];
  if (repeat) slot = -1;
  if (slot >= 0) flip(g, slot, { team, id });
  f.answers.push({ id, team, text: typed, slot, how, pass: f.pass, repeat });
  if (typed) remember(room, { kind: 'face', id, team, text: typed, slot, pass: f.pass });
  const who = ctx.name(room, id);
  if (slot >= 0) ctx.log(room, `✅ ${who}: ${hitText(g, typed, slot)}`);
  else if (typed) ctx.log(room, `❌ ${who}: “${typed}” ${repeat ? 'is already up' : 'isn’t on the board'}`);
  else ctx.log(room, `⏱ ${who} ran out of time`);
  f.answering = null;
  faceStep(room, ctx);
}

// After each face-off answer (or the host's override of one): who answers next, or who has control.
function faceStep(room, ctx) {
  const g = room.game;
  const f = g.face;
  g.phase = 'faceoff';
  const now = f.answers.filter((a) => a.pass === f.pass);
  const top = now.find((a) => a.slot === 0);
  if (top) return controlTo(room, ctx, top.team);
  if (now.length === 1) {
    const other = f.ids[1 - now[0].team];
    if (other && isActive(room, other)) return setAnswering(room, ctx, other);
    return controlTo(room, ctx, now[0].slot >= 0 ? now[0].team : 1 - now[0].team);
  }
  if (!now.length) {
    f.stage = 'read';
    return arm(room, ctx);
  }
  const hits = now.filter((a) => a.slot >= 0).sort((a, b) => a.slot - b.slot);
  if (hits.length) return controlTo(room, ctx, hits[0].team);
  if (f.pass === 1) {
    f.pass = 2;
    f.stage = 'read';
    ctx.log(room, '🔁 Neither is on the board: buzzers again');
    return arm(room, ctx);
  }
  // Both missed twice: the team that buzzed first (or answered first) takes it.
  const firstTeam = f.buzzTeam ?? f.first;
  return controlTo(room, ctx, firstTeam);
}

function controlTo(room, ctx, team) {
  const g = room.game;
  const f = g.face;
  if (allFlipped(g)) return endRound(room, ctx, team, 'clear');
  g.control = team;
  g.phase = 'decide';
  f.stage = null;
  f.answering = null;
  // Their face-off player decides (or anyone here on the team).
  const decider = [f.ids[team], ...activeIn(room, team)].find((id) => id && isActive(room, id));
  f.decider = decider || null;
  ctx.log(room, `🎯 Team ${TEAMS[team].name} wins the face-off`);
  if (!decider) return decide(room, ctx, 'play');
  arm(room, ctx);
}

function decide(room, ctx, choice) {
  const g = room.game;
  if (g.phase !== 'decide') return;
  ctx.clearTimer(room);
  if (choice === 'pass') {
    g.control = 1 - g.control;
    ctx.log(room, `👉 They pass: Team ${TEAMS[g.control].name} plays the board`);
  } else ctx.log(room, `▶️ Team ${TEAMS[g.control].name} plays the board`);
  g.last = null; // (the face-off's over: no more overrides there)
  g.phase = 'play';
  g.strikes = 0;
  startTurn(room, ctx);
}

// ---------- Playing the board ----------

function startTurn(room, ctx) {
  const g = room.game;
  if (!activeIn(room, g.control).length) {
    // Nobody left on the team in control: the others may steal.
    if (activeIn(room, 1 - g.control).length) return startSteal(room, ctx);
    return endRound(room, ctx, g.control, 'held');
  }
  g.phase = 'play';
  g.turnId = nextOn(room, g.control, 'next');
  arm(room, ctx);
}

// A guess on the board (null: out of time).
function guess(room, ctx, id, text) {
  const g = room.game;
  if (g.phase !== 'play' || g.turnId !== id) return;
  ctx.clearTimer(room);
  const typed = text === null ? null : clean(text);
  let { slot } = typed ? judge(g, typed) : { slot: -1 };
  const repeat = slot >= 0 && !!g.flipped[slot];
  if (repeat) slot = -1;
  const team = g.control;
  const who = ctx.name(room, id);
  g.lastGuess = { id, text: typed, slot, repeat, n: g.guessNo + 1 };
  if (typed) remember(room, { kind: 'play', id, team, text: typed, slot });
  else g.last = null;
  if (slot >= 0) {
    flip(g, slot, { team, id });
    ctx.log(room, `✅ ${who}: ${hitText(g, typed, slot)}`);
    if (allFlipped(g)) return endRound(room, ctx, team, 'clear');
    return startTurn(room, ctx);
  }
  ctx.log(room, typed ? `❌ ${who}: “${typed}” ${repeat ? 'is already up' : 'isn’t on the board'}` : `⏱ ${who} ran out of time`);
  strike(room, ctx);
}

function strike(room, ctx) {
  const g = room.game;
  g.strikes += 1;
  g.strikeNo = (g.strikeNo || 0) + 1;
  if (g.strikes >= STRIKES) return startSteal(room, ctx);
  startTurn(room, ctx);
}

function startSteal(room, ctx) {
  const g = room.game;
  const other = 1 - g.control;
  const id = nextOn(room, other, 'stealNext');
  if (!id) return endRound(room, ctx, g.control, 'held');
  g.phase = 'steal';
  g.stealId = id;
  g.turnId = null;
  g.steal = { cause: g.last?.n ?? null };
  ctx.log(room, `🚨 Three strikes! Team ${TEAMS[other].name} can steal: ${ctx.name(room, id)} answers for them`);
  arm(room, ctx);
}

function stealGuess(room, ctx, id, text) {
  const g = room.game;
  if (g.phase !== 'steal' || g.stealId !== id) return;
  ctx.clearTimer(room);
  const typed = text === null ? null : clean(text);
  let { slot } = typed ? judge(g, typed) : { slot: -1 };
  if (slot >= 0 && g.flipped[slot]) slot = -1;
  const team = 1 - g.control;
  if (typed) remember(room, { kind: 'steal', id, team, text: typed, slot });
  else g.last = null;
  g.steal.text = typed;
  g.steal.slot = slot;
  const who = ctx.name(room, id);
  if (slot >= 0) {
    flip(g, slot, { team, id });
    ctx.log(room, `🦹 ${who} steals it with “${typed}”: ${label(g, slot)}!`);
    return endRound(room, ctx, team, 'steal');
  }
  ctx.log(room, typed ? `🛡️ “${typed}” isn’t there: Team ${TEAMS[g.control].name} keeps the pot` : `⏱ No steal: Team ${TEAMS[g.control].name} keeps the pot`);
  endRound(room, ctx, g.control, 'held');
}

// The round's over: `team` takes the pot (times two in a double round).
function endRound(room, ctx, team, how) {
  const g = room.game;
  ctx.clearTimer(room);
  const mult = multiplier(g);
  const award = g.pot * mult;
  g.scores[team] += award;
  g.result = { team, how, pot: g.pot, mult, award, cause: g.last?.n ?? null, hidden: g.flipped.map((x) => !x) };
  g.history.push({ round: g.round, q: g.q.q, team, award });
  g.phase = 'roundEnd';
  g.turnId = null;
  ctx.log(room, `💰 Team ${TEAMS[team].name} ${how === 'clear' ? 'clears the board and wins' : how === 'steal' ? 'steals' : 'banks'} ${award} point${award === 1 ? '' : 's'}${mult > 1 ? ' (doubled)' : ''}`);
  arm(room, ctx);
}

function nextRound(room, ctx) {
  const g = room.game;
  if (g.phase !== 'roundEnd') return;
  g.last = null;
  if (g.round < g.roundsTotal) return startRound(room, ctx);
  if (g.lightningOn) return startLightning(room, ctx);
  finish(room, ctx);
}

// ---------- The host's override ----------

// Can the host still overrule the latest typed answer? (Within a few seconds, once, and only while
// what it decided can be undone.)
function canOverride(room) {
  const g = room.game;
  const l = g.last;
  if (!l || l.done || Date.now() > l.until || l.round !== g.round) return false;
  if (l.kind === 'face') {
    if (g.phase === 'decide') return l.pass === g.face.pass;
    if (g.phase !== 'faceoff') return false;
    return l.pass === g.face.pass || (l.pass === 1 && !g.face.answers.some((a) => a.pass === 2));
  }
  if (l.kind === 'play') {
    if (g.phase === 'play') return true;
    if (g.phase === 'steal') return g.steal?.cause === l.n;
    return g.phase === 'roundEnd' && g.result?.cause === l.n && g.result.how === 'clear';
  }
  if (l.kind === 'steal') return g.phase === 'roundEnd' && g.result?.cause === l.n;
  if (l.kind === 'lr') return g.phase === 'lightning';
  return false;
}

// Accept (slot ≥ 0: count it as that answer) or reject (slot −1) the latest typed answer.
function override(room, ctx, slot) {
  const g = room.game;
  const l = g.last;
  const wasHit = l.slot >= 0;
  if (slot >= 0 === wasHit) return; // nothing to change
  l.done = true;
  if (l.kind === 'lr') return overrideLightning(room, ctx, l, slot);
  if (slot >= 0 && g.flipped[slot]) return; // (already up: nothing to accept it as)
  ctx.log(room, slot >= 0 ? `🧑‍⚖️ The host accepts “${l.text}” as ${label(g, slot)}` : `🧑‍⚖️ The host rejects “${l.text}”`);

  if (l.kind === 'face') {
    const a = g.face.answers.find((x) => x.id === l.id && x.pass === l.pass && x.text === l.text);
    if (!a) return;
    if (slot >= 0) flip(g, slot, { team: l.team, id: l.id });
    else unflip(g, a.slot);
    a.slot = slot;
    l.slot = slot;
    ctx.clearTimer(room);
    if (g.face.pass === 2 && l.pass === 1) g.face.pass = 1;
    g.face.stage = null;
    return faceStep(room, ctx);
  }

  if (l.kind === 'play') {
    if (slot >= 0) {
      // A strike that wasn't.
      flip(g, slot, { team: l.team, id: l.id });
      l.slot = slot;
      g.strikes = Math.max(0, g.strikes - 1);
      if (allFlipped(g)) return endRound(room, ctx, g.control, 'clear');
      if (g.phase === 'steal') {
        g.stealId = null;
        g.steal = null;
        g.phase = 'play';
        return startTurn(room, ctx);
      }
      return undefined; // (play carries on: whoever's up keeps their clock)
    }
    // A match that wasn't: off the board, and a strike.
    if (g.phase === 'roundEnd') {
      g.scores[g.result.team] -= g.result.award;
      g.history.pop();
      g.result = null;
      g.phase = 'play';
    }
    unflip(g, l.slot);
    l.slot = -1;
    g.strikes += 1;
    g.strikeNo = (g.strikeNo || 0) + 1;
    if (g.strikes >= STRIKES) return startSteal(room, ctx);
    if (!g.turnId || !isActive(room, g.turnId)) return startTurn(room, ctx);
    return undefined;
  }

  if (l.kind === 'steal') {
    // The pot changes hands.
    const r = g.result;
    g.scores[r.team] -= r.award;
    if (slot >= 0) flip(g, slot, { team: l.team, id: l.id });
    else unflip(g, l.slot);
    l.slot = slot;
    g.steal.slot = slot;
    const team = slot >= 0 ? l.team : g.control;
    r.team = team;
    r.how = slot >= 0 ? 'steal' : 'held';
    r.pot = g.pot;
    r.award = g.pot * r.mult;
    r.hidden = g.flipped.map((x) => !x);
    g.scores[team] += r.award;
    g.history[g.history.length - 1] = { ...g.history[g.history.length - 1], team, award: r.award };
    ctx.log(room, `💰 So Team ${TEAMS[team].name} takes the ${r.award}`);
  }
  return undefined;
}

// ---------- Lightning Round ----------

function startLightning(room, ctx) {
  const g = room.game;
  // The team in front (a tie: either), and two of its players (one plays twice if it's all there is).
  const team = g.scores[0] === g.scores[1] ? (Math.random() < 0.5 ? 0 : 1) : g.scores[0] > g.scores[1] ? 0 : 1;
  const ids = activeIn(room, team);
  if (!ids.length) return finish(room, ctx);
  const a = nextOn(room, team, 'next');
  const b = ids.length > 1 ? nextOn(room, team, 'next') : a;
  const qs = Array.from({ length: LR_QUESTIONS }, () => draw(room, g.pool, g));
  g.phase = 'lightning';
  g.lr = {
    team,
    ids: [a, b === a && ids.length > 1 ? ids.find((x) => x !== a) : b],
    part: 0, // 0 or 1: whose go
    stage: 'intro', // intro → (ready →) play → between → (ready →) play → done
    qs,
    answers: [qs.map(() => null), qs.map(() => null)],
    idx: 0,
    dup: null,
    total: 0,
    bonus: 0,
    n: 0,
  };
  g.last = null;
  ctx.log(room, `⚡ The Lightning Round: Team ${TEAMS[team].name}, ${ctx.name(room, g.lr.ids[0])} then ${ctx.name(room, g.lr.ids[1])}`);
  arm(room, ctx);
}

function armLightning(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  if (lr.stage === 'intro') return ctx.setTimer(room, 3000, () => lrReady(room, ctx));
  if (lr.stage === 'ready') return ctx.clearTimer(room); // (pass and play: they start their own clock)
  if (lr.stage === 'play') {
    const left = lr.until ? Math.max(0, lr.until - Date.now()) : LR_MS[lr.part];
    return ctx.setTimer(room, left, () => endPart(room, ctx));
  }
  if (lr.stage === 'between') return ctx.setTimer(room, BEAT_MS + LR_QUESTIONS * REVEAL_STEP_MS, () => lrReady(room, ctx));
  if (lr.stage === 'done') return ctx.setTimer(room, BEAT_MS * 2 + LR_QUESTIONS * 2 * REVEAL_STEP_MS, () => finish(room, ctx));
  return undefined;
}

function lrReady(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  if (g.phase !== 'lightning' || (lr.stage !== 'intro' && lr.stage !== 'between')) return;
  if (lr.stage === 'between') lr.part = 1;
  lr.idx = 0;
  lr.dup = null;
  if (!isActive(room, lr.ids[lr.part])) {
    const other = activeIn(room, lr.team).find((id) => id !== lr.ids[1 - lr.part]) || activeIn(room, lr.team)[0];
    if (!other) return lrFinish(room, ctx);
    lr.ids[lr.part] = other;
  }
  if (g.relaxed) {
    lr.stage = 'ready';
    return arm(room, ctx);
  }
  lrGo(room, ctx);
}

function lrGo(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  lr.stage = 'play';
  lr.until = Date.now() + LR_MS[lr.part];
  arm(room, ctx);
}

function lrAnswer(room, ctx, text) {
  const g = room.game;
  const lr = g.lr;
  const typed = clean(text);
  if (!typed) return;
  const q = lr.qs[lr.idx];
  // The second player can't repeat the first's answer.
  const before = lr.part === 1 ? lr.answers[0][lr.idx] : null;
  if (before?.text && same(typed, before.text, q.answers, { question: q.q })) {
    lr.dup = { text: typed, n: (lr.dup?.n || 0) + 1 };
    return;
  }
  lr.dup = null;
  const m = match(typed, q.answers, { question: q.q });
  const slot = m ? m.index : -1;
  const points = slot >= 0 ? q.answers[slot].share : 0;
  lr.answers[lr.part][lr.idx] = { text: typed, slot, points };
  lr.n += 1;
  remember(room, { kind: 'lr', id: lr.ids[lr.part], team: lr.team, text: typed, slot, part: lr.part, idx: lr.idx });
  lrMove(room, ctx);
}

function lrSkip(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  lr.dup = null;
  lr.answers[lr.part][lr.idx] = { skipped: true };
  lr.n += 1;
  lrMove(room, ctx);
}

function lrMove(room, ctx) {
  const lr = room.game.lr;
  const list = lr.answers[lr.part];
  const open = list.map((a, i) => (!a || a.skipped ? i : -1)).filter((i) => i >= 0);
  // Done when everything's answered; skipped ones come round again (unless that's all there is
  // left and it's the one just skipped).
  const fresh = open.filter((i) => !list[i]);
  if (!open.length) return endPart(room, ctx);
  const after = (from) => {
    for (let k = 1; k <= list.length; k++) { const i = (from + k) % list.length; if (open.includes(i)) return i; }
    return -1;
  };
  if (!fresh.length && open.length === 1 && open[0] === lr.idx) return endPart(room, ctx);
  lr.idx = fresh.length ? fresh.find((i) => i > lr.idx) ?? fresh[0] : after(lr.idx);
}

function endPart(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  if (g.phase !== 'lightning' || lr.stage !== 'play') return;
  ctx.clearTimer(room);
  lr.until = null;
  lr.dup = null;
  const pts = lr.answers[lr.part].reduce((n, a) => n + (a?.points || 0), 0);
  ctx.log(room, `⚡ ${ctx.name(room, lr.ids[lr.part])} scores ${pts}`);
  if (lr.part === 0) {
    lr.stage = 'between';
    return arm(room, ctx);
  }
  lrFinish(room, ctx);
}

function lrTotal(lr) {
  return lr.answers.flat().reduce((n, a) => n + (a?.points || 0), 0);
}

function lrFinish(room, ctx) {
  const g = room.game;
  const lr = g.lr;
  lr.stage = 'done';
  lr.total = lrTotal(lr);
  lr.bonus = lr.total >= LR_TARGET ? LR_BONUS : 0;
  g.scores[lr.team] += lr.total + lr.bonus;
  lr.banked = lr.total + lr.bonus;
  ctx.log(room, `⚡ Lightning Round: ${lr.total} points${lr.bonus ? ` and the ${LR_BONUS} bonus!` : ''} for Team ${TEAMS[lr.team].name}`);
  arm(room, ctx);
}

function overrideLightning(room, ctx, l, slot) {
  const g = room.game;
  const lr = g.lr;
  const a = lr.answers[l.part][l.idx];
  if (!a) return;
  const q = lr.qs[l.idx];
  a.slot = slot;
  a.points = slot >= 0 ? q.answers[slot].share : 0;
  l.slot = slot;
  ctx.log(room, slot >= 0 ? `🧑‍⚖️ The host accepts “${l.text}” as ${q.answers[slot].label}` : `🧑‍⚖️ The host rejects “${l.text}”`);
  // Already banked: put it right.
  if (lr.stage === 'done') {
    g.scores[lr.team] -= lr.banked;
    lr.total = lrTotal(lr);
    lr.bonus = lr.total >= LR_TARGET ? LR_BONUS : 0;
    lr.banked = lr.total + lr.bonus;
    g.scores[lr.team] += lr.banked;
  }
}

// ---------- The end ----------

function finish(room, ctx) {
  const g = room.game;
  ctx.clearTimer(room);
  g.phase = 'over';
  g.last = null;
  const best = Math.max(...g.scores);
  g.winTeams = [0, 1].filter((t) => g.scores[t] === best);
  g.winners = g.winTeams.length === 1 ? g.teams[g.winTeams[0]].slice() : [];
  g.winnerId = g.winners.length === 1 ? g.winners[0] : null; // (for the night's recap)
  if (g.winTeams.length === 1) ctx.log(room, `🏆 Team ${TEAMS[g.winTeams[0]].name} wins Top Answers with ${best} points`);
  else ctx.log(room, `🤝 A tie on ${best} points!`);
  if (g.winTeams.length === 1 && best > 0 && g.winners[0]) ctx.highlight(room, 'topAnswersBest', g.winners[0], best, `📋 Team ${TEAMS[g.winTeams[0]].name} won Top Answers with ${best} points`);
}

// ---------- Bots ----------

// Plausible wrong answers a bot might type (none of them on a board about the same thing, often).
const DECOYS = ['Socks', 'A sandwich', 'Glitter', 'Spoons', 'Biscuits', 'My keys', 'Tea', 'A hat', 'Batteries', 'Shoes', 'Balloons', 'The cat', 'Candles', 'Cheese', 'A lamp', 'Umbrella'];

// What a bot types for a board: usually a top answer still hidden if it's good, often a decoy or a
// repeat if it isn't. Sometimes with a typo (the matcher copes).
function botText(g, me, skill, key, board = g.q, flipped = g.flipped) {
  const r = (part) => steady(g.seed, me, key, part);
  const open = board.answers.map((a, i) => i).filter((i) => !flipped?.[i]);
  const knows = r('knows') < 0.25 + skill * 0.7;
  if (!knows || !open.length) {
    const wrong = DECOYS.filter((d) => !match(d, board.answers, { question: board.q }));
    return wrong[Math.floor(r('decoy') * wrong.length)] || 'Nothing';
  }
  // Weighted to the top answers, more so with skill.
  const w = open.map((i) => board.answers[i].share ** (1 + 2 * skill));
  let x = r('which') * w.reduce((n, v) => n + v, 0);
  let i = open[open.length - 1];
  for (let k = 0; k < open.length; k++) { x -= w[k]; if (x <= 0) { i = open[k]; break; } }
  const a = board.answers[i];
  const aliases = a.aliases.filter((x) => !/drink|\bsip/i.test(x));
  const text = aliases.length && r('alias') < 0.3 ? aliases[Math.floor(r('aliasIdx') * aliases.length)] : a.label;
  // A typo now and then: a letter dropped from a long word.
  if (text.length >= 8 && r('typo') < 0.25) {
    const at = 2 + Math.floor(r('typoAt') * (text.length - 4));
    return text.slice(0, at) + text.slice(at + 1);
  }
  return text;
}

const typing = (skill) => 2000 + (1 - skill) * 3000 + Math.random() * 2000;

// ---------- Module ----------

module.exports = {
  id: 'topAnswers',
  name: 'Top Answers',
  description: 'Two teams, one survey: type the most popular answers, flip the board, steal the points.',
  rules: [
    'Face-off: first to buzz types an answer; the higher-ranked answer wins control.',
    'Play or pass, then your team takes turns typing guesses (15 s each).',
    'Right answers flip the board and fill the pot. Wrong ones are strikes.',
    'Three strikes: the other team gets one steal for the whole pot.',
    'Lightning Round: two players, five quick questions each. 200+ wins a bonus.',
  ],
  minPlayers: 2,
  order: 14.5, // next to Bool Jeopardy
  menu: 'notBool', // in the (Not) Bool Games menu: points only, nothing to drink
  bestWithTv: true,
  options: [
    { id: 'length', label: 'Game', default: 3, choices: [{ value: 2, label: '⚡ Quick (2 rounds)' }, { value: 3, label: '3 rounds' }, { value: 5, label: '5 rounds' }] },
    { id: 'lightning', label: 'Lightning Round', showIf: { length: [3, 5] }, default: true, choices: [{ value: true, label: 'On' }, { value: false, label: 'Off' }] },
    { id: 'double', label: 'Last round', default: true, choices: [{ value: true, label: 'Double points' }, { value: false, label: 'Normal' }] },
    { id: 'dark', label: 'Questions', default: false, choices: [{ value: false, label: 'Family' }, { value: true, label: '🌙 After dark' }] },
  ],
  custom: [
    {
      id: 'questions',
      kind: 'list',
      label: 'Your survey questions',
      hint: 'One a line: the question, a colon, then answers split by ; with an optional =share and |aliases. e.g. Name something at a Christmas party: Christmas tree=30|tree|xmas tree; Wine=25; Crackers',
      maxItems: 100,
      maxLen: 400,
    },
  ],

  start(room, ctx, options = {}) {
    const o = optionValues(module.exports.options, options);
    const here = ctx.connectedPlayers(room).map((p) => p.id);
    const own = customQuestions(options.custom?.questions || []);
    const pool = [...QUESTIONS, ...(o.dark ? DARK : []), ...own];
    Object.assign(room.game, {
      roundsTotal: o.length,
      lightningOn: o.length > 2 && o.lightning,
      double: o.double,
      dark: o.dark,
      pool,
      customOnly: false,
      own: own.length,
      // Pass and play (ctx.giveMs is 0 there: lib/context.js) passes one phone round: no buzzer
      // race and no clock on typing (the Lightning Round's clock starts when its player taps Go).
      relaxed: !ctx.giveMs,
      seed: Math.random().toString(36).slice(2, 8),
      teams: teams.deal(here.length >= 2 ? here : room.players.map((p) => p.id), 2),
      scores: [0, 0],
      round: 0,
      used: [],
      cats: [],
      history: [],
      faceNext: [0, 0],
      next: [0, 0],
      stealNext: [0, 0],
      firstTeam: Math.random() < 0.5 ? 0 : 1,
      guessNo: 0,
      flips: 0,
      strikeNo: 0,
      venue: venueOf(room.style),
      phase: 'teams',
    });
  },

  handle(room, player, action, ctx) {
    const g = room.game;
    const me = player.id;
    const host = me === room.hostId;
    const here = isActive(room, me);
    const text = typeof action.text === 'string' ? action.text : null;

    if (g.phase === 'teams') {
      if (!host) return;
      if (action.type === 'shuffle') g.teams = teams.deal(ctx.connectedPlayers(room).map((p) => p.id), 2);
      else if (action.type === 'move') teams.move(g, action.targetId);
      else if (action.type === 'go' && g.teams.every((t) => t.some((id) => isActive(room, id)))) {
        ctx.log(room, `📋 Top Answers: ${g.teams.map((t, i) => `Team ${TEAMS[i].name} (${t.map((id) => ctx.name(room, id)).join(', ')})`).join(' v ')}`);
        startRound(room, ctx);
      }
      return;
    }

    // The host overrules the latest typed answer.
    if ((action.type === 'accept' || action.type === 'reject') && host) {
      if (!canOverride(room)) return;
      if (action.type === 'reject') return override(room, ctx, -1);
      const board = g.last.kind === 'lr' ? g.lr.qs[g.last.idx] : g.q;
      const n = Number(action.slot);
      if (!Number.isInteger(n) || n < 0 || n >= board.answers.length) return;
      if (g.last.kind !== 'lr' && g.flipped[n]) return;
      return override(room, ctx, n);
    }

    if (!here) return;
    switch (g.phase) {
      case 'faceoff': {
        const f = g.face;
        if (action.type === 'buzz' && f.stage === 'buzz' && f.ids.includes(me)) {
          if (f.pass === 1) f.buzzTeam = teamOf(g, me);
          ctx.log(room, `🔔 ${player.name} buzzes in`);
          setAnswering(room, ctx, me);
        } else if (action.type === 'answer' && f.stage === 'answer' && f.answering === me && text !== null && clean(text)) {
          faceAnswer(room, ctx, me, text);
        }
        return;
      }
      case 'decide':
        if (action.type === 'decide' && me === g.face.decider && (action.choice === 'play' || action.choice === 'pass')) decide(room, ctx, action.choice);
        return;
      case 'play':
        if (action.type === 'answer' && me === g.turnId && text !== null && clean(text)) guess(room, ctx, me, text);
        return;
      case 'steal':
        if (action.type === 'answer' && me === g.stealId && text !== null && clean(text)) stealGuess(room, ctx, me, text);
        return;
      case 'lightning': {
        const lr = g.lr;
        if (me !== lr.ids[lr.part]) return;
        if (action.type === 'lrGo' && lr.stage === 'ready') lrGo(room, ctx);
        else if (lr.stage === 'play' && action.type === 'answer' && text !== null) lrAnswer(room, ctx, text);
        else if (lr.stage === 'play' && action.type === 'lrSkip') lrSkip(room, ctx);
        return;
      }
      default:
    }
  },

  // Someone's gone: their turn passes on. (And timers lost to a restart start again.)
  check(room, ctx) {
    const g = room.game;
    switch (g.phase) {
      case 'faceoff': {
        const f = g.face;
        // A face-off player who's gone is swapped for a teammate who's here.
        f.ids = f.ids.map((id, t) => (id && isActive(room, id) ? id : activeIn(room, t)[0] || id));
        if (f.stage === 'answer' && !isActive(room, f.answering)) {
          const swap = f.ids[teamOf(g, f.answering)];
          if (swap && isActive(room, swap) && swap !== f.answering) { f.answering = swap; arm(room, ctx); } else faceAnswer(room, ctx, f.answering, null);
        } else if (!room.timer && !(g.relaxed && f.stage === 'answer')) arm(room, ctx);
        break;
      }
      case 'decide':
        if (!isActive(room, g.face.decider)) {
          const d = activeIn(room, g.control)[0];
          if (d) g.face.decider = d;
          else decide(room, ctx, 'play');
        } else if (!room.timer && !g.relaxed) arm(room, ctx);
        break;
      case 'play':
        if (!isActive(room, g.turnId)) startTurn(room, ctx);
        else if (!room.timer && !g.relaxed) arm(room, ctx);
        break;
      case 'steal':
        if (!isActive(room, g.stealId)) {
          const id = nextOn(room, 1 - g.control, 'stealNext');
          if (id) { g.stealId = id; arm(room, ctx); } else endRound(room, ctx, g.control, 'held');
        } else if (!room.timer && !g.relaxed) arm(room, ctx);
        break;
      case 'roundEnd':
        if (!room.timer) nextRound(room, ctx);
        break;
      case 'lightning': {
        const lr = g.lr;
        if ((lr.stage === 'play' || lr.stage === 'ready') && !isActive(room, lr.ids[lr.part])) {
          if (lr.stage === 'play') endPart(room, ctx);
          else { lr.stage = lr.part ? 'between' : 'intro'; lrReady(room, ctx); }
        } else if (!room.timer && lr.stage !== 'ready') arm(room, ctx);
        break;
      }
      default:
    }
  },

  // Late joiners go on the smaller team.
  onJoin(room, player) {
    teams.join(room.game, player.id);
  },

  // The host before the start; the face-off's answerer (the buzzers are anyone's: nobody); whoever
  // decides play or pass; whoever's guessing or stealing; the Lightning Round's player.
  waitingOn(room) {
    const g = room.game;
    const on = (id) => (id && isActive(room, id) ? [id] : []);
    switch (g.phase) {
      case 'teams': return on(room.hostId);
      case 'faceoff': return g.face.stage === 'answer' ? on(g.face.answering) : [];
      case 'decide': return on(g.face.decider);
      case 'play': return on(g.turnId);
      case 'steal': return on(g.stealId);
      case 'lightning': return g.lr.stage === 'play' || g.lr.stage === 'ready' ? on(g.lr.ids[g.lr.part]) : [];
      default: return [];
    }
  },

  bot(room, me, ctx, skill) {
    const g = room.game;
    const id = me.id;
    switch (g.phase) {
      case 'teams':
        return room.hostId === id && g.teams.every((t) => t.length) ? { type: 'go' } : null;
      case 'faceoff': {
        const f = g.face;
        if (f.stage === 'buzz' && f.ids.includes(id)) {
          return { type: 'buzz', delay: 600 + (1 - skill) * 3500 + steady(g.seed, id, g.round, f.pass, 'buzz') * 1500 };
        }
        if (f.stage === 'answer' && f.answering === id) return { type: 'answer', text: botText(g, id, skill, `f${g.round}:${f.pass}:${f.answers.length}`), delay: typing(skill) };
        return null;
      }
      case 'decide':
        return g.face.decider === id ? { type: 'decide', choice: 'play', delay: 1500 } : null;
      case 'play':
        return g.turnId === id ? { type: 'answer', text: botText(g, id, skill, `p${g.round}:${g.guessNo}`), delay: typing(skill) } : null;
      case 'steal':
        return g.stealId === id ? { type: 'answer', text: botText(g, id, skill, `s${g.round}`), delay: typing(skill) + 2000 } : null;
      case 'lightning': {
        const lr = g.lr;
        if (lr.ids[lr.part] !== id) return null;
        if (lr.stage === 'ready') return { type: 'lrGo', delay: 1000 };
        if (lr.stage !== 'play') return null;
        const q = lr.qs[lr.idx];
        const key = `lr${lr.part}:${lr.idx}:${lr.dup?.n || 0}`;
        let t = botText(g, id, skill, key, q, null);
        // (The second player steers clear of the first's answer.)
        const before = lr.part === 1 ? lr.answers[0][lr.idx] : null;
        if (before?.text && same(t, before.text, q.answers, { question: q.q })) t = lr.dup ? null : botText(g, id, skill, `${key}b`, q, before.slot >= 0 ? q.answers.map((_, i) => i === before.slot) : null);
        if (!t || (before?.text && same(t, before.text, q.answers, { question: q.q }))) return { type: 'lrSkip', delay: 800 };
        return { type: 'answer', text: t, delay: 1200 + (1 - skill) * 1800 + Math.random() * 800 };
      }
      default:
        return null;
    }
  },

  view(room, player) {
    const g = room.game;
    const me = player.id;
    const board = g.q && g.phase !== 'teams' ? {
      q: g.q.q,
      cat: g.q.catName,
      emoji: g.q.emoji,
      house: !!g.house,
      // Hidden answers stay hidden (only how many there are), until the round's over.
      slots: g.q.answers.map((a, i) => {
        const f = g.flipped[i];
        const show = f || g.phase === 'roundEnd' || g.phase === 'lightning' || g.phase === 'over';
        return show ? { label: a.label, share: a.share, by: f ? f.team : null, late: !f } : null;
      }),
    } : null;
    const f = g.face;
    const lr = g.lr;
    const lrView = lr ? {
      team: lr.team,
      ids: lr.ids,
      part: lr.part,
      stage: lr.stage,
      idx: lr.idx,
      q: lr.stage === 'play' || lr.stage === 'ready' ? lr.qs[lr.idx].q : null,
      qs: lr.qs.map((q) => q.q),
      until: lr.until || null,
      dup: lr.dup && (me === lr.ids[lr.part] || room.hostId === me) ? lr.dup : lr.dup ? { n: lr.dup.n } : null,
      // The first player's answers are covered while the second plays (as on the show).
      answers: lr.answers.map((list, p) => list.map((a) => {
        if (!a) return null;
        if (p === 0 && lr.part === 1 && lr.stage === 'play') return { covered: true };
        if (a.skipped) return { skipped: true };
        return { text: a.text, points: a.points, label: a.slot >= 0 ? lr.qs[list.indexOf(a)].answers[a.slot].label : null };
      })),
      total: lrTotal(lr),
      bonus: lr.bonus,
      target: LR_TARGET,
      bonusPoints: LR_BONUS,
      n: lr.n,
    } : null;
    // The host's override: the latest typed answer and what it can be accepted as. (In pass and
    // play, whoever's holding the phone is the host.)
    let review = null;
    if ((room.hostId === me || g.relaxed) && g.last && canOverride(room)) {
      const l = g.last;
      const ans = l.kind === 'lr' ? lr.qs[l.idx].answers : g.q.answers;
      review = {
        n: l.n,
        text: l.text,
        id: l.id,
        slot: l.slot,
        left: Math.max(0, l.until - Date.now()),
        options: l.slot >= 0 ? [] : ans.map((a, i) => ({ i, label: a.label })).filter((o) => l.kind === 'lr' || !g.flipped[o.i]),
        matched: l.slot >= 0 ? ans[l.slot].label : null,
      };
    }
    return {
      teams: teams.view(g),
      myTeam: teamOf(g, me),
      scores: g.scores,
      round: g.round,
      roundsTotal: g.roundsTotal,
      double: g.double,
      mult: g.q ? multiplier(g) : 1,
      lightningOn: g.lightningOn,
      relaxed: g.relaxed,
      dark: g.dark,
      board,
      pot: g.pot || 0,
      strikes: g.strikes || 0,
      strikeNo: g.strikeNo || 0,
      flips: g.flips || 0,
      control: g.control ?? null,
      turnId: g.turnId || null,
      stealId: g.phase === 'steal' ? g.stealId : null,
      face: f && (g.phase === 'faceoff' || g.phase === 'decide') ? {
        ids: f.ids,
        stage: f.stage,
        pass: f.pass,
        answering: f.answering,
        decider: f.decider,
        answers: f.answers.filter((a) => a.pass === f.pass || g.phase === 'decide').map((a) => ({ id: a.id, team: a.team, text: a.text, slot: a.slot, repeat: a.repeat })),
      } : null,
      lastGuess: g.phase === 'play' || g.phase === 'steal' ? g.lastGuess || null : null,
      steal: g.steal ? { text: g.steal.text ?? null, slot: g.steal.slot ?? null } : null,
      result: g.result,
      lr: lrView,
      review,
      guessNo: g.guessNo || 0,
      winTeams: g.phase === 'over' ? g.winTeams : null,
      history: g.history,
    };
  },

  // (For the tests.)
  __customQuestions: customQuestions,
  __draw: draw,
  QUESTIONS,
  DARK,
  LR_TARGET,
  LR_BONUS,
  OVERRIDE_MS,
};
