// Track Racing's screens dress the track for the room it's in (RACE_THEMES in
// public/games/trackRacing.js): every venue, and every look a room can be in, has to come out as
// a whole, known theme. The screen's script is run here with just enough of a browser round it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOM_STYLES = require('../lib/roomStyles');
const game = require('../games/trackRacing');

function screen() {
  let registered = null;
  const noop = () => {};
  const element = () => ({ getContext: () => null, style: {}, addEventListener: noop, classList: { add: noop, remove: noop, toggle: noop } });
  const document = { addEventListener: noop, querySelector: () => null, querySelectorAll: () => [], createElement: element, getElementById: () => null, hidden: false, documentElement: {} };
  const window = { ROOM_STYLES, addEventListener: noop };
  const PB = { register: (id, s) => { registered = s; }, esc: (t) => t, name: () => '', look: () => ({ avatar: '🙂', color: '#ff0000' }), state: null };
  const sandbox = { window, document, PB, ROOM_STYLES, console, setTimeout, clearTimeout, performance: { now: () => 0 }, navigator: {}, localStorage: { getItem: () => null, setItem: noop }, getComputedStyle: () => ({ getPropertyValue: () => '' }), requestAnimationFrame: noop, cancelAnimationFrame: noop };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../public/games/trackRacing.js'), 'utf8'), sandbox);
  return registered;
}

const KINDS = {
  barrier: ['tyres', 'fence', 'rail', 'rope', 'wall', 'hedge', 'neon', 'candy', 'bunting', 'none'],
  stack: ['tyres', 'graves', 'drums', 'barrels', 'hay', 'presents', 'speakers', 'stools', 'chips', 'rocks', 'topiary', 'none'],
  tree: ['pine', 'dead', 'round', 'autumn', 'cypress', 'palm', 'cactus', 'lamp', 'rock', 'none'],
  gantry: ['gantry', 'arch', 'neon', 'torch', 'balloons', 'gate', 'candy'],
};
const hex = /^#[0-9a-f]{6}$/i;
const rgb = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => x >= 0 && x <= 1);

