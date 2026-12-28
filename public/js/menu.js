// The menu inside VR, on common's panel as the Hallway's sites have theirs: what the headset's page
// offers too, and pinning the picture. It opens before you and doesn't turn with your head. And the
// small button that opens it for bare hands, which have no B or Y to press.
import * as THREE from 'three';
import { Panel, UI } from 'common/panel.js';
import { heading, level } from './turns.js';

const WIDTH = 0.62; // m
const HEIGHT = 0.54;
const AWAY = 0.8;
const BELOW = 0.16; // the eyes
/** How far up or down it goes with where you look, radians: no farther down, where your hands are. */
const TIP = 0.26;

/**
 * What the menu shows.
 * @typedef {object} MenuState
 * @property {string} status
 * @property {boolean} move
 * @property {boolean} turn
 * @property {boolean} deep  in 3D, where the camera sends that
 * @property {boolean} sendsDeep  it does
 * @property {boolean} inScene  you're in the scene in 3D, where there's no size or distance to choose
 * @property {boolean} pinned
 * @property {number} size  0 to 1 along its slider
 * @property {string} sizeSays
 * @property {number} distance
 * @property {string} distanceSays
 * @property {boolean} sound
 * @property {number} volume  0 to 1
 * @property {boolean} talk
 * @property {boolean} mayTalk  the microphone was allowed before, so nothing has to be asked in here
 * @property {boolean} numbers
 */
/**
 * What it can do.
 * @typedef {object} MenuActions
 * @property {() => void} opened  it opened, and shows what it last did
 * @property {() => void} move
 * @property {() => void} turn
 * @property {() => void} deep
 * @property {() => void} pin
 * @property {() => void} around
 * @property {() => void} front
 * @property {(place: number) => void} size
 * @property {(place: number) => void} distance
 * @property {(place: number) => void} volume
 * @property {() => void} sound
 * @property {() => void} talk
 * @property {() => void} usual
 * @property {() => void} numbers
 * @property {() => void} leave
 */

/** @param {MenuActions} act */
export function createMenu(act) {
  const panel = new Panel({ width: WIDTH, height: HEIGHT });
  const pad = 26;
  const gap = 14;
  const full = panel.w - 2 * pad;
  /** Where the i-th of n things side by side is. */
  const place = (i, n) => {
    const w = (full + gap) / n - gap;
    return { x: pad + i * (w + gap), w };
  };
  /** Buttons side by side. @param {number} y @param {[string, string, () => void][]} buttons  id, label, what it does */
  const row = (y, buttons) => buttons.forEach(([id, label, onClick], i) => panel.add({ type: 'button', id, ...place(i, buttons.length), y, h: 74, size: buttons.length > 2 ? 25 : 27, label, onClick }));
  let pinned = false;
  panel.add({ type: 'text', id: 'status', x: pad, y: 20, w: full, h: 34, text: '', size: 25, color: UI.muted, maxLines: 1 });
  row(66, [['move', '', act.move], ['turn', '', act.turn], ['deep', '', act.deep]]);
  row(154, [['pin', '', () => (pinned ? act.around() : act.pin())], ['front', 'Put it in front of me', act.front]]);
  for (const [id, y] of /** @type {const} */ ([['size', 246], ['distance', 314], ['volume', 382]])) {
    panel.add({ type: 'text', id: `${id}Says`, x: pad, y, w: 270, h: 60, text: 'Volume', size: 26, valign: 'middle', maxLines: 1 });
    panel.add({ type: 'slider', id, x: 320, y, w: panel.w - 320 - pad, h: 60, value: 0, onClick: (place) => act[id](place) });
  }
  row(458, [['sound', '', act.sound], ['talk', '', act.talk]]);
  row(546, [['usual', '', act.usual], ['numbers', 'Numbers', act.numbers], ['leave', 'Leave', act.leave], ['close', 'Close', () => (menu.open = false)]]);
  panel.mesh.position.set(0, -BELOW, -AWAY);
  panel.mesh.rotation.x = -Math.atan2(BELOW, AWAY);
  const group = new THREE.Group();
  group.add(panel.mesh);

  const opener = new Panel({ width: 0.17, height: 0.075, radius: 20 });
  opener.add({ type: 'button', x: 6, y: 6, w: opener.w - 12, h: opener.h - 12, size: 36, label: 'Menu', onClick: () => (menu.open = true) });

  for (const { mesh, material } of [opener, panel]) {
    material.depthTest = false; // over a pinned picture, which may be nearer
    mesh.renderOrder = 11; // and over the numbers
    mesh.visible = false;
  }

  const ahead = new THREE.Vector3();
  const menu = {
    /** Where it is: the page puts it there and moves it with you. */
    group,
    panel,
    /** The small button, for the page to hang below the picture. */
    opener,
    get open() {
      return panel.visible;
    },
    set open(yes) {
      panel.visible = yes;
      if (yes) act.opened();
    },
    /** Puts it before you. @param {THREE.Vector3} head @param {THREE.Quaternion} facing */
    put(head, facing) {
      group.position.copy(head);
      group.quaternion.fromArray(level(heading(facing.toArray())));
      group.rotateX(Math.max(-TIP, Math.min(TIP, Math.asin(ahead.set(0, 0, -1).applyQuaternion(facing).y))));
    },
    /** @param {MenuState} s */
    show(s) {
      pinned = s.pinned;
      const onOff = (yes) => (yes ? 'on' : 'off');
      panel.set('status', { text: s.status.replace(/\s*\n\s*/g, ' ') });
      const n = s.sendsDeep ? 3 : 2;
      // A pinned picture does neither, but they are as you left them for when it's back. A scene in 3D
      // always stays where things are as the camera turns.
      panel.set('move', { label: `${n > 2 ? 'With me' : 'Moves with me'}: ${onOff(s.move)}`, active: s.move && !pinned, disabled: pinned, ...place(0, n) });
      panel.set('turn', { label: `${n > 2 ? 'Turns' : 'Turns with camera'}: ${onOff(s.turn || s.inScene)}`, active: (s.turn || s.inScene) && !pinned, disabled: pinned || s.inScene, ...place(1, n) });
      panel.set('deep', { label: `3D: ${onOff(s.deep)}`, active: s.deep, hidden: !s.sendsDeep, ...place(2, 3) });
      panel.set('pin', { label: pinned ? 'Back around me' : 'Pin to a spot…' });
      panel.set('front', { disabled: pinned });
      panel.set('size', { value: s.size, hidden: s.inScene });
      panel.set('sizeSays', { text: s.inScene ? 'In 3D, everything is as large and as far as it is.' : `Size: ${s.sizeSays}`, w: s.inScene ? full : 270 });
      panel.set('distance', { value: s.distance, hidden: pinned || s.inScene });
      panel.set('distanceSays', { text: pinned ? 'To move it, point at it and hold on.' : `Distance: ${s.distanceSays}`, w: pinned ? full : 270, hidden: s.inScene });
      panel.set('volume', { value: s.volume });
      panel.set('sound', { label: `Sound: ${onOff(s.sound)}`, active: s.sound });
      panel.set('talk', { label: s.mayTalk ? `Talk back: ${onOff(s.talk)}` : 'Talk back: on the page', active: s.talk, disabled: !s.mayTalk });
      panel.set('usual', { label: pinned ? '60 cm' : 'Life-size', disabled: s.inScene });
      panel.set('numbers', { active: s.numbers });
    },
    /** Each frame: drawn again only when something on them changed. */
    update() {
      if (panel.visible) panel.update();
      if (opener.visible) opener.update();
    },
  };
  return menu;
}
