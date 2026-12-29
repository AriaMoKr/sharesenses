import test from 'node:test';
import assert from 'node:assert/strict';
import { bothCameras, createPairing, createTilt, LENS, LOOKS_DOWN, poseOf, USUAL_POSE } from '../public/js/pair.js';
import { lensOf, viewAngles } from '../public/js/optics.js';
import { height, level, lookingOut, times } from '../public/js/turns.js';

const camera = (label) => ({ kind: 'videoinput', label });

test('the two front cameras, the left one first, in whatever order they are listed', () => {
  // As a Quest 3 lists them (2026-12-29), and as others have seen.
  const quest = [camera('camera 0, facing front'), camera('camera 2, facing back'), camera('camera 1, facing back')];
  assert.deepEqual(bothCameras(quest)?.map((c) => c.label), ['camera 1, facing back', 'camera 2, facing back']);
  assert.deepEqual(bothCameras([camera('camera2 51, facing back (right)'), camera('camera2 50, facing back (left)')])?.map((c) => c.label), ['camera2 50, facing back (left)', 'camera2 51, facing back (right)']);
  assert.deepEqual(bothCameras([camera('camera 2 2, facing back'), camera('camera 2 1, facing back')])?.map((c) => c.label), ['camera 2 1, facing back', 'camera 2 2, facing back']);
});

test('without both there is no pair', () => {
  assert.equal(bothCameras([camera('camera 0, facing front')]), null); // before “Headset cameras” was allowed
  assert.equal(bothCameras([camera(''), camera('')]), null); // before any camera was
  assert.equal(bothCameras([camera('camera 0, facing front'), camera('camera 1, facing back')]), null);
  assert.equal(bothCameras([{ kind: 'audioinput', label: 'camera 1, facing back' }, camera('camera 2, facing back')]), null);
});

/** Both cameras' pictures as they'd come: every `beat` ms, the right one's `apart` ms after the left one's, by a clock `start` ms off. */
function comes(pairing, { apart = 0, start = 0, from = 0, count = 30, beat = 100 / 3, lost = -1 } = {}) {
  const all = [];
  for (let i = 0; i < count; i++) {
    all.push({ side: 0, t: from + i * beat, at: from + i * beat + 22 + (i % 3) });
    if (i !== lost) all.push({ side: 1, t: from + i * beat + apart + start, at: from + i * beat + apart + 23 + (i % 2) });
  }
  return all.sort((a, b) => a.at - b.at).filter(({ side, t, at }) => pairing.add(/** @type {0|1} */ (side), t, at)).length;
}

test('pictures of the same moment make pairs', () => {
  const pairing = createPairing();
  assert.equal(comes(pairing), 30);
  assert.deepEqual(pairing.take(), { pairs: 30, together: 1 });
  assert.deepEqual(pairing.take(), { pairs: 0, together: 1 });
});

test('half a beat apart they do too, and it says so', () => {
  const pairing = createPairing();
  assert.equal(comes(pairing, { apart: 16.7 }), 30);
  assert.equal(pairing.take().together, 0);
});

test('a lost picture costs one pair, not the order', () => {
  const pairing = createPairing();
  assert.equal(comes(pairing, { lost: 9 }), 29);
  assert.deepEqual(pairing.take(), { pairs: 29, together: 1 });
});

test('cameras that count from different starts are put together by when their pictures come', () => {
  const pairing = createPairing();
  assert.ok(comes(pairing, { start: -130_000 }) >= 28); // the first few tell how far apart the starts are
  assert.ok(comes(pairing, { start: -130_000, from: 1000 }) === 30);
});

test('a camera opened anew may count from another start', () => {
  const pairing = createPairing();
  comes(pairing);
  pairing.restart(1);
  assert.ok(comes(pairing, { start: 5000, from: 1000 }) >= 28);
});

test('each eye has its own picture until one of the two is tipped sideways', () => {
  const tilt = createTilt();
  const tipped = (degrees) => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180), 0];
  assert.ok(tilt.fits(tipped(0)));
  assert.ok(tilt.fits(tipped(12)));
  assert.ok(!tilt.fits(tipped(25)));
  assert.ok(!tilt.fits(tipped(17)), 'and not back at once, or it would flicker');
  assert.ok(tilt.fits(tipped(10)));
  assert.ok(!tilt.fits(tipped(-30)));
  assert.ok(tilt.fits([0, 0, 1]), 'looking past it to the side is no tipping');
});

test('a headset’s cameras see 72° across, and look down from where its wearer faces', () => {
  const { across, down } = viewAngles(lensOf(LENS), 1280, 960);
  assert.ok(Math.abs(across - 72.4) < 0.1, `${across}`);
  assert.ok(Math.abs(down - 57.6) < 0.2, `${down}`);
  // Turned left by 90°, facing along -x: the cameras look there, and down.
  const [x, y, z, w] = lookingOut(level(Math.PI / 2), LOOKS_DOWN);
  const way = [-2 * (x * z + w * y), -2 * (y * z - w * x), -1 + 2 * (x * x + y * y)];
  assert.ok(Math.abs(way[0] + Math.cos(LOOKS_DOWN)) < 1e-9 && Math.abs(way[1] + Math.sin(LOOKS_DOWN)) < 1e-9 && Math.abs(way[2]) < 1e-9, `${way}`);
});

test('how the cameras sit, by the browser where it says so', () => {
  const RAD = Math.PI / 180;
  const point = (x, y, z, w = 1) => ({ x, y, z, w });
  const about = (x, y, z, a) => [x, y, z].map((n) => n * Math.sin(a / 2)).concat(Math.cos(a / 2));
  // Looking 9 degrees down and a little outward, as Android tells it: the head's directions to the camera's own, right, down, ahead.
  const looks = (out) => times(level(out), about(1, 0, 0, -9 * RAD));
  const android = (q) => { const [x, y, z, w] = times(q, [1, 0, 0, 0]); return point(-x, -y, -z, w); };
  const its = (x, q) => ({ lensTranslation: point(x, -0.015, -0.065), lensRotation: q });
  const pose = poseOf(its(-0.032, android(looks(0.01))), its(0.032, android(looks(-0.01))));
  assert.ok(pose.told && Math.abs(pose.apart - 0.064) < 1e-9);
  assert.deepEqual(pose.sits, [0, -0.015, -0.065]);
  assert.ok(Math.abs(height(pose.looks) + 9 * RAD) < 1e-4, String(height(pose.looks) / RAD));
  // Or as WebXR has directions, either way round, and with the other sign.
  for (const turned of [looks(0), looks(0).map((n, i) => (i < 3 ? -n : n)), looks(0).map((n) => -n)]) {
    const again = poseOf(its(-0.032, point(...turned)), its(0.032, point(...turned)));
    assert.ok(again.told && Math.abs(height(again.looks) + 9 * RAD) < 1e-6);
  }
  // Nothing said, or nothing that can be: as usual.
  assert.ok(Math.abs(height(USUAL_POSE.looks) + LOOKS_DOWN) < 1e-9);
  const sideways = point(...about(0, 1, 0, 1.2));
  for (const [left, right] of [[{}, {}], [undefined, undefined], [its(-0.032, point(NaN, 0, 0)), its(0.032, point(0, 0, 0))], [its(-0.3, point(0, 0, 0)), its(0.3, point(0, 0, 0))], [its(-0.032, sideways), its(0.032, sideways)], [its(-0.032, point(0, 0, 0)), undefined]]) assert.equal(poseOf(left, right), USUAL_POSE);
});
