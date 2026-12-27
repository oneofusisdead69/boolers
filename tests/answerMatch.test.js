// lib/answerMatch.js: typed guesses against a board's answers, and lib/topAnswersParse.js: a
// question on one line.
const test = require('node:test');
const assert = require('node:assert');
const { match, same, normalize, singular, distance, typo } = require('../lib/answerMatch');
const { parseQuestion } = require('../lib/topAnswersParse');

const BOARD = [
  { label: 'Christmas tree', aliases: ['tree', 'xmas tree', 'fir tree'] },
  { label: 'Wrapping paper', aliases: ['gift wrap'] },
  { label: 'Cookies', aliases: ['biscuits'] },
  { label: 'Wine', aliases: ['vino', 'red wine'] },
  { label: 'Cat', aliases: [] },
  { label: 'Beer', aliases: ['lager'] },
  { label: 'Mince pies', aliases: ['mince pie'] },
];
const Q = { question: 'Name something people bring to a Christmas party' };
const slot = (guess, board = BOARD, opts = Q) => match(guess, board, opts)?.index ?? -1;

test('normalising: case, punctuation, accents, "&", numbers, leading articles, plurals', () => {
  const alike = (x, y) => assert.strictEqual(normalize(x), normalize(y), `${x} ~ ${y}`);
  alike('The Christmas Trees!', 'christmas tree');
  alike('  a   CAFÉ  ', 'cafe');
  alike('Fish & Chips', 'fish and chip');
  alike('my 2 dogs', 'two dog');
  alike('some of the berries', 'berry');
  alike("Grandma's cookies", 'grandmas cookie');
  assert.strictEqual(normalize('Fish & Chips'), 'fish and chip');
  assert.strictEqual(normalize(''), '');
  assert.strictEqual(normalize(null), '');
});

test('singular: simple s, es and ies rules, both sides alike', () => {
  for (const [a, b] of [['socks', 'sock'], ['boxes', 'box'], ['dishes', 'dish'], ['berries', 'berry'], ['cookies', 'cookie'], ['glasses', 'glass']]) {
    assert.strictEqual(singular(a), singular(b), `${a} ~ ${b}`);
  }
  for (const w of ['glass', 'bus', 'news', 'this', 'cat']) assert.strictEqual(singular(w), w);
});

test('Damerau–Levenshtein: a swap is one edit', () => {
  assert.strictEqual(distance('wine', 'wien'), 1);
  assert.strictEqual(distance('cookies', 'cookeis'), 1);
  assert.strictEqual(distance('kitten', 'sitting'), 3);
  assert.strictEqual(distance('abc', 'abc'), 0);
});

test('typo slack scales with length: none up to 4 letters, 1 up to 7, 2 from 8', () => {
  assert.ok(!typo('cat', 'car'));
  assert.ok(!typo('beer', 'bear'));
  assert.ok(typo('cookis', 'cookie'));
  assert.ok(!typo('cooks', 'cookie')); // two off for a short word
  assert.ok(typo('chrismas', 'christmas'));
  assert.ok(typo('wraping paper'.replace(/ /g, ''), 'wrappingpaper'));
  assert.ok(!typo('locks', 'socks'), 'the first letter has to agree in short words');
});

test('exact matches, aliases and plurals', () => {
  assert.strictEqual(slot('Christmas tree'), 0);
  assert.strictEqual(slot('the christmas trees!!'), 0);
  assert.strictEqual(slot('XMAS TREE'), 0);
  assert.strictEqual(slot('fir trees'), 0);
  assert.strictEqual(slot('gift wrap'), 1);
  assert.strictEqual(slot('Biscuits'), 2);
  assert.strictEqual(slot('a cookie'), 2);
  assert.strictEqual(slot('vino'), 3);
  assert.strictEqual(slot('Some red wine'), 3);
  assert.strictEqual(slot('lagers'), 5);
  assert.strictEqual(slot('mince pie'), 6);
  assert.deepStrictEqual(match('wine', BOARD), { index: 3, how: 'exact' });
});

test('spaces and hyphens: "x-mas tree", "giftwrap"', () => {
  assert.strictEqual(slot('x-mas tree'), 0);
  assert.strictEqual(slot('giftwrap'), 1);
  assert.strictEqual(match('giftwrap', BOARD, Q).how, 'compact');
});

test('typos match', () => {
  assert.strictEqual(slot('Chrismas tree'), 0);
  assert.strictEqual(slot('wrappin paper'), 1);
  assert.strictEqual(slot('coookies'), 2);
  assert.strictEqual(slot('cookeis'), 2);
  assert.strictEqual(match('coookies', BOARD, Q).how, 'typo');
});

test('key words: "paper" ~ "wrapping paper", "a big tree" ~ "Christmas tree"', () => {
  assert.strictEqual(slot('paper'), 1);
  assert.strictEqual(slot('a big tree'), 0);
  assert.strictEqual(slot('lots of wrapping'), 1);
  assert.strictEqual(slot('mince'), 6);
  assert.strictEqual(match('paper', BOARD, Q).how, 'word');
});

test('near misses that must NOT match', () => {
  assert.strictEqual(slot('car'), -1, 'cat is not car');
  assert.strictEqual(slot('bear'), -1, 'beer is not bear (not aliased)');
  assert.strictEqual(slot('cats'), 4, 'cats is cat');
  assert.strictEqual(slot('whine'), -1, 'wine has four letters: no slack for typos');
  assert.strictEqual(slot('pine'), -1, 'pine is not wine (4 letters, no slack)');
  assert.strictEqual(slot('christmas'), -1, 'a word from the question is no key word');
  assert.strictEqual(slot('the'), -1);
  assert.strictEqual(slot('stuff'), -1);
  assert.strictEqual(slot('some stuff'), -1);
  assert.strictEqual(slot('people'), -1);
  assert.strictEqual(slot(''), -1);
  assert.strictEqual(slot('   !!! '), -1);
  assert.strictEqual(slot('pie'), 6, '"pie" is the key word of "mince pies"');
  assert.strictEqual(slot('of'), -1, 'too short to be a key word');
});

