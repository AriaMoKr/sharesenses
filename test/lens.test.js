import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceModel, keepLens, lensFor } from '../public/js/lens.js';

const memory = (start = {}) => {
  const m = new Map(Object.entries(start));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
const wide = { label: 'camera 2, facing back', backs: 2, focuses: false };
const main = { label: 'camera 0, facing back', backs: 2, focuses: true };

test('a known device: each camera has its own lens', () => {
  const tab = (camera) => lensFor({ ...camera, model: 'SM-T870' }, memory());
  assert.deepEqual(tab(wide), { mm: 13.6, from: 'known' });
  assert.deepEqual(tab(main), { mm: 26, from: 'known' });
  assert.deepEqual(tab({ label: 'camera 1, facing front' }), { mm: 25, from: 'known' });
  assert.deepEqual(lensFor({ ...wide, label: 'camera2 2, facing back', model: 'SM-T875' }, null), { mm: 13.6, from: 'known' });
  assert.deepEqual(lensFor({ ...main, model: 'SM-S921U1' }, null), { mm: 24, from: 'known' });
  // The wider S24+ and Ultra have other cameras.
  assert.equal(lensFor({ ...main, model: 'SM-S926U' }, null).from, 'guess');
});

test('an unknown device: the back camera that can’t focus is taken for the ultrawide, if there is another', () => {
  assert.deepEqual(lensFor({ ...wide, model: 'Pixel 9' }, null), { mm: 13, from: 'guess' });
  assert.equal(lensFor({ ...main, model: 'Pixel 9' }, null).mm, 25);
  assert.equal(lensFor({ ...wide, backs: 1 }, null).mm, 25);
  assert.equal(lensFor({ ...wide, focuses: null }, null).mm, 25);
  assert.deepEqual(lensFor({ label: 'Integrated Webcam (0bda:5538)' }, null), { mm: 26, from: 'guess' });
  assert.deepEqual(lensFor({ label: '' }, null), { mm: 26, from: 'guess' });
});

test('what someone entered wins, for that camera only, until it’s forgotten', () => {
  const store = memory();
  const tab = (camera) => lensFor({ ...camera, model: 'SM-T870' }, store);
  keepLens(store, wide.label, 14.5);
  assert.deepEqual(tab(wide), { mm: 14.5, from: 'you' });
  assert.deepEqual(tab(main), { mm: 26, from: 'known' });
  keepLens(store, wide.label, null);
  assert.deepEqual(tab(wide), { mm: 13.6, from: 'known' });
});

test('broken or blocked storage does no harm', () => {
  for (const bad of ['{broken', '[]', 'null', '5', '{"camera 2, facing back": "wide"}', '{"camera 2, facing back": 900}']) {
    assert.equal(lensFor({ ...wide, model: 'SM-T870' }, memory({ 'telep.lenses': bad })).from, 'known', bad);
  }
  assert.equal(lensFor(wide, blocked).from, 'guess');
  assert.doesNotThrow(() => keepLens(blocked, wide.label, 14));
  assert.doesNotThrow(() => keepLens(null, wide.label, 14));
});

test('the model, where the browser says', async () => {
  assert.equal(await deviceModel({ userAgentData: { getHighEntropyValues: async () => ({ model: 'SM-T870' }) } }), 'SM-T870');
  assert.equal(await deviceModel({}), '');
  assert.equal(await deviceModel({ userAgentData: { getHighEntropyValues: async () => { throw new Error('no'); } } }), '');
});
