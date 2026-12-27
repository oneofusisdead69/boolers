// Top Answers: does a typed guess match one of the hidden answers on the board?
//
// Each answer has a label ("Christmas tree") and aliases (["tree", "xmas tree"]). A guess matches
// an answer when, after normalising both (lowercase, no accents or punctuation, "&" → "and",
// numbers as words, no leading "a / an / the / my / some…", each word made singular):
//   1. it's the same as the label or an alias ("Christmas Trees!" = "christmas tree");
//   2. it's the same without spaces ("x-mas tree" = "xmastree");
//   3. it's a typo away (Damerau–Levenshtein: 0 for words up to 4 letters, so "cat" isn't "car"
//      and "beer" isn't "bear"; 1 up to 7 letters; 2 from 8; and the first letter has to agree
//      under 8 letters, as typos rarely start a word);
//   4. it shares a key word with it ("paper" ~ "wrapping paper", "a big tree" ~ "tree"): only
//      words of 3+ letters that aren't generic ("the", "stuff", "people"…), aren't in the question
//      itself ("Christmas" in a Christmas question), and belong to just one answer on the board
//      (so "paper" matches nothing when "wrapping paper" and "toilet paper" are both there).
// The best kind wins (an exact match beats a typo beats a key word), then the higher-ranked answer.
// Nothing Node-only: it runs in the browser too (pass and play, lib/bundle.js).

const ARTICLES = new Set(['a', 'an', 'the', 'my', 'some', 'your', 'his', 'her', 'their', 'our', 'any', 'lots of', 'lot of']);

// Words too short or too general to match an answer on their own.
const GENERIC = new Set([
  'the', 'and', 'for', 'with', 'from', 'into', 'onto', 'that', 'this', 'than', 'then', 'them', 'they', 'you', 'your', 'our', 'its',
  'are', 'was', 'were', 'been', 'being', 'has', 'have', 'had', 'get', 'got', 'getting', 'gets', 'make', 'making', 'made', 'take',
  'taking', 'go', 'going', 'goes', 'went', 'do', 'doing', 'did', 'does', 'put', 'use', 'using', 'stuff', 'thing', 'things', 'something',
  'someone', 'somebody', 'anything', 'everything', 'people', 'person', 'one', 'ones', 'kind', 'type', 'sort', 'lot', 'lots', 'very',
  'really', 'just', 'too', 'not', 'all', 'any', 'some', 'more', 'most', 'much', 'many', 'big', 'small', 'little', 'good', 'bad',
  'new', 'old', 'out', 'off', 'over', 'up', 'down', 'about', 'like', 'own', 'other', 'time', 'times', 'day', 'way', 'when', 'what',
  'who', 'why', 'how', 'where', 'there', 'here', 'thier', 'his', 'her', 'him', 'she', 'he', 'it', 'of', 'in', 'on', 'at', 'to', 'by',
  'or', 'is', 'be', 'as', 'an', 'a', 'my', 'me', 'we', 'us', 'no', 'yes', 'too', 'can', 'will', 'would', 'should', 'could', 'name',
  'favorite', 'favourite', 'thingy', 'etc', 'bit', 'piece', 'pair', 'set',
]);

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// A word, singular (or near enough: both sides go through the same rules, so it only has to be
// consistent): "berries" → "berry", "boxes" → "box", "dishes" → "dish", "socks" → "sock", and
// "cookies" / "cookie" both → "cooky". Not "glass", "bus", "news", "this".
function singular(w) {
  if (w.length <= 3) return w;
  let s = w;
  if (/ies$/.test(s) && s.length > 4) s = `${s.slice(0, -3)}y`;
  else if (/(ss|sh|ch|x|z)es$/.test(s)) s = s.slice(0, -2);
  else if (/(ss|us|is|news)$/.test(s)) s = w;
  else if (/s$/.test(s)) s = s.slice(0, -1);
  if (/ie$/.test(s) && s.length > 4) s = `${s.slice(0, -2)}y`;
  return s;
}