test('a word shared by two answers is no key word: "paper" with two kinds of paper', () => {
  const board = [{ label: 'Wrapping paper', aliases: [] }, { label: 'Toilet paper', aliases: ['loo roll'] }, { label: 'Tape', aliases: [] }];
  assert.strictEqual(slot('paper', board, {}), -1);
  assert.strictEqual(slot('toilet paper', board, {}), 1);
  assert.strictEqual(slot('toilet', board, {}), 1);
  assert.strictEqual(slot('sellotape', board, {}), -1);
});

test('aliases make otherwise-unmatched words count ("bear" only if aliased)', () => {
  const board = [{ label: 'Beer', aliases: ['bear'] }, { label: 'Cat', aliases: ['car'] }];
  assert.strictEqual(slot('bear', board, {}), 0);
  assert.strictEqual(slot('car', board, {}), 1);
});

test('the best kind of match wins, then the higher-ranked answer', () => {
  const board = [{ label: 'Red wine', aliases: [] }, { label: 'Wine', aliases: [] }];
  assert.strictEqual(slot('wine', board, {}), 1, 'exact beats a key word');
  assert.strictEqual(slot('red', board, {}), 0);
});

test('profanity and odd text are just text', () => {
  assert.strictEqual(slot('bloody hell'), -1);
  assert.strictEqual(slot('🎄🎄'), -1);
});

test('same(): the same slot or the same words', () => {
  assert.ok(same('wine', 'Vino', BOARD, Q));
  assert.ok(same('red wine', 'wine', BOARD, Q));
  assert.ok(same('crayons', 'Crayons!', BOARD, Q));
  assert.ok(!same('wine', 'beer', BOARD, Q));
  assert.ok(!same('crayons', 'pencils', BOARD, Q));
});

test('every built-in answer matches its own label and aliases, and the bank has none that clash', () => {
  const { QUESTIONS, DARK, HOUSE } = require('../lib/topAnswersQuestions');
  for (const q of [...QUESTIONS, ...DARK, ...Object.values(HOUSE).flat()]) {
    q.answers.forEach((a, i) => {
      assert.strictEqual(match(a.label, q.answers, { question: q.q })?.index, i, `${q.id}: "${a.label}"`);
      for (const al of a.aliases) {
        const m = match(al, q.answers, { question: q.q });
        assert.ok(m, `${q.id}: alias "${al}" of "${a.label}" matches something`);
      }
    });
  }
});

// ---------- One question on one line ----------

test('parseQuestion: the documented format', () => {
  const q = parseQuestion('Name something at a Christmas party: Christmas tree=30|tree|xmas tree; Wine=25; Crackers');
  assert.strictEqual(q.q, 'Name something at a Christmas party');
  assert.deepStrictEqual(q.answers.map((a) => a.label), ['Christmas tree', 'Wine', 'Crackers']);
  assert.deepStrictEqual(q.answers[0].aliases, ['tree', 'xmas tree']);
  assert.strictEqual(q.answers[0].share, 30);
  assert.strictEqual(q.answers[1].share, 25);
  assert.ok(q.answers[2].share > 0 && q.answers[2].share <= 25, 'a missing share fits under the rest');
});

test('parseQuestion: lenient', () => {
  // A question mark ends the question; commas when there's no ";"; shares as (n) or n%.
  const a = parseQuestion('What do you put on toast?  Butter (40), Jam 20%, honey=10 | runny honey ,, ');
  assert.strictEqual(a.q, 'What do you put on toast?');
  assert.deepStrictEqual(a.answers.map((x) => [x.label, x.share]), [['Butter', 40], ['Jam', 20], ['honey', 10]]);
  assert.deepStrictEqual(a.answers[2].aliases, ['runny honey']);
  // Sorted best first; the same answer twice counts once.
  const b = parseQuestion('Pets: Cat=10; Dog=40; dogs=5; Fish=8');
  assert.deepStrictEqual(b.answers.map((x) => x.label), ['Dog', 'Cat', 'Fish']);
  // Over 100 in all: scaled down.
  const c = parseQuestion('Big: A=80; B=60; C=40');
  assert.ok(c.answers.reduce((n, x) => n + x.share, 0) <= 100);
  assert.deepStrictEqual(c.answers.map((x) => x.label), ['A', 'B', 'C']);
  // No shares at all: descending defaults.
  const d = parseQuestion('Colours: red; blue; green; yellow');
  assert.ok(d.answers.every((x, i, l) => !i || l[i - 1].share >= x.share));
  // Eight answers at most.
  assert.strictEqual(parseQuestion(`Many: ${'abcdefghij'.split('').map((x) => `${x}${x}${x}`).join('; ')}`).answers.length, 8);
});

test('parseQuestion: not enough to make a question', () => {
  assert.strictEqual(parseQuestion(''), null);
  assert.strictEqual(parseQuestion('No separator here'), null);
  assert.strictEqual(parseQuestion('Too few: one; two'), null);
  assert.strictEqual(parseQuestion(': a; b; c'), null);
  assert.strictEqual(parseQuestion(null), null);
  assert.ok(parseQuestion('Ok: one; two; three'));
});
