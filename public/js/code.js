// The code both devices share: the session layer's room, as someone types it. It is in the address
// (?room=…), and each browser remembers the last one, so it's typed on the headset only once.
import { newRoom } from 'layersharedsession/room.js';

const KEY = 'telep.code';
// Letters and digits. A short code could be guessed, and it leads to a camera.
const LEAST = 8;
const MOST = 32;

/**
 * What was typed as a code, in fours ('K3VD Q8HN' → 'k3vd-q8hn'), or null when it's too short or
 * too long. Spaces, dashes and capitals don't matter.
 * @param {unknown} text
 * @returns {string|null}
 */
export function readCode(text) {
  const plain = String(text ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (plain.length < LEAST || plain.length > MOST) return null;
  return plain.match(/.{1,4}/g).join('-');
}

/** The code in an address's ?room=, or null. @param {string} href @returns {string|null} */
export function codeInAddress(href) {
  return readCode(new URL(href).searchParams.get('room'));
}

/** A new code, from the browser's cryptographic randomness. @returns {string} */
export function freshCode() {
  return newRoom(() => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32);
}

/** The code this browser used last, or null. @param {Pick<Storage, 'getItem'>|null} storage @returns {string|null} */
export function lastCode(storage) {
  try {
    return readCode(storage?.getItem(KEY));
  } catch {
    return null; // blocked storage
  }
}

/** @param {Pick<Storage, 'setItem'>|null} storage @param {string} code */
export function keepCode(storage, code) {
  try {
    storage?.setItem(KEY, code);
  } catch {
    // Blocked storage: the code is typed again next time.
  }
}
