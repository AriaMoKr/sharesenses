import test from 'node:test';
import assert from 'node:assert/strict';
import { ACROSS, createTrail, depthsAlong, inRoom, LEAST_SHIFT, packPoint, placeOf, pointAt, pointInto, readPoint, seenBy, SHIFTS, SPOTS } from '../public/js/point.js';
import { level, times } from '../public/js/turns.js';

const near = (a, b, by, what) => a.forEach((n, i) => assert.ok(Math.abs(n - b[i]) <= by, `${what ?? ''} ${a} is not ${b}`));
const APART = 0.0637;
const VIEW = { eyes: [[-APART / 2, 0, 0], [APART / 2, 0, 0]], off: [0, 0, 0], distance: 4, size: 1, wide: 0.732, high: 0.549, apart: APART };
const down = (angle) => [-Math.sin(angle / 2), 0, 0, Math.cos(angle / 2)];

/** What a shift for 1 m ahead is in points of matching.js. */
const POINT = (2 * VIEW.wide) / ACROSS;
/** A ray from a hand to a place. */
const ray = (from, to) => ({ from, way: to.map((n, i) => (n - from[i]) / Math.hypot(...to.map((m, k) => m - from[k]))) });
const away = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));

test('an eye sees a place where its camera did', () => {
  near(seenBy([0.3, -0.2, -1], [0, 0, 0], VIEW), [0.3, -0.2], 1e-9);
  near(seenBy([0.3, -0.2, -1], [0.1, 0, 0], VIEW), [0.2, -0.2], 1e-9);
  assert.equal(seenBy([0, 0, 1], [0, 0, 0], VIEW), null);
  // How far off the picture hangs doesn't change that, but its size does.
  near(seenBy([0.3, -0.2, -1], [0, 0, 0], { ...VIEW, distance: 9 }), [0.3, -0.2], 1e-9);
  near(seenBy([0.3, -0.2, -1], [0, 0, 0], { ...VIEW, size: 2 }), [0.15, -0.1], 1e-9);
  // Walked off to the right by 1 m, straight ahead is another part of a picture that hangs 4 m away.
  near(seenBy([0, 0, -1], [0, 0, 0], { ...VIEW, off: [1, 0, 0] }), [0.25, 0], 1e-9);
});

test('a place the two cameras see is where they say', () => {
  const place = [0.2, -0.3, -1.5];
  const [left, right] = VIEW.eyes.map((eye) => seenBy(place, eye, VIEW));
  near(placeOf(left, left[0] - right[0], APART), place, 1e-9);
  assert.equal(placeOf([0, 0], 0, APART)[2], -15, 'no shift is far away');
});

const HAND = [0.2, -0.35, -0.1];

test('a ray goes across the picture, from near you to far off', () => {
  const cup = [-0.1, -0.3, -0.9];
  const pointed = pointInto(ray(HAND, cup), VIEW);
  assert.equal(pointed.spots.length, 2 * SPOTS);
  assert.ok(pointed.spots.every((n) => n >= 0 && n <= 1));
  near(pointed.place(away(HAND, cup)), cup, 1e-9, 'what is on it');
  // Its way is a straight line there, and always goes on.
  const at = (i) => [...pointed.spots.slice(2 * i, 2 * i + 2)];
  const [a, b, c] = [at(0), at(40), at(SPOTS - 1)];
  assert.ok(Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-5);
  for (let i = 1; i < SPOTS; i++) assert.ok(at(i)[1] > at(i - 1)[1]);
  // Pointing behind you, there is none.
  assert.equal(pointInto({ from: HAND, way: [0, 0, 1] }, VIEW), null);
});

/** What is along a ray's way, where something so far ahead is seen at each spot, by a function of where that is in the left picture. */
function seeing(pointed, ahead) {
  const shifts = Float32Array.from({ length: SPOTS }, (_, i) => APART / ahead((pointed.spots[2 * i] - 0.5) * 2 * VIEW.wide, (pointed.spots[2 * i + 1] - 0.5) * 2 * VIEW.high) / POINT);
  return { shifts, agree: new Float32Array(SPOTS).fill(0.9), fits: (spot, shift) => (Math.abs(shift - shifts[spot]) < 2 ? 0.9 : 0.1) };
}

test('it meets the first thing it comes to', () => {
  // A wall 3 m ahead.
  const on = [-0.5, 0.2, -3];
  const at = pointInto(ray(HAND, on), VIEW);
  assert.ok(Math.abs(at.meets(seeing(at, () => 3)) - away(HAND, on)) < 0.02);
  // Before it a box, 1 m ahead, that the ray runs into.
  const box = [-0.1, -0.2, -1];
  const into = pointInto(ray(HAND, box), VIEW);
  assert.ok(Math.abs(into.meets(seeing(into, (x) => (x < 0.02 ? 1 : 3))) - away(HAND, box)) < 0.01);
});

