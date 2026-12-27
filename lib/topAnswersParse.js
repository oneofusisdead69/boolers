// Top Answers: one survey question, written on one line, as a question and its answers.
//
//   Name something people bring to a Christmas party: Wine=30|vino|red wine; Cookies=20|biscuits; Presents
//
// The question runs to its first "?" (kept) or ":" (dropped). The answers follow, split by ";" (or
// by "," if there's no ";"). Each answer is its label, then optionally its share of the 100 people
// surveyed ("=30", "(30)" or "30%"), then its aliases after "|". Answers without a share get one
// that fits under what's left of the 100; shares over 100 in all are scaled down. The answers come
// out sorted by share, best first (ties keep their order), at most 8, and the same answer twice
// (after normalising) counts once. Fewer than `min` answers: null.
//
// The built-in bank (lib/topAnswersQuestions.js) is written this way too, and so are the host's
// own questions (Customize), so this has to be lenient: odd spacing, stray separators, a missing
// share, a share on its own after the label.

const { normalize } = require('./answerMatch');

const MAX_ANSWERS = 8;
const MAX_LABEL = 40;
// What answers without a share get, by their place (before fitting them under 100).
const DEFAULTS = [32, 22, 15, 10, 8, 6, 4, 3];

function parseQuestion(line, { min = 3, max = MAX_ANSWERS } = {}) {
  const text = String(line ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const qMark = text.indexOf('?');
  const colon = text.indexOf(':');
  let q;
  let rest;
  if (qMark >= 0 && (colon < 0 || qMark < colon)) {
    q = text.slice(0, qMark + 1);
    rest = text.slice(qMark + 1);
  } else if (colon >= 0) {
    q = text.slice(0, colon);
    rest = text.slice(colon + 1);
  } else return null;
  q = q.trim();
  rest = rest.replace(/^[\s:–—-]+/, '');
  if (!q || !rest) return null;

  const parts = rest.includes(';') ? rest.split(';') : rest.split(',');
  const answers = [];
  const seen = new Set();
  for (const raw of parts) {
    const bits = raw.split('|').map((x) => x.trim());
    let head = bits[0];
    if (!head) continue;
    let share = null;
    const m = head.match(/^(.*?)\s*(?:=\s*(\d{1,3})\s*%?|\(\s*(\d{1,3})\s*%?\s*\)|\s(\d{1,3})\s*%)\s*$/);
    if (m && m[1].trim()) {
      head = m[1].trim();
      share = Number(m[2] ?? m[3] ?? m[4]);
    }
    const label = head.slice(0, MAX_LABEL).trim();
    const key = normalize(label);
    if (!label || !key || seen.has(key)) continue;
    seen.add(key);
    const aliases = [...new Set(bits.slice(1).map((a) => a.slice(0, MAX_LABEL)).filter((a) => a && normalize(a) && normalize(a) !== key))];
    answers.push({ label, share: Number.isFinite(share) && share > 0 ? share : null, aliases });
    if (answers.length >= max) break;
  }
  if (answers.length < min) return null;

  // Shares: fill the missing ones in under what's left, then scale everything under 100.
  const known = answers.reduce((n, a) => n + (a.share || 0), 0);
  const missing = answers.map((a, i) => (a.share ? 0 : DEFAULTS[i] || 2));
  const want = missing.reduce((n, x) => n + x, 0);
  const room = Math.max(0, 100 - known);
  const fit = want && want > room ? Math.max(room, answers.length) / want : 1;
  answers.forEach((a, i) => { if (!a.share) a.share = Math.max(1, Math.round(missing[i] * fit)); });
  const total = answers.reduce((n, a) => n + a.share, 0);
  if (total > 100) answers.forEach((a) => { a.share = Math.max(1, Math.floor((a.share * 100) / total)); });
  answers.sort((a, b) => b.share - a.share);
  return { q, answers };
}

module.exports = { parseQuestion, MAX_ANSWERS };
