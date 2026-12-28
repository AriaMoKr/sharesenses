import test from 'node:test';
import assert from 'node:assert/strict';
import { cameraName, DEFAULT_RATE, pictureFor, PICTURES, RATES, videoConstraints, whyNoCamera } from '../public/js/cameras.js';

test('cameras are named from Android’s labels, old and new', () => {
  assert.equal(cameraName('camera 0, facing back', 0), 'Back camera 0');
  assert.equal(cameraName('camera2 2, facing back', 1), 'Back camera 2');
  assert.equal(cameraName('camera 1, facing front', 2), 'Front camera 1');
  assert.equal(cameraName('Integrated Webcam (0bda:5538)', 0), 'Integrated Webcam (0bda:5538)');
  assert.equal(cameraName('', 1), 'Camera 2');
});

test('the back camera by default, and exactly the one chosen after that', () => {
  const picture = pictureFor('1080');
  const first = videoConstraints({ picture });
  assert.deepEqual(first.facingMode, { ideal: 'environment' });
  assert.equal(first.deviceId, undefined);
  const chosen = videoConstraints({ deviceId: 'abc', picture });
  assert.deepEqual(chosen.deviceId, { exact: 'abc' });
  assert.equal(chosen.facingMode, undefined);
  assert.deepEqual(chosen.width, { ideal: 1920 });
});

test('the choices make sense', () => {
  assert.equal(new Set(PICTURES.map((p) => p.id)).size, PICTURES.length);
  assert.equal(pictureFor('nonsense'), PICTURES[0]);
  assert.ok(RATES.includes(DEFAULT_RATE));
});

test('a failure says what to do', () => {
  assert.match(whyNoCamera({ name: 'NotAllowedError' }), /Allow it/);
  assert.match(whyNoCamera({ name: 'NotReadableError' }), /other apps/);
  assert.match(whyNoCamera(new Error('odd')), /odd/);
});