// Lowercase words, no accents or punctuation, "&" as "and", numbers 0–12 as words, without
// leading articles; made singular (unless `raw`).
function words(text, { raw = false } = {}) {
  let s = String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  s = s.replace(/&/g, ' and ').replace(/['’`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  let list = s ? s.split(' ').map((w) => (/^\d+$/.test(w) && Number(w) < NUMBERS.length ? NUMBERS[Number(w)] : w)) : [];
  // (Leading articles, even two: "some of the …", "a lot of …".)
  for (let again = true; again && list.length > 1;) {
    again = false;
    if (ARTICLES.has(`${list[0]} ${list[1]}`) && list.length > 2) { list = list.slice(2); again = true; } else if (ARTICLES.has(list[0])) { list = list.slice(1); again = true; } else if (list[0] === 'of' && list.length > 1) { list = list.slice(1); again = true; }
  }
  return raw ? list : list.map(singular);
}

// The normalised form, as one string ("The Christmas Trees" → "christmas tree").
const normalize = (text) => words(text).join(' ');

// Damerau–Levenshtein (optimal string alignment): edits, swaps of neighbours count as one.
function distance(a, b, most = Infinity) {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// How many typos a word (or phrase, without spaces) this long can take.
const slack = (n) => (n <= 4 ? 0 : n <= 7 ? 1 : 2);

// Close enough to be a typo of `key`?
function typo(guess, key) {
  if (guess === key) return true;
  const n = Math.min(guess.length, key.length);
  const most = slack(n);
  if (!most) return false;
  if (n < 8 && guess[0] !== key[0]) return false;
  return distance(guess, key, most) <= most;
}

// Every form of an answer: its label and aliases, as word lists.
const formsOf = (answer) => [answer.label, ...(answer.aliases || [])].map((t) => ({ w: words(t), raw: words(t, { raw: true }).join('') })).filter((f) => f.w.length);

const KIND = { exact: 4, compact: 3, typo: 2, word: 1 };

// The answer (index into `answers`) a guess matches, or null: { index, how }. `question`: the
// question's text, whose own words don't count as key words.
function match(guess, answers, { question = '' } = {}) {
  const g = words(guess);
  if (!g.length) return null;
  const phrase = g.join(' ');
  const compact = g.join('');
  const compactRaw = words(guess, { raw: true }).join('');
  const asked = new Set(words(question));
  const forms = answers.map(formsOf);
  // Key words: in exactly one answer, not generic, not in the question, 3+ letters.
  const owners = {};
  forms.forEach((list, i) => {
    for (const w of new Set(list.flatMap((f) => f.w))) (owners[w] ||= new Set()).add(i);
  });
  const isKey = (w) => w.length >= 3 && !GENERIC.has(w) && !asked.has(w) && owners[w]?.size === 1;

  let best = null;
  const offer = (index, how, extra = 0) => {
    const score = KIND[how] * 10 + extra;
    if (!best || score > best.score || (score === best.score && index < best.index)) best = { index, how, score };
  };
  forms.forEach((list, i) => {
    for (const { w: f, raw } of list) {
      const p = f.join(' ');
      if (p === phrase) offer(i, 'exact');
      else if (f.join('') === compact || raw === compactRaw) offer(i, 'compact');
      // (A typo of the plain words, or of the singular ones: "cookeis" is a typo of "cookies".)
      else if (typo(compact, f.join('')) || typo(compactRaw, raw)) offer(i, 'typo');
      // Key words in common (exactly, or a typo away for longer words).
      const keys = f.filter(isKey);
      const hits = keys.filter((k) => g.some((w) => w === k || (w.length >= 5 && k.length >= 5 && typo(w, k))));
      if (hits.length) offer(i, 'word', Math.min(9, Math.round((hits.length / f.length) * 8)));
    }
  });
  return best && { index: best.index, how: best.how };
}

// Are two guesses the same answer (for the Lightning Round's "no repeats")? The same slot on the
// board, or the same words.
function same(a, b, answers, opts) {
  if (normalize(a) && normalize(a) === normalize(b)) return true;
  const x = match(a, answers, opts);
  const y = match(b, answers, opts);
  return !!x && !!y && x.index === y.index;
}

module.exports = { match, same, normalize, words, singular, distance, typo };
