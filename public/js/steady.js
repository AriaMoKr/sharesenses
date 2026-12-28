// Pure: keeps the depth steady. The tablet works its depth out anew for each picture, a little different
// each time, and shown as it comes, surfaces shimmer and edges flicker. But nearly everything in a room
// stands still. So each distance is weighed against what was known of the same place a moment ago, seen
// from where the camera is now.
//
// Small differences are the tablet's, and are evened out. Larger ones mean that something moves, and count
// the more the larger they are. And where there is suddenly something else altogether, as at an edge that
// trembles, it has to be there for a few pictures before it's believed, unless the camera has moved past
// the edge.
import { turned } from './pin.js';
import { times } from './turns.js';

/** At most, what is known weighs as much as so many pictures. */
const SURE = 15;
/** It's let go of after so many pictures more against it than for it. More, and what moves trails its edges. */
const PATIENCE = 2;
/** Beyond this it isn't the same thing: 0.15 is 15% nearer or farther. */
const OTHER = 0.15;
/** How large the tablet's own differences are taken to be, at least and at most. */
const WOBBLE = { least: 0.02, most: 0.08 };
/** A level is so many steps of 1 / m, as depth.js has them. */
const STEPS = 500;

/** @typedef {import('./depth.js').Grid} Grid */
/** What is known, in levels, how sure that is and how much in doubt. @typedef {{ cols: number, rows: number, near: Float32Array, sure: Uint8Array, doubt: Uint8Array }} Known */

export function createSteady() {
  /** @type {Known|null} */
  let known = null;
  /** The one before that, to be written over. @type {Known|null} */
  let spare = null;
  /** Where the camera was then. @type {{ at: number[], q: number[], lens: number[] }|null} */
  let then = null;
  let wobble = WOBBLE.least;
  const fits = (k, cols, rows) => (k?.cols === cols && k.rows === rows ? k : null);

  return {
    /** How much a distance differs from what was known of it, as a rule: 0.02 is 2%. */
    get wobble() {
      return wobble;
    },
    /**
     * Gives a depth map back steadier.
     * @param {Grid} grid  as it was measured
     * @param {{ at: number[], q: number[], lens: number[] }} camera  where it was, as in depth.js
     * @returns {Grid}
     */
    take({ cols, rows, levels }, { at, q, lens }) {
      const n = cols * rows;
      const before = fits(known, cols, rows);
      const now = fits(spare, cols, rows) ?? { cols, rows, near: new Float32Array(n), sure: new Uint8Array(n), doubt: new Uint8Array(n) };
      if (before && then) wobble = weigh(levels, before, now, then, { at, q, lens }, wobble);
      else {
        now.near.set(levels);
        now.sure.fill(1);
        now.doubt.fill(0);
      }
      [spare, known, then] = [known, now, { at, q, lens }];
      const steady = new Uint16Array(n);
      for (let i = 0; i < n; i++) steady[i] = Math.max(1, now.near[i] + 0.5);
      return { cols, rows, levels: steady };
    },
  };
}

/** Works out what is known now. Gives back how much the distances differ, as a rule. */
function weigh(levels, before, now, then, { at, q, lens }, wobble) {
  const { cols, rows, near, sure, doubt } = now;
  // From where the camera is to where it was: a turn, here as a matrix, and a step.
  const back = [-then.q[0], -then.q[1], -then.q[2], then.q[3]];
  const [x, y, z, w] = times(back, q);
  const [tx, ty, tz] = turned(back, at.map((a, i) => a - then.at[i]));
  const [r00, r01, r02] = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)];
  const [r10, r11, r12] = [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)];
  const [r20, r21, r22] = [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  const [ax, ay, cx, cy] = lens;
  const [bx, by, dx, dy] = then.lens;

  /**
   * How much nearer the thing was that is so near in this cell: 0 is just as near. NaN where it wasn't in
   * the picture. `cell` is then the one it was in.
   */
  let cell = 0;
  const nearer = (right, up, level) => {
    // The way there, in proportion to its distance: so the step shrinks as that grows.
    const by1 = level / STEPS;
    const far = r22 - r20 * right - r21 * up - tz * by1;
    if (far < 0.05) return NaN;
    const u = ((bx * (r00 * right + r01 * up - r02 + tx * by1)) / far - dx + 1) * 0.5 * cols - 0.5;
    const v = (1 + dy - (by * (r10 * right + r11 * up - r12 + ty * by1)) / far) * 0.5 * rows - 0.5;
    if (!(u > -0.5 && v > -0.5 && u < cols - 0.5 && v < rows - 0.5)) return NaN;
    cell = Math.round(u) + Math.round(v) * cols;
    // Between the cells, where they are of one surface.
    let was = before.near[cell];
    const c = Math.floor(u);
    const r = Math.floor(v);
    if (c >= 0 && r >= 0 && c < cols - 1 && r < rows - 1) {
      const i = c + r * cols;
      const n00 = before.near[i];
      const n10 = before.near[i + 1];
      const n01 = before.near[i + cols];
      const n11 = before.near[i + cols + 1];
      if (Math.max(n00, n10, n01, n11) < 1.2 * Math.min(n00, n10, n01, n11)) was = (n00 * (c + 1 - u) + n10 * (u - c)) * (r + 1 - v) + (n01 * (c + 1 - u) + n11 * (u - c)) * (v - r);
    }
    return (was * far) / level - 1;
  };

  let sum = 0;
  let count = 0;
  for (let r = 0, i = 0; r < rows; r++) {
    const up = (1 - (2 * (r + 0.5)) / rows + cy) / ay;
    for (let c = 0; c < cols; c++, i++) {
      const right = ((2 * (c + 0.5)) / cols - 1 + cx) / ax;
      const level = levels[i];
      const off = nearer(right, up, level);
      const size = Math.abs(off);
      if (size < OTHER) {
        const s = Math.min(SURE, before.sure[cell] + 1);
        const k = size / (3 * wobble);
        near[i] = level * (1 + (off * (1 - 1 / s)) / (1 + k * k));
        sure[i] = s;
        doubt[i] = Math.max(0, before.doubt[cell] - 1);
        sum += size;
        count++;
        continue;
      }
      // Something else, or not seen before.
      near[i] = level;
      sure[i] = 1;
      doubt[i] = 0;
      if (!(size >= OTHER) || before.doubt[cell] >= PATIENCE || before.sure[cell] < 3) continue;
      const [s, d, was] = [before.sure[cell], before.doubt[cell], level * (1 + off)];
      // Would what was known still be seen in this cell? If not, the camera has moved past an edge.
      if (!(Math.abs(nearer(right, up, was)) < OTHER)) continue;
      near[i] = was;
      sure[i] = s;
      doubt[i] = d + 1;
    }
  }
  if (!count) return wobble;
  return wobble + (Math.min(WOBBLE.most, Math.max(WOBBLE.least, sum / count)) - wobble) * 0.1;
}
