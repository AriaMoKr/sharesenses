import test from 'node:test';
import assert from 'node:assert/strict';
import { nearness } from '../public/js/depth.js';
import { turned } from '../public/js/pin.js';
import { createSteady } from '../public/js/steady.js';
import { level, times } from '../public/js/turns.js';

const [COLS, ROWS] = [72, 45];
const lens = [1.5, 2.4, 0.01, -0.02];
const still = { at: [0, 0, 0], q: level(0), lens };
/** The same each time, and as good as chance. */
function chance(seed = 1) {
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return () => Math.sqrt(-2 * Math.log(next())) * Math.cos(2 * Math.PI * next());
}
/** A depth map by how far ahead each cell's thing is, m. @param {(way: number[], c: number, r: number) => number} far */
function map(far) {
  const levels = new Uint16Array(COLS * ROWS);
  for (let i = 0; i < levels.length; i++) {
    const [c, r] = [i % COLS, Math.floor(i / COLS)];
    levels[i] = Math.round(500 / far([((2 * (c + 0.5)) / COLS - 1 + lens[2]) / lens[0], (1 - (2 * (r + 0.5)) / ROWS + lens[3]) / lens[1], -1], c, r));
  }
  return { cols: COLS, rows: ROWS, levels };
}
/** How far a wall 2.5 m off, 0.6 m to the left and 1.2 m below are, from anywhere: the first one the way leads to. */
const room = ({ at, q }) => (way) => {
  const [x, y, z] = turned(q, way);
  return Math.min(...[[-0.6 - at[0], x], [-1.2 - at[1], y], [-2.5 - at[2], z]].map(([to, by]) => (to / by > 0 ? to / by : Infinity)));
};
const metres = ({ levels }) => Array.from(levels, (l) => 1 / nearness(l));
const mean = (a) => a.reduce((sum, x) => sum + x, 0) / a.length;

test('in a room that stands still, the depth wavers much less than it was measured', () => {
  const normal = chance();
  const steady = createSteady();
  const [measured, given] = [[], []];
  for (let i = 0; i < 90; i++) {
    const raw = map(() => 2 * (1 + 0.025 * normal()));
    const out = steady.take(raw, still);
    if (i < 30) continue;
    measured.push(metres(raw)[1000]);
    given.push(metres(out)[1000]);
  }
  // From one picture to the next, which is what shows.
  const wavers = (a) => mean(a.slice(1).map((x, i) => Math.abs(x - a[i])));
  assert.ok(wavers(given) < 0.45 * wavers(measured), `${wavers(given)} of ${wavers(measured)}`);
  assert.ok(Math.abs(mean(given) - 2) < 0.02);
  assert.ok(steady.wobble > 0.015 && steady.wobble < 0.035, `${steady.wobble}`);
});

test('carried about, turned and tipped, it stays right', () => {
  const steady = createSteady();
  for (let i = 0; i < 90; i++) {
    const t = i / 30;
    const camera = { at: [0.3 * Math.sin(2 * t), 0.1 * Math.sin(3 * t), 0.4 * Math.sin(t)], q: times(level(0.4 * Math.sin(2 * t)), [Math.sin(0.1 * Math.sin(3 * t)), 0, 0, Math.cos(0.1 * Math.sin(3 * t))]), lens };
    const exact = map(room(camera));
    const [is, was] = [metres(steady.take(exact, camera)), metres(exact)];
    const off = is.map((x, k) => Math.abs(x / was[k] - 1)).sort((a, b) => a - b);
    assert.ok(off[off.length >> 1] < 0.005 && off[Math.floor(off.length * 0.98)] < 0.03, `${off[Math.floor(off.length * 0.98)]} at ${i}`);
  }
});

test('an edge that trembles by a cell flickers less, and stays where it is', () => {
  const normal = chance(5);
  const steady = createSteady();
  let [raw, out, before] = [0, 0, null];
  for (let i = 0; i < 200; i++) {
    const edge = 36 + Math.round(normal() * 0.8);
    const measured = map((_, c) => (c < edge ? 1 : 3));
    const given = steady.take(measured, still);
    const sides = [measured, given].map((m) => metres(m).slice(20 * COLS, 21 * COLS).map((x) => x < 2));
    if (before && i > 20) [raw, out] = sides.map((s, k) => [raw, out][k] + s.filter((x, c) => x !== before[k][c]).length);
    before = sides;
    if (i > 20) assert.ok(sides[1][33] && !sides[1][39]);
  }
  assert.ok(out < 0.5 * raw, `${out} of ${raw}`);
});

test('what moves is followed: at once when it is new, and closely when it comes nearer', () => {
  const steady = createSteady();
  for (let i = 0; i < 30; i++) steady.take(map(() => 3), still);
  // Someone steps in front.
  const seen = [1, 2, 3, 4].map(() => metres(steady.take(map((_, c) => (c > 20 && c < 50 ? 1.2 : 3)), still))[20 * COLS + 35]);
  assert.ok(seen[0] > 2.9 && Math.abs(seen[2] - 1.2) < 0.02, `${seen}`);
  // And walks up to it, 1 m a second.
  let far = 1.2;
  for (let i = 0; i < 20; i++) {
    far -= 1 / 30;
    const is = metres(steady.take(map((_, c) => (c > 20 && c < 50 ? far : 3)), still))[20 * COLS + 35];
    assert.ok(Math.abs(is / far - 1) < 0.07, `${is} for ${far}`);
  }
});

test('another size of map starts anew', () => {
  const steady = createSteady();
  steady.take(map(() => 3), still);
  const small = { cols: 10, rows: 8, levels: new Uint16Array(80).fill(250) };
  assert.deepEqual(steady.take(small, still), small);
});
