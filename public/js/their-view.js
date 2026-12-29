// On the camera's page: what a headset that watches sees through its own camera, for whoever holds this one. Its
// wearer is asked each time (camera-page.js, opened there by both.js), and can end it whenever they like.
import { viewerKey } from './allowed.js';
import { choice, keepChoice } from './choices.js';
import { store } from './link.js';

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const ASK_AGAIN_MS = 5000;

/**
 * A headset that watches, and has a camera to see through.
 * @typedef {object} Headset
 * @property {string} id
 * @property {''|'asking'|'allowed'|'refused'} state  '' until it answers
 * @property {boolean} on
 * @property {boolean} pair  whether its picture holds two, one for each eye
 * @property {MediaStream|null} picture
 */

/** @param {(message: object, id: string) => void} tell  a headset something, on the channel `watch` */
export function createTheirView(tell) {
  const key = viewerKey(store('localStorage'));
  /** @type {Map<string, Headset>} */
  const headsets = new Map();
  const video = $('theirs').querySelector('video');
  let wants = choice(store('localStorage'), 'see', false);
  $('see').checked = wants;

  /** The one shown: the last whose picture came. */
  const shown = () => [...headsets.values()].reverse().find((h) => h.state === 'allowed' && h.on && h.picture) ?? null;
  function says() {
    const all = [...headsets.values()];
    if (!wants) return '';
    if (!all.length) return 'Once a headset is watching, its wearer is asked.';
    if (all.some((h) => h.state === 'allowed')) return all.some((h) => h.on) ? 'It’s on its way…' : 'Its camera is off.';
    if (all.some((h) => h.state !== 'refused')) return 'Its wearer is being asked. “Allow” there lets you see it.';
    return 'Its wearer turned that down.';
  }
  function draw() {
    const its = shown();
    if (video.srcObject !== (its?.picture ?? null)) {
      video.srcObject = its?.picture ?? null;
      if (its) video.play().catch(() => {}); // it's muted, so it may
    }
    $('theirs').hidden = !its;
    $('camera').classList.toggle('sees', !!its);
    $('see-says').textContent = its ? '' : says();
    if (video.videoWidth) video.style.setProperty('--shape', String(video.videoWidth / (its?.pair ? 2 : 1) / video.videoHeight));
  }
  video.addEventListener('resize', draw);

  /** @param {Headset} h */
  const ask = (h) => tell({ key }, h.id);
  /** @param {Headset} h */
  function leave(h) {
    tell({ key, done: true }, h.id);
    Object.assign(h, { state: '', on: false, picture: null });
  }
  $('see').onchange = () => {
    wants = $('see').checked;
    keepChoice(store('localStorage'), 'see', wants);
    headsets.forEach(wants ? ask : leave);
    draw();
  };
  setInterval(() => wants && headsets.forEach((h) => h.state || ask(h)), ASK_AGAIN_MS);
  draw();

  return {
    /** A headset that has a camera may watch now. @param {string} id */
    watches(id) {
      if (headsets.has(id)) return;
      const h = { id, state: /** @type {const} */ (''), on: false, pair: false, picture: null };
      headsets.set(id, h);
      if (wants) ask(h);
      draw();
    },
    /** It may no longer, or has left. @param {string} id @param {boolean} [left] */
    gone(id, left = false) {
      const h = headsets.get(id);
      if (!h) return;
      if (wants && !left) leave(h);
      headsets.delete(id);
      draw();
    },
    /** Its answer. @param {string} id @param {any} answer */
    told(id, { state, on, pair }) {
      const h = headsets.get(id);
      if (!h || !wants || !['asking', 'allowed', 'refused'].includes(state)) return;
      Object.assign(h, { state, on: !!on, pair: !!pair, picture: state === 'allowed' && on ? h.picture : null });
      draw();
    },
    /** Its picture. @param {string} id @param {MediaStream} stream */
    came(id, stream) {
      const h = headsets.get(id);
      if (!h || !wants) return;
      headsets.delete(id); // to be the last
      headsets.set(id, Object.assign(h, { picture: stream }));
      draw();
    },
    clear() {
      headsets.clear();
      draw();
    },
  };
}
