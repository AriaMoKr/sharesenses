import test from 'node:test';
import assert from 'node:assert/strict';
import { turned } from '../public/js/pin.js';
import { createStage } from '../public/js/stage.js';
import { heading, level, times } from '../public/js/turns.js';

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);
const nearAll = (a, b, by) => a.forEach((n, i) => near(n, b[i], by));
const FRAME = 1 / 72;
/** Where something in the camera's place is in the room. */
const inRoom = (stage, at) => turned(stage.standing.q, at).map((n, i) => n + stage.standing.spot[i]);
const apart = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));

const head = { at: [1, 1.6, -2], yaw: 0.7 };
const camera = { at: [4, 0.3, 5], q: times(level(-2), [Math.sin(-0.2), 0, 0, Math.cos(-0.2)]) }; // and tipped down

test('put there, the camera is where your head is, and points the way you face', () => {
  const stage = createStage();
  stage.put(head, camera);
  nearAll(inRoom(stage, camera.at), head.at);
  near(heading(times(stage.standing.q, camera.q)), head.yaw);
  // Down stays down.
  near(turned(stage.standing.q, [0, -1, 0])[1], -1);
});

test('while the camera rests, the scene stands still as you look round it', () => {
  const stage = createStage();
  stage.put(head, camera);
  const before = stage.standing;
  for (let i = 0; i < 300; i++) stage.go([1 + 0.5 * Math.sin(i / 40), 1.6 - 0.3 * Math.sin(i / 25), -2 + 0.4 * Math.sin(i / 60)], camera.at, FRAME, true);
  nearAll(stage.standing.spot, before.spot, 1e-9);
});

test('walk away, and it comes along at arm’s length, or stays when told to', () => {
  for (const along of [true, false]) {
    const stage = createStage();
    stage.put(head, camera);
    let at = head.at;
    for (let i = 1; i <= 300; i++) stage.go((at = [1 + i * 0.01, 1.6, -2]), camera.at, FRAME, along);
    near(apart(inRoom(stage, camera.at), at), along ? 1 : 3, along ? 0.12 : 1e-9);
  }
});

test('the camera carried on by someone else takes you along, and not when told to stay', () => {
  const stage = createStage();
  stage.put(head, camera);
  let at = camera.at;
  for (let i = 1; i <= 720; i++) stage.go(head.at, (at = [4 + i / 72, 0.3, 5]), FRAME, true); // 1 m a second
  const behind = apart(inRoom(stage, at), head.at);
  assert.ok(behind > 0.15 && behind < 0.45, `${behind} m`);
  // It stops: so do you, without sliding on.
  for (let i = 0; i < 72; i++) stage.go(head.at, at, FRAME, true);
  const { spot } = stage.standing;
  for (let i = 0; i < 72; i++) stage.go(head.at, at, FRAME, true);
  nearAll(stage.standing.spot, spot, 1e-3);

  stage.put(head, camera);
  for (let i = 1; i <= 72; i++) stage.go(head.at, (at = [4 + i / 72, 0.3, 5]), FRAME, false);
  near(apart(inRoom(stage, at), head.at), 1);
});

test('carry the camera yourself, and what it sees stays where it is in the room', () => {
  const stage = createStage();
  stage.put({ at: [0, 1.6, 0], yaw: 0 }, { at: [0, 0, 0], q: level(0) });
  const before = stage.standing.spot;
  // Both walk 5 m, the camera bobbing about a little in your hand.
  for (let i = 1; i <= 360; i++) {
    const way = i / 72;
    stage.go([0, 1.6, -way], [0.04 * Math.sin(i / 9), 0.03 * Math.sin(i / 7), -way + 0.05 * Math.sin(i / 20)], FRAME, true);
  }
  nearAll(stage.standing.spot, before, 0.12);
});

test('taken along smoothly, though the camera’s place comes in steps', () => {
  const stage = createStage();
  stage.put(head, camera);
  let last = stage.standing.spot;
  let most = 0;
  let at = camera.at;
  for (let i = 1; i <= 360; i++) {
    if (i % 3 === 0) at = [at[0] + 3 / 72, ...at.slice(1)];
    stage.go(head.at, at, FRAME, true);
    if (i > 100) most = Math.max(most, apart(stage.standing.spot, last));
    last = stage.standing.spot;
  }
  assert.ok(most < 1.25 / 72, `${most * 72} m a second at most, for 1 m a second`);
});

test('turned with the camera, the scene goes round it, and the camera stays where it was', () => {
  const stage = createStage();
  stage.put(head, camera);
  const q = times(level(1.1), [Math.sin(0.15), 0, 0, Math.cos(0.15)]);
  stage.turn(q, camera.at);
  nearAll(stage.standing.q, q);
  nearAll(inRoom(stage, camera.at), head.at);
  for (let i = 0; i < 60; i++) stage.go(head.at, camera.at, FRAME, true);
  nearAll(inRoom(stage, camera.at), head.at);
});
