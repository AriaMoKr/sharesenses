import test from 'node:test';
import assert from 'node:assert/strict';
import { choice, keepChoice } from '../public/js/choices.js';

test('a choice is as usual until someone makes it, and then kept', () => {
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  assert.equal(choice(store, 'move', true), true);
  assert.equal(choice(store, 'move', false), false);
  keepChoice(store, 'move', false);
  assert.equal(choice(store, 'move', true), false);
  assert.equal(choice(store, 'turn', true), true);
  keepChoice(store, 'move', true);
  assert.equal(choice(store, 'move', false), true);
  m.set('telep.turn', 'perhaps');
  assert.equal(choice(store, 'turn', true), true);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.equal(choice(blocked, 'move', true), true);
  assert.equal(choice(null, 'move', true), true);
  assert.doesNotThrow(() => keepChoice(blocked, 'move', false));
});
