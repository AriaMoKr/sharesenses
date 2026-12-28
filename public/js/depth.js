// Pure: what goes with each picture in 3D: how far things are in it, and where the camera was.
//
// The tablet knows distances in a coarse grid over its picture, some 144 × 90 cells. They go as
// 1 / distance in whole steps, 2 mm at 1 m and 2 cm at 3 m, as the tablet's own errors grow too. The
// video can't carry them: what its coding does to a shade of grey would be decimetres.

/** Of these, 1 / distance in metres has so many to the unit. 0 is not known. */
const STEPS = 500;
/** Nothing is nearer than 20 cm. */
const MOST = 5 * STEPS;
/** 1 / m, for one of a grid's levels. @param {number} level */
export const nearness = (level) => level / STEPS;

/** From the picture's upper left, row by row. @typedef {{ cols: number, rows: number, levels: Uint16Array }} Grid */
/**
 * What goes with a picture.
 * @typedef {object} Taken
 * @property {number} number  0 to 255, as it is written in the picture too (strip.js)
 * @property {number} t  when, by the camera's clock, ms
 * @property {number[]} at  where the camera was, m, by a measure of its own: y is up
 * @property {number[]} q  which way it pointed, as in turns.js
 * @property {number[]} lens  [ax, ay, cx, cy]: what is x to the right, y up and z ahead of it is seen at
 *   ax · x / z - cx and ay · y / z - cy, each -1 to 1 over the picture
 * @property {Grid|null} grid  null when this picture has none of its own
 */

const within = (x, least, most) => Math.min(most, Math.max(least, x));
const side = (n) => within(Math.round(n), 8, 255);

/**
 * A grid over the picture, and which of the depth buffer's values is at each of its cells. The buffer
 * lies as the sensor does, perhaps turned against the picture, and may see more than the picture shows.
 * @param {{ width: number, height: number, matrix: ArrayLike<number> }} buffer  matrix: from places in the
 *   picture, 0 to 1 from its upper left, to places in the buffer, as WebXR gives it
 */
export function layOver({ width, height, matrix: m }) {
  const cols = side(Math.hypot(m[0] * width, m[1] * height));
  const rows = side(Math.hypot(m[4] * width, m[5] * height));
  const at = new Uint32Array(cols * rows);
  for (let i = 0; i < at.length; i++) {
    const u = ((i % cols) + 0.5) / cols;
    const v = (Math.floor(i / cols) + 0.5) / rows;
    const x = within(Math.floor((m[0] * u + m[4] * v + m[12]) * width), 0, width - 1);
    const y = within(Math.floor((m[1] * u + m[5] * v + m[13]) * height), 0, height - 1);
    at[i] = x + y * width;
  }
  return { cols, rows, at };
}

/**
 * The depth buffer's values as a grid, or null when the tablet knows none yet.
 * @param {ArrayLike<number>} values
 * @param {number} metres  what 1 of them is
 * @param {ReturnType<typeof layOver>} lay
 * @returns {Grid|null}
 */
export function gridOf(values, metres, { cols, rows, at }) {
  const levels = new Uint16Array(at.length);
  let known = 0;
  for (let i = 0; i < at.length; i++) {
    const value = values[at[i]];
    if (!(value > 0)) continue;
    levels[i] = within(Math.round(STEPS / (value * metres)), 1, MOST);
    known++;
  }
  if (!known) return null;
  if (known < at.length) fill(levels, cols);
  return { cols, rows, levels };
}

/** Gives each cell that isn't known what is beside it. @param {Uint16Array} levels @param {number} cols */
function fill(levels, cols) {
  for (let i = 0; i < levels.length; i++) if (!levels[i]) levels[i] = (i % cols && levels[i - 1]) || levels[i - cols] || 0;
  for (let i = levels.length - 1; i >= 0; i--) if (!levels[i]) levels[i] = ((i + 1) % cols && levels[i + 1]) || levels[i + cols] || 0;
}

/** Beyond this, a cell's neighbours are different things rather than one that slopes. */
const APART = 1.25;
/**
 * The tablet smooths its depth, so between a thing and what is behind it there is a slope that isn't
 * there. Each cell of it goes to the side it is nearer to, for a clean edge.
 * @param {Grid} grid @returns {Grid}
 */
export const sharpened = ({ cols, rows, levels }) => ({ cols, rows, levels: sharpen(sharpen(levels, cols), cols) });
/** @param {Uint16Array} levels @param {number} cols */
function sharpen(levels, cols) {
  const sharp = levels.slice();
  const last = levels.length - cols;
  for (let i = cols; i < last; i++) {
    const c = i % cols;
    if (!c || c === cols - 1) continue;
    let least = MOST;
    let most = 0;
    for (let j = i - cols; j <= i + cols; j += cols) {
      for (let k = j - 1; k <= j + 1; k++) {
        const level = levels[k];
        if (level < least) least = level;
        if (level > most) most = level;
      }
    }
    if (most > least * APART) sharp[i] = levels[i] - least < most - levels[i] ? least : most;
  }
  return sharp;
}

/** The middle one of a grid's levels: about how far off what the picture shows is. @param {Uint16Array} levels */
export function middle(levels) {
  const count = new Uint32Array(MOST + 1);
  for (const level of levels) count[Math.min(level, MOST)]++;
  let level = 0;
  for (let n = 0; n + count[level] <= levels.length / 2; level++) n += count[level];
  return level;
}

