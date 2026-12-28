import test from 'node:test';
import assert from 'node:assert/strict';
import { createAllowed, isKey, viewerKey } from '../public/js/allowed.js';

const memory = (start = {}) => {
  const m = new Map(Object.entries(start));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };

test('a device keeps its key, and two devices differ', () => {
  const store = memory();
  const key = viewerKey(store);
  assert.ok(isKey(key));
  assert.equal(viewerKey(store), key);
  assert.notEqual(viewerKey(memory()), key);
  assert.ok(isKey(viewerKey(blocked)));
  assert.ok(isKey(viewerKey(null)));
});

test('only a device allowed before is let in, also after a reload', () => {
  const store = memory();
  const key = viewerKey(memory());
  const allowed = createAllowed(store);
  assert.equal(allowed.has(key), false);
  allowed.add(key);
  allowed.add(key);
  assert.equal(allowed.count, 1);
  assert.equal(createAllowed(store).has(key), true);
  assert.equal(createAllowed(store).has(viewerKey(memory())), false);
  const other = viewerKey(memory());
  allowed.add(other);
  allowed.remove(key);
  assert.equal(createAllowed(store).has(key), false);
  assert.equal(createAllowed(store).has(other), true);
  allowed.forget();
  assert.equal(createAllowed(store).has(other), false);
});

test('anything that isn’t a key never gets in', () => {
  const allowed = createAllowed(memory({ 'telep.allowed': '["", "x", null, 5]' }));
  assert.equal(allowed.count, 0);
  for (const bad of ['', undefined, null, {}, [], 'x', 5]) {
    allowed.add(bad);
    assert.equal(allowed.has(bad), false, String(bad));
  }
  assert.equal(createAllowed(memory({ 'telep.allowed': '{broken' })).count, 0);
  assert.doesNotThrow(() => createAllowed(blocked).add('0'.repeat(32)));
});