test('past the edge of a thing it goes on behind that, and to where it comes out', () => {
  const on = [-0.9, 0.3, -3];
  const at = pointInto(ray(HAND, on), VIEW);
  // A post stands before its way, much nearer than it is there.
  const behind = seeing(at, (x) => (x > -0.2 && x < -0.05 ? 0.5 : 3));
  assert.ok(Math.abs(at.meets(behind) - away(HAND, on)) < 0.03);
  // Behind something it doesn't come out from, that is where it goes out of sight.
  const gone = at.place(at.meets(seeing(at, (x) => (x < -0.1 ? 0.5 : 3))));
  assert.ok(Math.abs((gone[0] + APART / 2) / -gone[2] + 0.1) < 0.01, String(gone));
  // Beside its edge the one camera sees what the other doesn't, and the distances there are made up in between.
  const made = seeing(at, (x) => (x > -0.2 && x < -0.05 ? 0.5 : x >= -0.05 && x < 0 ? 1.2 : 3));
  assert.ok(Math.abs(at.meets({ ...made, fits: (spot, shift) => (made.shifts[spot] * POINT > 0.04 ? 0.2 : made.fits(spot, shift)) }) - away(HAND, on)) < 0.03);
  // On a bare wall there's nothing to agree about, and it's met all the same.
  const bare = seeing(at, () => 3);
  assert.ok(Math.abs(at.meets({ ...bare, agree: new Float32Array(SPOTS), fits: () => 0 }) - away(HAND, on)) < 0.03);
  // And with nothing on its way, it's as far as it goes.
  assert.ok(at.meets(seeing(at, () => 1e6)) > 14);
});

test('at a flat picture, how far off a thing is comes from its shift there', () => {
  for (const x of [0.1, -0.7, 0.72]) {
    const pointed = pointAt([x, 0.2], VIEW);
    const far = pointed.meets(seeing(pointed, (at) => (Math.abs(at - x) < 0.05 ? 1.25 : 4)));
    assert.ok(Math.abs(far - 1.25) < 0.01, `${x}: ${far}`);
    const [px, py, pz] = pointed.place(far);
    near([(px + APART / 2) / -pz, py / -pz, -pz], [x, 0.2, far], 1e-9);
  }
});

/** An answer of matching.js, from how well the two pictures agree for each spot and shift, in points. */
function answer(alike) {
  const read = new Uint8Array(SPOTS * SHIFTS * 4);
  for (let s = 0; s < SHIFTS; s++) for (let i = 0; i < SPOTS; i++) read[(s * SPOTS + i) * 4] = Math.round((alike(i, s + LEAST_SHIFT) / 2 + 0.5) * 255);
  return read;
}
const top = (at, where, width = 2) => Math.exp(-(((at - where) / width) ** 2));

test('the distances along the way fit the pictures, and each other', () => {
  // Something slanted, then a thing far before it; and a spot that agrees better elsewhere, by chance.
  const is = (i) => (i < 60 ? 10.4 + 0.2 * i : 70);
  const { shifts, agree } = depthsAlong(answer((i, s) => Math.max(0.9 * top(s, is(i)), i === 30 ? 0.98 * top(s, 90) : 0)));
  for (let i = 0; i < SPOTS; i++) assert.ok(Math.abs(shifts[i] - is(i)) < 0.4, `${i}: ${shifts[i]}, and not ${is(i)}`);
  assert.ok(agree[10] > 0.8);
});

test('where there is nothing to tell by, it is as beside that', () => {
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const { shifts } = depthsAlong(answer((i, s) => (i > 20 && i < 70 ? 0.1 * random() : 0.95 * top(s, 25))));
  for (let i = 0; i < SPOTS; i++) assert.ok(Math.abs(shifts[i] - 25) < 6, `${i}: ${shifts[i]}`);
});

test('only what is a pointer is taken for one', () => {
  const its = readPoint(packPoint(1234.5, [0.1, -0.2, -1], true));
  assert.deepEqual(its, { t: 1234.5, place: [0.1, -0.2, -1], held: true });
  assert.equal(readPoint(new Uint8Array(packPoint(1, [0, 0, -1], false).buffer)).held, false);
  for (const bad of [null, 'x', new Uint8Array(40), new Uint8Array(39), packPoint(NaN, [0, 0, -1], true), packPoint(1, [0, 0, 1], true), packPoint(1, [0, 900, -1], true)]) assert.equal(readPoint(bad), null);
});

test('the head was somewhere between two steps', () => {
  const trail = createTrail();
  assert.equal(trail.at(5), null);
  trail.add(100, [0, 1.6, 0], level(0));
  trail.add(120, [0.1, 1.6, 0], level(0.2));
  trail.add(110, [9, 9, 9], level(3)); // late: the time only goes on
  assert.equal(trail.at(99), null);
  const { at, q } = trail.at(110);
  near(at, [0.05, 1.6, 0], 1e-9);
  near(q, level(0.1), 1e-4);
  near(trail.at(500).at, [0.1, 1.6, 0], 1e-9, 'since then it is where it was');
  trail.add(9000, [0, 0, 0], level(0));
  assert.equal(trail.at(120), null, 'long ago is forgotten');
  trail.clear();
  assert.equal(trail.at(9000), null);
});

test('and the place is where it was in the room, whatever the head does since', () => {
  // Facing left (to -x) at 1.6 m, with cameras that sit 6 cm before the eyes and look 11 degrees down.
  const head = { at: [1, 1.6, 2], q: level(Math.PI / 2) };
  const a = (11 * Math.PI) / 180;
  const cameras = { sits: [0, -0.02, -0.06], looks: down(a) };
  near(inRoom(head, cameras, [0, 0, -1]), [1 - 0.06 - Math.cos(a), 1.6 - 0.02 - Math.sin(a), 2], 1e-9);
  near(inRoom(head, { sits: [0, 0, 0], looks: level(0) }, [0.5, 0, -1]), [0, 1.6, 1.5], 1e-9);
  near(times(down(a), down(-a)), [0, 0, 0, 1], 1e-12);
});