test('every venue has a race of its own, and every look a room can be in comes out as a whole one', () => {
  const { THEME, RACE_THEMES, GROUNDS, themeOf, wxOf } = screen().looks;
  // Every venue you can pick (and the plain one) has its own entry; nothing's there that isn't one.
  for (const id of ROOM_STYLES.PICKABLE) assert.ok(RACE_THEMES[id], `${id} has a race of its own`);
  for (const id of Object.keys(RACE_THEMES)) assert.ok(ROOM_STYLES.PICKABLE.includes(id) || id === 'rainbow', `${id} is a venue`);
  for (const look of ROOM_STYLES.IDS) {
    for (const rainbow of [false, true]) {
      const s = { look, style: ROOM_STYLES.roomOf(look), game: { weather: 'night', rainbow } };
      const th = themeOf(s);
      assert.ok(RACE_THEMES[th.id], `${look}: ${th.id}`);
      for (const key of Object.keys(THEME)) assert.ok(key in th, `${look}: ${key}`);
      if (rainbow) assert.strictEqual(th.id, 'rainbow', `${look}: Rainbow Road whenever the server says so`);
      else assert.ok(th.id === ROOM_STYLES.roomOf(look) || th.id === 'saloon', `${look}: its own room's race (${th.id})`);
      // Everything it names is something the screens can draw.
      for (const [k, list] of Object.entries(KINDS)) assert.ok(list.includes(th[k]), `${look}: ${k} ${th[k]}`);
      for (const k of ['ground', 'verge']) assert.ok(th[k] == null || GROUNDS[th[k]], `${look}: ${k} ${th[k]}`);
      for (const k of ['line', 'kerb']) assert.match(th[k], hex, `${look}: ${k}`);
      for (const k of ['kerbAlt', 'wall', 'roof']) assert.ok(th[k] == null || hex.test(th[k]), `${look}: ${k}`);
      assert.ok(th.out == null || rgb(th.out), `${look}: out`);
      assert.ok(rgb(th.seat) && rgb(th.post) && rgb(th.bridge.concrete), `${look}: 3D colours`);
      assert.ok(th.stand == null || hex.test(th.stand), `${look}: stand`);
      assert.ok(th.crowd == null || th.crowd === 'ghosts' || th.crowd.every((c) => hex.test(c)), `${look}: crowd`);
      assert.ok(th.trees >= 0 && th.trees <= 1, `${look}: trees`);
      for (const weather of Object.keys(game.WEATHERS)) {
        const wx = wxOf({ ...s, game: { ...s.game, weather } });
        assert.ok(wx.light.length === 3 && wx.light.every((x) => x > 0 && x < 2) && wx.far > 0, `${look}: ${weather}`);
      }
    }
  }
  // At the Space lounge it's always Rainbow Road (the server's own rule): nothing round the road.
  const space = themeOf({ look: 'spaceRainbow', style: 'space', game: { rainbow: true } });
  assert.strictEqual(space.void, true);
  assert.strictEqual(space.barrier, 'none');
  // And Halloween's as it was: the graveyard.
  const hw = themeOf({ look: 'halloween', style: 'halloween', game: {} });
  assert.deepStrictEqual([hw.ground, hw.barrier, hw.stack, hw.tree, hw.gantry, hw.crowd], ['earth', 'fence', 'graves', 'dead', 'arch', 'ghosts']);
  assert.ok(hw.fx.phantom && hw.fx.lightning && hw.fx.bats);
  // And Thanksgiving's the farm in autumn: stubble fields, a split-rail fence, hay, autumn trees,
  // the barn on the skyline, and the leaves falling (its own weather).
  const tg = themeOf({ look: 'thanksgiving', style: 'thanksgiving', game: { weather: 'leaves' } });
  assert.deepStrictEqual([tg.ground, tg.verge, tg.barrier, tg.stack, tg.tree, tg.sky.skyline], ['stubble', 'fallen', 'rail', 'hay', 'autumn', 'farm']);
  assert.strictEqual(wxOf({ look: 'thanksgiving', style: 'thanksgiving', game: { weather: 'leaves' } }).fall, 'leaves');
  // And Christmas is a winter wonderland: snow, candy canes for barriers and along the fence, presents
  // on the bends, snowy pines, gingerbread houses, snowmen, igloos, sleds and lit trees out in the
  // snow (one big one in the middle), a candy-cane arch over the start, a village under the peaks;
  // it always snows.
  const xm = themeOf({ look: 'christmas', style: 'christmas', game: { weather: 'snow' } });
  assert.deepStrictEqual([xm.ground, xm.barrier, xm.stack, xm.tree, xm.gantry, xm.along.kind, xm.middle[0], xm.sky.skyline], ['snow', 'candy', 'presents', 'pine', 'candy', 'candycane', 'xtree', 'peaks']);
  assert.ok(xm.sky.village);
  for (const k of ['gingerbread', 'snowman', 'igloo', 'sled', 'xtree']) assert.ok(xm.field.kinds.some(([kind]) => kind === k), k);
  assert.strictEqual(wxOf({ look: 'christmas', style: 'christmas', game: { weather: 'snow' } }).fall, 'snow');
  // And a birthday's a garden party: the lawn, confetti on the verges, bunting, presents in party
  // colours, a balloon arch over the start, balloons along the fence; confetti coming down.
  const bd = themeOf({ look: 'birthday', style: 'birthday', game: { weather: 'confetti' } });
  assert.deepStrictEqual([bd.ground, bd.verge, bd.barrier, bd.stack, bd.gantry, bd.along.kind], ['meadow', 'confetti', 'bunting', 'presents', 'balloons', 'balloons']);
  assert.ok(bd.gifts.every((c) => hex.test(c)));
  assert.strictEqual(wxOf({ look: 'birthday', style: 'birthday', game: { weather: 'confetti' } }).fall, 'confetti');
  // And Hot Pot's a street circuit through the night market: brick streets, strings of red
  // lanterns, red lanterns along the fence, food stalls and neon out in the side streets, a dragon
  // gate over the start; its rain comes at night, the lamps lit and the street wet.
  const hp = themeOf({ look: 'hotpot', style: 'hotpot', game: { weather: 'night' } });
  assert.deepStrictEqual([hp.ground, hp.barrier, hp.gantry, hp.along.kind, hp.sky.skyline], ['brick', 'bunting', 'gate', 'redlantern', 'city']);
  assert.ok(hp.field.kinds.some(([k]) => k === 'stall') && hp.field.kinds.some(([k]) => k === 'neonbowl'));
  const hpRain = wxOf({ look: 'hotpot', style: 'hotpot', game: { weather: 'rain' } });
  assert.ok(hpRain.lamps && hpRain.wet && hpRain.fall === 'rain' && hpRain.light.every((x) => x < 0.6));
});
