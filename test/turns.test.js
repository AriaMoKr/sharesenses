import test from 'node:test';
import assert from 'node:assert/strict';
import { Euler, Quaternion, Vector3 } from 'three';
import { createAim, createTurns, heading, height, level, packTurn, pointing, readTurn, times, undo } from '../public/js/turns.js';

const DEG = 180 / Math.PI;
const forward = (q) => new Vector3(0, 0, -1).applyQuaternion(new Quaternion(...q));
const up = (q) => new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...q));
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const same = (a, b, by) => ['x', 'y', 'z'].forEach((k) => near(a[k], b[k], by));

test('as three’s own device controls had it, for any pose', () => {
  for (const [alpha, beta, gamma, angle] of [[0, 90, 0, 0], [30, 60, -20, 0], [200, -100, 45, 90], [359, 10, -89, 270], [77, 178, 3, 180]]) {
    const r = Math.PI / 180;
    const q = new Quaternion().setFromEuler(new Euler(beta * r, alpha * r, -gamma * r, 'YXZ'));
    q.multiply(new Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -angle * r));
    const ours = pointing({ alpha, beta, gamma }, angle);
    near(Math.abs(new Quaternion(...ours).dot(q)), 1);
  }
});

test('plain poses: held upright it looks level, flat on a table it looks down', () => {
  const upright = pointing({ alpha: 0, beta: 90, gamma: 0 });
  same(forward(upright), { x: 0, y: 0, z: -1 });
  same(up(upright), { x: 0, y: 1, z: 0 });
  same(forward(pointing({ alpha: 0, beta: 0, gamma: 0 })), { x: 0, y: -1, z: 0 });
  // Turned to the left, and tipped to look 20° down.
  near(heading(pointing({ alpha: 40, beta: 90, gamma: 0 })) * DEG, 40);
  near(forward(pointing({ alpha: 0, beta: 70, gamma: 0 })).y, -Math.sin(20 / DEG));
  // The front camera looks the other way, the same way up.
  const front = pointing({ alpha: 0, beta: 90, gamma: 0 }, 0, true);
  same(forward(front), { x: 0, y: 0, z: 1 });
  same(up(front), { x: 0, y: 1, z: 0 });
});

test('a Tab S7 on its stand, lying on its side: a real reading (2026-12-27)', () => {
  const q = pointing({ alpha: 360, beta: 0.6, gamma: -60.5 }, 90);
  // It leans back, so its back camera looks down by as much, and the picture is the right way up.
  near(Math.asin(forward(q).y) * DEG, -29.5, 0.1);
  assert.ok(up(q).y > 0.85);
});

test('no sensor, no direction', () => {
  assert.equal(pointing({ alpha: null, beta: null, gamma: null }), null);
});

test('the heading of a level direction, and of one straight up or down', () => {
  for (const yaw of [0, 1, -2.5, 3]) near(heading(level(yaw)), yaw);
  const tipped = (yaw, by) => times(level(yaw), [Math.sin(by / 2), 0, 0, Math.cos(by / 2)]);
  for (const by of [-1.2, 0.7, -Math.PI / 2, Math.PI / 2, -1.56]) near(heading(tipped(0.8, by)), 0.8);
});

test('a reading survives being sent, and nonsense doesn’t', () => {
  const sent = packTurn(1234.5, level(0.3));
  // As it arrives: bytes, perhaps in the middle of a larger buffer.
  const shifted = new Uint8Array(49);
  shifted.set(new Uint8Array(sent.buffer), 9);
  for (const got of [readTurn(sent.buffer), readTurn(shifted.subarray(9))]) {
    near(got.t, 1234.5);
    near(heading(got.q), 0.3);
  }
  for (const bad of [null, 'x', {}, new ArrayBuffer(8), packTurn(NaN, level(0)), packTurn(1, [0, 0, 0, 0]), packTurn(1, [NaN, 0, 0, 1])]) assert.equal(readTurn(bad), null);
});

/** The camera's clock is 5000 behind this one, and messages take 4 ms or more. */
const arrive = (t, held = 0) => t + 5000 + 4 + held;

test('where it pointed at a moment: between two readings, a blend', () => {
  const turns = createTurns();
  assert.equal(turns.any, false);
  for (let i = 0; i <= 60; i++) turns.add({ t: i * 16, q: level(i * 0.01) }, arrive(i * 16, i % 3 ? 25 : 0));
  assert.equal(turns.any, true);
  // Held-up messages don't move the clocks apart: right but for the quickest message's 4 ms.
  near(heading(turns.at(5000 + 4 + 480)), 0.3, 1e-3);
  near(heading(turns.at(5000 + 4 + 488)), 0.305, 1e-3);
  near(heading(turns.at(9e9)), 0.6, 1e-9);
  near(heading(turns.at(0)), 0, 1e-9);
});

