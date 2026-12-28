import test from 'node:test';
import assert from 'node:assert/strict';
import { ABOUT, gridOf, HERE, isWithin, layOver, middle, nearness, pack, sharpened, unpack } from '../public/js/depth.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const nearAll = (a, b, by) => {
  assert.equal(a.length, b.length);
  a.forEach((n, i) => near(n, b[i], by));
};
/** From places in the picture to places in the buffer, as WebXR writes it: x' = a u + c v + e, y' = b u + d v + f. */
const matrix = (a, b, c, d, e, f) => [a, b, 0, 0, c, d, 0, 0, 0, 0, 1, 0, e, f, 0, 1];
const SAME = matrix(1, 0, 0, 1, 0, 0);

const taken = { number: 200, t: 123456.789, at: [0.5, 1.25, -3], q: [0, 0.6, 0, 0.8], lens: [1.5, 2.4, 0.01, -0.02] };
/** A room as the tablet might see it: a slope down to a wall, with something nearer in front of it. */
function room(cols = 144, rows = 90) {
  const values = new Uint16Array(cols * rows);
  for (let i = 0; i < values.length; i++) {
    const [c, r] = [i % cols, Math.floor(i / cols)];
    values[i] = Math.min(3200, 45_000 / Math.max(1, r - 20)) + 6 * Math.sin(c * 1.7 + r * 2.9);
    if (Math.hypot(c - 50, r - 40) < 14) values[i] = 900 + 3 * Math.sin(c + r);
  }
  return values;
}

test('a grid lies over the part of the buffer the picture shows', () => {
  // A 16:9 sensor behind a 16:10 screen: a twentieth is cut off at either side.
  const { cols, rows, at } = layOver({ width: 160, height: 90, matrix: matrix(0.9, 0, 0, 1, 0.05, 0) });
  assert.deepEqual([cols, rows], [144, 90]);
  assert.equal(at[0], 8);
  assert.equal(at[143], 151);
  assert.equal(at[at.length - 1], 151 + 89 * 160);
});

test('and turned, when the tablet is held upright', () => {
  // The picture's top is the buffer's right side: going right in it goes down in the buffer.
  const { cols, rows, at } = layOver({ width: 160, height: 90, matrix: matrix(0, 1, -1, 0, 1, 0) });
  assert.deepEqual([cols, rows], [90, 160]);
  assert.equal(at[0], 159);
  assert.equal(at[89], 159 + 89 * 160);
  assert.equal(at[at.length - 1], 0 + 89 * 160);
});

test('distances come out as they went in, finer near by', () => {
  const lay = layOver({ width: 16, height: 9, matrix: SAME });
  for (const [mm, by] of [[300, 0.0002], [1000, 0.001], [3000, 0.01], [8000, 0.07]]) {
    const { levels } = gridOf(new Uint16Array(144).fill(mm), 0.001, lay);
    near(1 / nearness(levels[70]), mm / 1000, by);
  }
  const { levels } = gridOf(new Uint16Array(144).fill(50), 0.001, lay);
  near(1 / nearness(levels[0]), 0.2);
});

test('nothing measured is no grid, and what is missing is taken from beside it', () => {
  const lay = layOver({ width: 16, height: 9, matrix: SAME });
  const values = new Uint16Array(144);
  assert.equal(gridOf(values, 0.001, lay), null);
  values[70] = 2000;
  assert.ok(gridOf(values, 0.001, lay).levels.every((level) => level === 250));
});

test('a slope between two things becomes an edge, and one that is there stays', () => {
  const lay = layOver({ width: 16, height: 9, matrix: SAME });
  const row = [700, 700, 700, 700, 700, 700, 800, 1000, 1400, 2000, 2500, 2500, 2500, 2500, 2500, 2500];
  const { levels } = sharpened(gridOf(Uint16Array.from({ length: 144 }, (_, i) => row[i % 16]), 0.001, lay));
  const across = [...levels.subarray(64, 80)].map((level) => Math.round(1000 / nearness(level) / 100));
  assert.deepEqual([...new Set(across)], [7, 25]);
  const floor = Uint16Array.from({ length: 144 }, (_, i) => 1000 * 1.06 ** Math.floor(i / 16));
  const kept = sharpened(gridOf(floor, 0.001, lay)).levels;
  for (let r = 0; r < 9; r++) near(1 / nearness(kept[r * 16 + 8]), 1.06 ** r, 0.005);
});

