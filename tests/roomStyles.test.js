const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const ROOM_STYLES = require('../lib/roomStyles');
const ROOM_ART = require('../lib/roomArt');

test('every room style has a full set of colours, a font and a table', () => {
  assert.ok(ROOM_STYLES.IDS.includes('classic'));
  for (const id of ROOM_STYLES.IDS.filter((x) => x !== 'classic')) {
    const s = ROOM_STYLES.STYLES[id];
    for (const v of ['bg', 'card', 'card-2', 'text', 'muted', 'accent', 'accent-text', 'danger', 'ok']) assert.ok(s.vars[v], `${id} ${v}`);
    assert.ok(s.font && s.label && s.emoji, id);
    const art = ROOM_ART.ART[id];
    assert.ok(art?.felt && art.rim && art.bg, id);
  }
  // The art is every look but classic, and nothing that isn't a look.
  assert.deepStrictEqual(Object.keys(ROOM_ART.ART).sort(), ROOM_STYLES.IDS.filter((x) => x !== 'classic').sort());
  assert.match(ROOM_STYLES.css(), /html\[data-room="dive"\]/);
  // A page only takes in the look it's showing (all of them is over half a megabyte).
  const dive = ROOM_STYLES.css('dive');
  assert.match(dive, /html\[data-room="dive"\]/);
  assert.doesNotMatch(dive, /data-room="(?!dive")/);
  assert.ok(dive.length < ROOM_STYLES.css().length / 10);
  // The background is a fixed layer, not a fixed background (phones repaint those on every scroll).
  assert.doesNotMatch(ROOM_STYLES.css(), /background-attachment/);
  assert.strictEqual(ROOM_STYLES.css('classic'), '');
  assert.strictEqual(ROOM_STYLES.css('dive'), ROOM_ART.css('dive'));
});

test('the browser gets the names and colours, not the art (each look\'s comes on its own)', () => {
  const source = fs.readFileSync(path.join(__dirname, '../lib/roomStyles.js'), 'utf8');
  assert.ok(source.length < 60 * 1024, `${source.length} bytes`);
  assert.doesNotMatch(source, /<svg|<path|data:image/);
});

test('the Lighthouse is one room whose weather changes: night, day, fog and storm', () => {
  const { STYLES, PICKABLE, roomOf, pickMood } = ROOM_STYLES;
  const moods = STYLES.lighthouse.moods.map(([look]) => look);
  assert.deepStrictEqual(moods, ['lighthouse', 'lighthouseDay', 'lighthouseFog', 'storm']);
  // Only the Lighthouse itself is on the list to pick from.
  assert.ok(PICKABLE.includes('lighthouse'));
  for (const look of moods.slice(1)) {
    assert.ok(!PICKABLE.includes(look), look);
    assert.strictEqual(roomOf(look), 'lighthouse');
  }
  assert.strictEqual(roomOf('dive'), 'dive');
  // A new mood is never the one it's already in, and every mood comes up.
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const next = pickMood('lighthouse', 'lighthouseFog');
    assert.notStrictEqual(next, 'lighthouseFog');
    seen.add(next);
  }
  assert.deepStrictEqual([...seen].sort(), ['lighthouse', 'lighthouseDay', 'storm']);
  assert.strictEqual(pickMood('dive'), null);
});

test('random: a year-round venue (never classic or seasonal), never the one you were just in', () => {
  const { pickRandom, RANDOM_FROM, STYLES } = require('../lib/roomStyles');
  assert.ok(RANDOM_FROM.length > 10);
  assert.ok(!RANDOM_FROM.includes('classic'));
  assert.ok(RANDOM_FROM.every((id) => !STYLES[id].seasonal && !STYLES[id].mood));
  for (let i = 0; i < 200; i++) {
    const at = RANDOM_FROM[i % RANDOM_FROM.length];
    const next = pickRandom(at);
    assert.ok(RANDOM_FROM.includes(next));
    assert.notStrictEqual(next, at);
  }
});

test('Christmas: a seasonal venue (never in Random), its drawn room small enough for a phone', () => {
  const { STYLES, PICKABLE, RANDOM_FROM } = ROOM_STYLES;
  const st = STYLES.christmas;
  assert.ok(st && st.seasonal && st.label === 'Christmas' && st.font && st.drink);
  assert.ok(PICKABLE.includes('christmas') && !RANDOM_FROM.includes('christmas'));
  const art = ROOM_ART.ART.christmas;
  assert.ok(art.scrim && art.felt && art.rim);
  // Its stylesheet (the art and all) stays about 9 KB gzipped.
  const gz = require('zlib').gzipSync(ROOM_STYLES.css('christmas')).length;
  assert.ok(gz < 9.3 * 1024, `${gz} bytes gzipped`);
});

test('Hot Pot: an everyday venue (in Random, with the regular ones), its look small enough for a phone', () => {
  const { STYLES, PICKABLE, RANDOM_FROM, pickRandom } = ROOM_STYLES;
  const st = STYLES.hotpot;
  assert.ok(st && !st.seasonal && !st.mood && st.label === 'Hot Pot' && st.emoji === '🍲' && st.font && st.drink);
  assert.ok(PICKABLE.includes('hotpot') && RANDOM_FROM.includes('hotpot'));
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(pickRandom('dive'));
  assert.ok(seen.has('hotpot'), 'Random lands on it');
  const art = ROOM_ART.ART.hotpot;
  assert.ok(art.scrim && art.felt && art.rim);
  // Its stylesheet (the art and all) stays about as small as the other drawn rooms'.
  const gz = require('zlib').gzipSync(ROOM_STYLES.css('hotpot')).length;
  assert.ok(gz < 9.5 * 1024, `${gz} bytes gzipped`);
});