test('the screen turns as the camera does, from where it was put', () => {
  const aim = createAim();
  aim.place(1);
  // The camera's own heading starts anywhere: here 2.5 to the left, and 20° down.
  const down = [Math.sin(-10 / DEG), 0, 0, Math.cos(-10 / DEG)];
  const first = aim.turn(times(level(2.5), down));
  near(heading(first), 1);
  near(forward(first).y, -Math.sin(20 / DEG));
  near(heading(aim.turn(level(2.8))), 1.3);
  // Told to hold, it levels and stays; and goes on from there.
  near(heading(aim.hold()), 1.3);
  near(forward(aim.hold()).y, 0);
  near(heading(aim.turn(level(-1))), 1.3);
  near(heading(aim.turn(level(-1.1))), 1.2);
  // The other camera, looking the other way: no jump.
  aim.loosen();
  near(heading(aim.turn(level(2))), 1.2);
  // Put in front again.
  aim.place(-2);
  near(heading(aim.turn(level(0.4))), -2);
});

/** The angle between two directions, degrees. */
const angle = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a.reduce((sum, n, i) => sum + n * b[i], 0)))) * 180) / Math.PI;
const DEGREE = Math.PI / 180;
const FRAME = 1 / 90;
/** A head's or a tablet's direction: turned to the left, then up, then tipped, in degrees. */
const way = (left, up = 0, side = 0) => times(level(left * DEGREE), times([Math.sin((up * DEGREE) / 2), 0, 0, Math.cos((up * DEGREE) / 2)], [0, 0, Math.sin((side * DEGREE) / 2), Math.cos((side * DEGREE) / 2)]));

test('locked, the picture stays before you, wherever the camera is turned', () => {
  const aim = createAim();
  aim.place(0.7);
  const front = level(0.7);
  let most = 0;
  // Right round, up and down, tipped, and at once somewhere else.
  for (let i = 0; i < 900; i++) most = Math.max(most, angle(aim.lock(i < 700 ? way(i * 0.9, 50 * Math.sin(i / 60), 30 * Math.sin(i / 45)) : way(-120, -40), FRAME), front));
  assert.ok(most > 4 && most < 4.6, `${most}`);
  let q = front;
  for (let i = 0; i < 400; i++) q = aim.lock(way(-120, -40), FRAME);
  assert.ok(angle(q, front) < 0.1, 'and comes back once it rests');
});

test('locked, a trembling camera’s picture trembles, and not what is in it', () => {
  const aim = createAim();
  aim.place(0);
  const at = (t) => way(20 + 1.5 * Math.sin(2 * Math.PI * 2 * t), 1.2 * Math.sin(2 * Math.PI * 1.7 * t + 1), Math.sin(2 * Math.PI * 1.2 * t));
  /** Where something is that stands still at 25° to the left of the camera's north. */
  const thing = way(25);
  const seen = [];
  for (let i = 0; i < 900; i++) {
    const t = i * FRAME;
    const frame = Math.floor(t * 30) / 30; // a new one every third time
    const q = aim.lock(at(frame), FRAME);
    if (i > 450) seen.push(times(q, times(undo(at(frame)), thing)));
  }
  const most = Math.max(...seen.map((q) => angle(q, seen[0])));
  assert.ok(most < 0.5, `${most}° of some 4°`);
  // And no step from frame to frame: it glides.
  const step = Math.max(...seen.slice(1).map((q, i) => angle(q, seen[i])));
  assert.ok(step < 0.05, `${step}`);
});