/**
 * How far a camera can have gone (m) and turned (radians) from where it knew how far things are, for that to
 * be of use still: about there, and in the very place.
 */
export const ABOUT = { far: 0.5, turned: 0.45 };
export const HERE = { far: 0.01, turned: 0.01 };
/** @param {{ at: number[], q: number[] }} a @param {{ at: number[], q: number[] }} b @param {{ far: number, turned: number }} by */
export function isWithin(a, b, { far, turned }) {
  const same = Math.abs(a.q.reduce((sum, n, i) => sum + n * b.q[i], 0));
  return Math.hypot(...a.at.map((n, i) => n - b.at[i])) <= far && 2 * Math.acos(Math.min(1, same)) <= turned;
}

// --- as it is sent

const VERSION = 1;
const HEADER = 56; // bytes
/** Trystero sends up to 16 kB at once; more would first have to be asked for, there and back. */
const AT_ONCE = 16_000;

/** What a cell is likely to be, from those before it: on the same slope as them, or on one side of an edge. */
function likely(levels, i, cols) {
  if (i < cols) return i ? levels[i - 1] : 0;
  const above = levels[i - cols];
  if (i % cols === 0) return above;
  const left = levels[i - 1];
  const corner = levels[i - cols - 1];
  if (corner >= Math.max(left, above)) return Math.min(left, above);
  if (corner <= Math.min(left, above)) return Math.max(left, above);
  return left + above - corner;
}

/** All that a stream gives, but no more than `most` bytes, or null. @param {ReadableStream<Uint8Array>} stream @param {number} most */
async function all(stream, most) {
  const bytes = new Uint8Array(most);
  let size = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return bytes.subarray(0, size);
    if (size + value.length > most) {
      reader.cancel().catch(() => {});
      return null;
    }
    bytes.set(value, size);
    size += value.length;
  }
}

/** Puts bytes through a (de)compressor. @param {CompressionStream|DecompressionStream} through @param {Uint8Array} bytes @param {number} most */
function put(through, bytes, most) {
  const writer = through.writable.getWriter();
  // What goes wrong with them shows where they are read.
  writer.write(/** @type {any} */ (bytes)).catch(() => {});
  writer.close().catch(() => {});
  return all(through.readable, most);
}

/** @param {Taken} taken @returns {Promise<Uint8Array>} */
export async function pack({ number, t, at, q, lens, grid }) {
  const header = new DataView(new ArrayBuffer(HEADER));
  header.setUint8(1, number);
  header.setUint8(2, grid?.cols ?? 0);
  header.setUint8(3, grid?.rows ?? 0);
  [...at, ...q, ...lens].forEach((n, i) => header.setFloat32(4 + 4 * i, n, true));
  header.setFloat64(48, t, true);
  // Whatever doesn't fit goes in coarser steps.
  for (let coarser = 0; ; coarser++) {
    header.setUint8(0, VERSION | (coarser << 4));
    if (!grid) return new Uint8Array(header.buffer);
    const levels = coarser ? grid.levels.map((level) => Math.max(1, level >> coarser)) : grid.levels;
    const n = levels.length;
    const bytes = new Uint8Array(2 * n); // the lower bytes, then the upper, which are mostly 0
    for (let i = 0; i < n; i++) {
      const off = levels[i] - likely(levels, i, grid.cols);
      const unsigned = off < 0 ? -2 * off - 1 : 2 * off;
      bytes[i] = unsigned & 255;
      bytes[n + i] = unsigned >> 8;
    }
    const small = /** @type {Uint8Array} */ (await put(new CompressionStream('deflate-raw'), bytes, 3 * n + 64));
    if (HEADER + small.length > AT_ONCE && coarser < 6) continue;
    const message = new Uint8Array(HEADER + small.length);
    message.set(new Uint8Array(header.buffer));
    message.set(small, HEADER);
    return message;
  }
}

/** A message as it came, or null when it isn't one. @param {unknown} data @returns {Promise<Taken|null>} */
export async function unpack(data) {
  const message = data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : null;
  if (!message || message.length < HEADER || (message[0] & 15) !== VERSION) return null;
  const header = new DataView(message.buffer, message.byteOffset, HEADER);
  const numbers = Array.from({ length: 11 }, (_, i) => header.getFloat32(4 + 4 * i, true));
  const [at, q, lens] = [numbers.slice(0, 3), numbers.slice(3, 7), numbers.slice(7)];
  const t = header.getFloat64(48, true);
  const length = Math.hypot(...q);
  if (![...numbers, t].every(Number.isFinite) || Math.abs(length - 1) > 0.01 || !(lens[0] > 0.1 && lens[1] > 0.1)) return null;
  const [coarser, number, cols, rows] = [message[0] >> 4, message[1], message[2], message[3]];
  const taken = { number, t, at, q: q.map((n) => n / length), lens };
  if (!cols || !rows) return { ...taken, grid: null };
  const n = cols * rows;
  const bytes = await put(new DecompressionStream('deflate-raw'), message.subarray(HEADER), 2 * n).catch(() => null);
  if (bytes?.length !== 2 * n) return null;
  const levels = new Uint16Array(n);
  for (let i = 0; i < n; i++) {
    const unsigned = bytes[i] | (bytes[n + i] << 8);
    levels[i] = likely(levels, i, cols) + (unsigned & 1 ? -(unsigned + 1) / 2 : unsigned / 2);
  }
  return { ...taken, grid: { cols, rows, levels: levels.map((level) => within(level << coarser, 1, MOST)) } };
}
