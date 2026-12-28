import test from 'node:test';
import assert from 'node:assert/strict';
import { codeInAddress, freshCode, keepCode, lastCode, readCode } from '../public/js/code.js';
import { isRoom } from 'layersharedsession/room.js';

const memory = (start = {}) => {
  const m = new Map(Object.entries(start));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
};
const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };

test('a code reads the same however it is typed', () => {
  for (const typed of ['k3vd-q8hn', 'K3VD Q8HN', ' k3vdq8hn ', 'k3-vd-q8-hn', 'k3vd_q8hn']) assert.equal(readCode(typed), 'k3vd-q8hn', typed);
  assert.equal(readCode('correct horse battery'), 'corr-ecth-orse-batt-ery');
});

test('a code that could be guessed, or is no code, is refused', () => {
  for (const bad of ['', 'a', 'abc-defg', null, undefined, '--------', 'x'.repeat(33)]) assert.equal(readCode(bad), null, String(bad));
});

test('a new code is one the layer takes, and differs each time', () => {
  const codes = new Set(Array.from({ length: 50 }, freshCode));
  assert.equal(codes.size, 50);
  for (const c of codes) {
    assert.ok(isRoom(c), c);
    assert.equal(readCode(c), c);
  }
});

test('the address and the browser keep it', () => {
  assert.equal(codeInAddress('https://example.org/telep/?as=viewer&room=K3VDQ8HN'), 'k3vd-q8hn');
  assert.equal(codeInAddress('https://example.org/telep/'), null);
  const store = memory();
  assert.equal(lastCode(store), null);
  keepCode(store, 'k3vd-q8hn');
  assert.equal(lastCode(store), 'k3vd-q8hn');
  assert.equal(lastCode(blocked), null);
  assert.doesNotThrow(() => keepCode(blocked, 'k3vd-q8hn'));
  assert.equal(lastCode(null), null);
});
