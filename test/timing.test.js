import test from 'node:test';
import assert from 'node:assert/strict';
import { createTiming, slide } from '../public/js/timing.js';
import { level, times } from '../public/js/turns.js';

const near = (a, b, by) => assert.ok(a !== null && Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
/** The same numbers each run. */
const random = (seed) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** A wall's brightness, anywhere along it. */
const wall = (() => {
  const r = random(7);
  const waves = Array.from({ length: 14 }, () => [0.01 + r() * 0.35, r() * 7, 0.01 + r() * 0.02]);
  return (x) => 0.4 + waves.reduce((sum, [f, p, a]) => sum + a * Math.sin(f * x + p), 0);
})();
const look = (from, brighter = 0) => Float32Array.from({ length: 160 }, (_, i) => wall(i - from) + brighter);

test('how far the picture slid, to a fraction of a sample', () => {
  for (const by of [0, 0.4, -1.7, 6.3, -12, 21.5]) near(slide(look(0), look(by)), by, 0.12);
  near(slide(look(0), look(3, 0.1)), 3, 0.12); // and the exposure changed
});

test('it says when it can’t tell', () => {
  const blank = new Float32Array(160).fill(0.5);
  assert.equal(slide(blank, blank), null);
  assert.equal(slide(look(0), look(70)), null);
});

const tip = (by) => [Math.sin(by / 2), 0, 0, Math.cos(by / 2)];
/** Someone carrying the camera about: where it points at time t, ms. */
const carried = (t) => times(level(0.5 * Math.sin(t / 640) + 0.2 * Math.sin(t / 233 + 1)), tip(0.12 * Math.sin(t / 410 + 2)));
/** Frames of it, taken `lag` before they say, seen with some noise. */
function watch(timing, pointed, lag, { frames = 90, noise = 0.004, seed = 3 } = {}) {
  const r = random(seed);
  const yawPitch = (t) => {
    const [x, y, z, w] = pointed(t);
    return [Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)), Math.asin(-2 * (y * z - w * x))];
  };
  for (let i = 1; i <= frames; i++) {
    const [from, to] = [5000 + i * 40, 5040 + i * 40];
    const [a, b] = [yawPitch(from - lag), yawPitch(to - lag)];
    timing.add({ from, to, right: b[0] - a[0] + noise * (r() - 0.5), down: b[1] - a[1] + noise * (r() - 0.5) });
  }
}

/** Asked with every frame, as the page does, until it has been through all delays. */
const settle = (timing, pointed) => {
  let lag = null;
  for (let i = 0; i < 12; i++) lag = timing.find(pointed);
  return lag;
};

test('it finds how much earlier the frames were taken', () => {
  for (const lag of [0, 35, 60, 118, 190, -30]) {
    const timing = createTiming();
    watch(timing, carried, lag);
    near(settle(timing, carried), lag, 4);
  }
});

test('through a poor view too: things moving in it, and steps as one walks', () => {
  const timing = createTiming();
  watch(timing, carried, 70, { noise: 0.03 });
  near(settle(timing, carried), 70, 20);
});

test('three seconds of a slow, wide swing will do, and more of it does better', () => {
  const swung = (t) => times(level(0.52 * Math.sin(t / 640)), tip(0.14 * Math.sin(t / 400)));
  /** How far off the answers are, on average, for the same swing seen with other noise. */
  const off = (parts) => {
    const all = Array.from({ length: 12 }, (_, i) => {
      const timing = createTiming();
      let lag = null;
      for (let part = 0; part < parts; part++) {
        watch(timing, swung, 45, { frames: 75, noise: 0.01, seed: 1 + i + 100 * part });
        lag = settle(timing, swung);
      }
      assert.notEqual(lag, null);
      return lag - 45;
    });
    return Math.sqrt(all.reduce((sum, x) => sum + x * x, 0) / all.length);
  };
  const [first, later] = [off(1), off(5)];
  assert.ok(first < 12, `${first}`);
  assert.ok(later < 6 && later < first, `${later} after ${first}`);
});

test('held still, or turned evenly, it doesn’t guess', () => {
  for (const pointed of [() => level(1), (t) => level(t / 2000)]) {
    const timing = createTiming();
    watch(timing, pointed, 60);
    assert.equal(settle(timing, pointed), null);
  }
  const few = createTiming();
  watch(few, carried, 60, { frames: 10 });
  assert.equal(settle(few, carried), null);
});

test('one odd answer changes nothing, and another camera starts afresh', () => {
  const timing = createTiming();
  for (const [lag, seed] of [[60, 1], [60, 2], [60, 3], [170, 4]]) {
    watch(timing, carried, lag, { seed });
    settle(timing, carried);
  }
  near(settle(timing, carried), 60, 4);
  timing.clear();
  assert.equal(settle(timing, carried), null);
});
