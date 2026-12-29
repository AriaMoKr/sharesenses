// One of two headsets that see through each other: it watches (viewer-page.js) and is watched (camera-page.js)
// at once, on one page and by one link. What the two sides say to each other are different messages, so neither
// takes the other's for its own.
import { open as openCamera } from './camera-page.js';
import { connect } from './link.js';
import { open as openViewer } from './viewer-page.js';

/** @param {string} code */
export function open(code) {
  document.body.classList.add('both');
  document.getElementById('viewer-title').textContent = 'What you see';
  document.getElementById('camera-title').textContent = 'What you send';
  document.getElementById('camera-code-for').textContent = 'Code for the other headset';
  const link = connect({ code, page: 'both' });
  openViewer(code, { link, mine: openCamera(code, link) });
}