test('coming along, it stays while you look at it, and comes once you look past it', () => {
  const aim = createAim();
  aim.place(0);
  const reach = [25 * DEGREE, 16 * DEGREE];
  /** Looks there for so long: how far it is from the middle of what you look at then, and its fastest step. */
  const look = (facing, s) => {
    let step = 0;
    let was = aim.front;
    for (let i = 0; i < s / FRAME; i++) {
      aim.come(facing, reach, FRAME);
      step = Math.max(step, angle(aim.front, was) / FRAME);
      was = aim.front;
    }
    return { off: angle(aim.front, facing), step };
  };
  assert.equal(look(way(24), 2).step, 0);
  assert.equal(look(way(-20, -30), 2).step, 0, 'nor for a look at the table');
  const { off, step } = look(way(-50), 1.5);
  assert.ok(off < 1.5 && step < 130, `${off}°, at most ${step}° a second`);
  assert.ok(look(way(-50 - 22), 1).step < 0.1, 'and there it stays again');
  assert.ok(look(way(170), 2).off < 1.5 && look(way(-150), 2).off < 1.5, 'the short way round');
  // Up, it comes before you look over its edge, and down with you again.
  const up = () => (height(aim.front) * 180) / Math.PI;
  look(way(-150), 2);
  assert.ok(look(way(-150, 14), 2).step < 0.1 && Math.abs(up()) < 1.5);
  assert.ok(look(way(-150, 20), 2).off < 1.5 && look(way(-150), 2).off < 1.5);
  // Leaning far back, as in bed: it comes up there, upright.
  assert.ok(look(way(-150, 70), 2).off < 1.5);
  // Then a glance at your hands: it comes down, but only until it's level, and there it stays for more of them.
  look(way(-150, -25), 2);
  assert.ok(Math.abs(up()) < 2, `${up()}`);
  assert.ok(look(way(-150, -33), 2).step < 0.1);
  // Looking down for good, it comes, and up again with you.
  assert.ok(look(way(-150, -50), 2).off < 1.5);
  assert.ok(look(way(-150, -20), 2).off < 1.5);
  // Put a little down by hand, it stays there while you look at it, or glance below.
  aim.place(-150 * DEGREE, -15 * DEGREE);
  assert.ok(look(way(-150, -15), 1).step < 0.1 && look(way(-150, -32), 1).step < 0.1);
  // Tipped sideways, your head doesn't tip it.
  look(way(-60, 0, 30), 2);
  assert.ok(angle(aim.front, way(-60)) < 1.5);
  // As fast as you turn, it comes after you, and rests where you do.
  for (let i = 0; i < 180; i++) aim.come(way(-60 + i), reach, FRAME);
  assert.ok(look(way(120), 1.5).off < 2);
  // What the camera is turned to is seen there, as locked anywhere.
  for (let i = 0; i < 400; i++) aim.lock(way(77, -20), FRAME);
  assert.ok(angle(aim.lock(way(77, -20), FRAME), aim.front) < 0.1);
  aim.place(1);
  assert.ok(angle(aim.hold(), level(1)) < 1e-6);
  aim.place(1, 0.5);
  assert.ok(Math.abs(height(aim.hold()) - 0.5) < 1e-9 && Math.abs(heading(aim.hold()) - 1) < 1e-9);
});

test('locked and let go, the picture goes on from where it is', () => {
  const aim = createAim();
  aim.place(0.3);
  for (let i = 0; i < 300; i++) aim.lock(way(80, -10), FRAME);
  const q = aim.turn(way(80, -10));
  assert.ok(Math.abs(heading(q) - 0.3) < 1e-3 && angle(q, times(level(0.3), way(0, -10))) < 0.1);
  assert.ok(angle(aim.turn(way(100, -10)), times(level(0.3 + 20 * DEGREE), way(0, -10))) < 0.1, 'and turns with the camera again');
  assert.ok(angle(aim.lock(way(100, -10), FRAME), level(0.3 + 20 * DEGREE)) < 0.1, 'locked there, it levels, and stays');
  assert.ok(angle(aim.hold(), level(0.3 + 20 * DEGREE)) < 0.1);
});

test('still for a while, then moved: it didn’t creep there meanwhile', () => {
  const turns = createTurns();
  turns.add({ t: 0, q: level(0) }, arrive(0));
  turns.add({ t: 2000, q: level(1) }, arrive(2000));
  near(heading(turns.at(arrive(1000))), 0, 1e-9);
  near(heading(turns.at(arrive(1975))), 0, 1e-9);
  near(heading(turns.at(arrive(2000))), 1, 1e-9);
});

test('the short way round, and late messages out of turn', () => {
  const turns = createTurns();
  turns.add({ t: 0, q: level(3.1) }, arrive(0));
  turns.add({ t: 20, q: level(-3.1).map((n) => -n) }, arrive(20));
  turns.add({ t: 10, q: level(0) }, arrive(30)); // older than what is known
  near(Math.abs(heading(turns.at(arrive(10)))), Math.PI, 1e-3);
});

test('clocks that drift apart are followed, both ways', () => {
  for (const drift of [2e-5, -2e-5]) {
    const turns = createTurns();
    let t = 0;
    for (; t < 6e5; t += 1000) turns.add({ t, q: level(0) }, arrive(t * (1 + drift)));
    turns.add({ t, q: level(0) }, arrive(t * (1 + drift)));
    turns.add({ t: t + 20, q: level(1) }, arrive((t + 20) * (1 + drift)));
    near(heading(turns.at(arrive((t + 10) * (1 + drift)))), 0.5, 0.01);
  }
});
