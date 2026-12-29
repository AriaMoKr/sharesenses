// Both sides on one page and by one link: a headset that watches (viewer-page.js) and is watched (camera-page.js).
// What the two say to each other are different messages, so neither takes the other's for its own.
import { open as openCamera } from './camera-page.js';
import { connect } from './link.js';
import { open as openViewer } from './viewer-page.js';

/** @param {string} code @param {boolean} pairs  whether it's one of two that see through each other */
function openBoth(code, pairs) {
  document.body.classList.add('both');
  document.body.classList.toggle('pairs', pairs);
  document.getElementById('camera-title').textContent = 'What you send';
  const link = connect({ code, page: pairs ? 'both' : 'viewer' });
  openViewer(code, { link, mine: openCamera(code, link, !pairs) });
}

/** One of two headsets that see through each other. @param {string} code */
export function open(code) {
  document.getElementById('viewer-title').textContent = 'What you see';
  document.getElementById('camera-code-for').textContent = 'Code for the other headset';
  openBoth(code, true);
}

/** A headset that watches a tablet or a phone. Whoever holds that can ask to see what the headset sees. @param {string} code */
export const openHeadset = (code) => openBoth(code, false);
