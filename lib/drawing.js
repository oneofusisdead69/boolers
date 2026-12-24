// Drawings made on a phone's pad (Big Tom's final, Gingerbread Judge's cookies): checking what a
// phone sent, linking to it, and making PNGs by hand for bots (games run in the browser too, so no
// Node-only zlib or Buffer here).
//
// A drawing arrives as a PNG data URL. Once it's to be shown, phones fetch it once as an image
// (server.js /drawing/<code>/<key>/<i>, from the game's drawing(room, key, i)) rather than it
// riding along with every update. Pass and play has no server to fetch from: there the view hands
// the data URL itself (src).

const MAX_IMAGE = 300 * 1000; // characters of a PNG data URL

// A PNG data URL a phone sent, small enough to keep. (The base64 has to start with a PNG's
// signature: "iVBORw0KGgo".)
const isImage = (s, max = MAX_IMAGE) => typeof s === 'string' && s.length <= max
  && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*=*$/.test(s);

// Where a phone gets drawing `i` of the set keyed `key`: a link to the server, or (pass and play,
// whose rooms are all called LOCAL: online codes are four letters) the image itself.
const src = (room, key, i, image) => (room.code === 'LOCAL' ? image : `/drawing/${room.code}/${key}/${i}`);

// A fresh key for a set of drawings, so a phone never shows one it cached from an earlier set.
const newKey = () => Math.random().toString(36).slice(2, 10);

// ---------- PNGs by hand ----------

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const append = (out, list) => { for (const b of list) out.push(b); return out; };
function chunk(out, type, data) {
  const body = append([...type].map((ch) => ch.charCodeAt(0)), data);
  append(out, u32(data.length));
  append(out, body);
  append(out, u32(crc32(body)));
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function base64(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b = 0, c = 0] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | (b << 8) | c;
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}

// zlib with the data in uncompressed blocks (bots' drawings are small), and its Adler-32.
function zlibStored(raw) {
  const out = [0x78, 0x01];
  if (!raw.length) append(out, [0x01, 0, 0, 0xff, 0xff]);
  for (let at = 0; at < raw.length; at += 65535) {
    const len = Math.min(65535, raw.length - at);
    append(out, [at + len >= raw.length ? 1 : 0, len & 255, len >> 8, ~len & 255, (~len >> 8) & 255]);
    for (let i = at; i < at + len; i++) out.push(raw[i]);
  }
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  return append(out, u32(((s2 << 16) | s1) >>> 0));
}

// A PNG as a data URL. `rows` are the image's scanlines, each already packed into bytes for its
// bit depth and colour type (0 greyscale, 3 palette). `palette` is [[r, g, b], ...] for colour type
// 3; `alpha` is the opacity of the first few palette entries (the rest are opaque).
function png({ width, height, bitDepth = 8, colorType = 0, rows, palette = null, alpha = null }) {
  const raw = [];
  for (const row of rows) { raw.push(0); append(raw, row); } // (no filter)
  const bytes = [137, 80, 78, 71, 13, 10, 26, 10];
  chunk(bytes, 'IHDR', [...u32(width), ...u32(height), bitDepth, colorType, 0, 0, 0]);
  if (palette) chunk(bytes, 'PLTE', palette.flat());
  if (alpha) chunk(bytes, 'tRNS', alpha);
  chunk(bytes, 'IDAT', zlibStored(raw));
  chunk(bytes, 'IEND', []);
  return `data:image/png;base64,${base64(bytes)}`;
}

module.exports = { MAX_IMAGE, isImage, src, newKey, png, crc32 };