test('the middle distance is that of most of the picture', () => {
  assert.equal(middle(Uint16Array.of(100, 100, 100, 900, 900)), 100);
  assert.equal(middle(Uint16Array.of(5, 200, 200, 201, 2500)), 200);
});

test('a message comes back as it was, and small enough to go at once', async () => {
  const grid = gridOf(room(), 0.001, layOver({ width: 144, height: 90, matrix: SAME }));
  const message = await pack({ ...taken, grid });
  assert.ok(message.length < 12_000, `${message.length} bytes`);
  const back = await unpack(message);
  assert.deepEqual(back.grid, grid);
  assert.deepEqual([back.number, back.t], [taken.number, taken.t]);
  for (const key of ['at', 'q', 'lens']) nearAll(back[key], taken[key]);
  // As a data channel may hand it over: a view into something larger.
  const larger = new Uint8Array(message.length + 40);
  larger.set(message, 13);
  assert.deepEqual((await unpack(larger.subarray(13, 13 + message.length))).grid, grid);
});

test('one without depth is only where the camera was', async () => {
  const message = await pack({ ...taken, grid: null });
  assert.equal(message.length, 56);
  assert.equal((await unpack(message)).grid, null);
});

test('what wouldn’t go at once goes in coarser steps', async () => {
  // The largest there is, and as rough as 8% this way and that.
  const rough = Uint16Array.from({ length: 240 * 180 }, (_, i) => 500 + ((Math.sin(i * 127.1) * 43758.5) % 1) * 40);
  const message = await pack({ ...taken, grid: { cols: 240, rows: 180, levels: rough } });
  assert.ok(message.length > 8_000 && message.length <= 16_000, `${message.length} bytes`);
  const back = await unpack(message);
  assert.ok(back.grid.levels.every((level, i) => Math.abs(level - rough[i]) < 32));
});

test('anything else is no message', async () => {
  const good = await pack({ ...taken, grid: gridOf(room(), 0.001, layOver({ width: 144, height: 90, matrix: SAME })) });
  const spoilt = (change) => {
    const bytes = good.slice();
    change(bytes, new DataView(bytes.buffer));
    return unpack(bytes);
  };
  for (const data of [undefined, null, 'depth', {}, new Uint8Array(3), new ArrayBuffer(56), good.subarray(0, 200), Float64Array.of(1, 2)]) assert.equal(await unpack(data), null);
  assert.equal(await spoilt((bytes) => (bytes[0] = 2)), null);
  assert.equal(await spoilt((bytes) => (bytes[3] = 89)), null); // a row more than it says
  assert.equal(await spoilt((bytes) => bytes.fill(255, 60, 90)), null);
  assert.equal(await spoilt((bytes, view) => view.setFloat32(4, NaN, true)), null);
  assert.equal(await spoilt((bytes, view) => view.setFloat32(28, 3, true)), null); // no direction
  assert.equal(await spoilt((bytes, view) => view.setFloat32(32, 0, true)), null); // no lens
});

test('whether a camera is still where it was, or about there', () => {
  const was = { at: [1, 2, 3], q: [0, 0.6, 0, 0.8] };
  const turned = (by) => ({ at: was.at, q: [0, Math.sin(Math.asin(0.6) + by / 2), 0, Math.cos(Math.asin(0.6) + by / 2)] });
  assert.ok(isWithin(was, { at: was.at, q: was.q.map((n) => -n) }, HERE)); // the same direction, written the other way
  assert.ok(isWithin(was, { at: [1.3, 2, 3.3], q: was.q }, ABOUT) && !isWithin(was, { at: [1.3, 2, 3.3], q: was.q }, HERE));
  assert.ok(!isWithin(was, { at: [1.4, 2, 3.4], q: was.q }, ABOUT));
  assert.ok(isWithin(was, turned(0.4), ABOUT) && !isWithin(was, turned(-0.5), ABOUT) && !isWithin(was, turned(0.02), HERE));
});
