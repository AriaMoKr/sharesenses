import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import { carry, fromSlider, jumped, reach, REACH, stand, toSlider, WIDTH } from '../public/js/pin.js';
import { heading, level, times } from '../public/js/turns.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const nearAll = (a, b, by = 1e-6) => b.forEach((n, i) => near(a[i], n, by));
const along = (q, x, y, z) => new Vector3(x, y, z).applyQuaternion(new Quaternion(...q));
/** How a screen's front points at the head, seen from its spot: 1 when straight at it. */
const faces = ({ spot, q }, head) => along(q, 0, 0, 1).dot(new Vector3(...head).sub(new Vector3(...spot)).normalize());

test('pointing down means the table there, and otherwise a spot some way off', () => {
  // From a hand 1.1 m up, 45° down: the table top, 0.38 m lower.
  near(reach([0, 1.1, 0], [0, -Math.SQRT1_2, -Math.SQRT1_2]), 0.38 * Math.SQRT2);
  assert.equal(reach([0, 1.1, 0], [0, 0, -1]), REACH.usual);
  assert.equal(reach([0, 1.1, 0], [0, 0.6, -0.8]), REACH.usual);
  assert.equal(reach([0, 0.75, 0], [0, -1, 0]), REACH.usual); // the hand is already at the table
  assert.ok(reach([0, 1.6, 0], [0, -0.2, -0.98]) <= 2.5); // hardly down: not across the room
});

test('the screen faces you, its lower edge level, and leans back when you look down at it', () => {
  const head = [0.3, 1.6, 0.2];
  for (const at of [[0, 0.72, -0.5], [1.4, 0.72, 0.9], [-1, 1.8, -2], [0.3, 0.1, -3]]) {
    const it = stand(at, head, level(0));
    nearAll(it.spot, at);
    near(faces(it, head), 1);
    near(along(it.q, 1, 0, 0).y, 0);
    assert.ok(along(it.q, 0, 1, 0).y > 0, 'the right way up');
  }
});

test('held by any of its points, that point stays where you hold it and the screen still faces you', () => {
  const head = [0.3, 1.6, 0.2];
  for (const at of [[0, 0.8, -0.6], [1.4, 0.9, 0.9], [-1, 1.8, -2]]) {
    for (const point of [[0, 0.2], [0.29, 0.03], [-0.29, 0.36], [-0.1, 0.1]]) {
      const it = stand(at, head, level(0), point);
      nearAll(along(it.q, ...point, 0).add(new Vector3(...it.spot)).toArray(), at);
      near(faces(it, head), 1);
      near(along(it.q, 1, 0, 0).y, 0);
      assert.ok(along(it.q, 0, 1, 0).y > 0, 'the right way up');
    }
  }
});

test('taken hold of where it already faces you, it doesn’t stir', () => {
  const head = [0.3, 1.6, 0.2];
  const it = stand([0, 0.72, -0.5], head, level(0));
  const point = [0.25, 0.3];
  const again = stand(along(it.q, ...point, 0).add(new Vector3(...it.spot)).toArray(), head, level(0), point);
  nearAll(again.spot, it.spot);
  near(Math.abs(new Quaternion(...again.q).dot(new Quaternion(...it.q))), 1);
});

test('held closer than its own size, it stays the right way up, at your hand', () => {
  const head = [0, 1.6, 0];
  for (const [at, point] of [[[0, 1.2, -0.2], [1.8, 2]], [[0, 1.1, 0.02], [0, 0.4]], [[0.1, 1.6, -0.1], [-1.9, 0.1]]]) {
    const it = stand(at, head, level(0.4), point);
    assert.ok([...it.spot, ...it.q].every(Number.isFinite));
    nearAll(along(it.q, ...point, 0).add(new Vector3(...it.spot)).toArray(), at);
    assert.ok(along(it.q, 0, 1, 0).y > -1e-9, 'not upside down');
  }
});

test('right below you, the picture’s top is away from you, whichever way you face', () => {
  const down = [Math.sin(-Math.PI / 4), 0, 0, Math.cos(-Math.PI / 4)];
  for (const yaw of [0, 1.2, -2.6]) {
    const top = along(stand([0, 0.72, 0], [0, 1.6, 0.01], times(level(yaw), down)).q, 0, 1, 0);
    near(Math.atan2(-top.x, -top.z), yaw, 0.02);
  }
});

test('a recentring is told from a head that moves', () => {
  const was = { at: [0.5, 1.6, 0.2], yaw: 3.1 };
  const after = (x, y, z, turn) => ({ at: [was.at[0] + x, was.at[1] + y, was.at[2] + z], yaw: was.yaw + turn });
  const frame = 1 / 72;
  assert.equal(jumped(was, was, frame), false);
  assert.equal(jumped(was, after(0.02, 0.01, 0.02, 0.05), frame), false); // 2 m/s, and 200° a second
  assert.equal(jumped(was, after(0, 0, 0, 0.05 - 2 * Math.PI), frame), false); // the same, past the back
  assert.equal(jumped(was, after(-0.5, 0, -0.2, 0), frame), true);
  assert.equal(jumped(was, after(0, 0, 0, -0.5), frame), true);
  assert.equal(jumped(was, was, 0.1), true); // the headset showed something else meanwhile
});

test('after a recentring the picture is where it was, as you see it', () => {
  const was = { at: [0.5, 1.6, 0.2], yaw: 0.7 };
  const now = { at: [0, 1.6, 0], yaw: 0 };
  const it = stand([0.1, 0.72, -0.4], was.at, level(0));
  const kept = carry(it, was, now);
  const seen = ({ spot, q }, { at, yaw }) => {
    const back = new Quaternion(...level(-yaw));
    return [...new Vector3(...spot).sub(new Vector3(...at)).applyQuaternion(back).toArray(), heading(q) - yaw];
  };
  nearAll(seen(kept, now), seen(it, was));
  near(kept.spot[1], 0.72);
  near(faces(kept, now.at), 1);
});

test('a slider covers its range, each step multiplying', () => {
  for (const range of [WIDTH, REACH]) {
    near(toSlider(range.least, range), 0);
    near(toSlider(range.most, range), 1);
    near(fromSlider(toSlider(range.usual, range), range), range.usual);
  }
  near(fromSlider(0.5, { least: 1, most: 16 }), 4);
});
