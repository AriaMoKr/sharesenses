// Which lens a camera has, so that the headset draws its picture life-size without anyone saying.
// A browser doesn't tell how wide a camera sees. So this goes by what someone entered for that camera
// before, else by the device's own figures where they are known, else by a guess.
import { readLens } from './optics.js';

const KEY = 'telep.lenses';

/**
 * Devices whose lenses are known, in mm equivalent, by the number in Chrome's name for each camera
 * ("camera 2, facing back"). To add one, with adb: `dumpsys media.camera` gives each camera's focal
 * length and its sensor's size; the lens is focal length × 43.27 / the sensor's diagonal.
 */
const DEVICES = [
  // Galaxy Tab S7, by its own figures. Its spec sheet calls the ultrawide 12 mm, by the angle from
  // corner to corner, which the lens stretches; across the middle it sees as a 13.6 mm lens does.
  { model: /^SM-T87/, lenses: { 0: 26, 1: 25, 2: 13.6, 3: 31 } },
  // Galaxy S23 and S24, by their spec sheets; not tried on one.
  { model: /^SM-S9[12]1/, lenses: { 0: 24, 1: 26, 2: 13 } },
];

/**
 * @typedef {object} CameraFacts
 * @property {string} label  the browser's name for the camera
 * @property {string} [model]  the device's, from deviceModel()
 * @property {number} [backs]  how many back cameras the device has
 * @property {boolean|null} [focuses]  whether the camera can focus by itself, where the browser says
 */

/** Phones' own cameras are much alike: a main lens, a front one, and an ultrawide, which mostly has a fixed focus. @param {CameraFacts} camera */
function guess({ label, backs = 1, focuses = null }) {
  if (/facing back/.test(label)) return backs > 1 && focuses === false ? 13 : 25;
  return 26;
}

function kept(storage) {
  try {
    const all = JSON.parse(storage?.getItem(KEY) ?? '{}');
    return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
  } catch {
    return {}; // blocked or broken storage
  }
}

/**
 * A camera's lens in mm equivalent, and how it's known: entered by someone here ('you'), the
 * device's figure ('known'), or a guess.
 * @param {CameraFacts} camera
 * @param {Storage|null} storage
 * @returns {{ mm: number, from: 'you'|'known'|'guess' }}
 */
export function lensFor(camera, storage) {
  const entered = readLens(kept(storage)[camera.label]);
  if (entered) return { mm: entered, from: 'you' };
  const number = /^camera2? (\d+),/.exec(camera.label)?.[1];
  const known = number && DEVICES.find((d) => d.model.test(camera.model ?? ''))?.lenses[number];
  return known ? { mm: known, from: 'known' } : { mm: guess(camera), from: 'guess' };
}

/** Remembers what someone entered for a camera; null forgets it. @param {Storage|null} storage @param {string} label @param {number|null} mm */
export function keepLens(storage, label, mm) {
  const all = kept(storage);
  if (mm === null) delete all[label];
  else all[label] = mm;
  try {
    storage?.setItem(KEY, JSON.stringify(all));
  } catch {
    // It lasts for this visit.
  }
}

/** The device's model, such as 'SM-T870'; '' where the browser doesn't say. @param {any} [from] */
export async function deviceModel(from = globalThis.navigator) {
  try {
    return (await from.userAgentData.getHighEntropyValues(['model'])).model ?? '';
  } catch {
    return '';
  }
}
