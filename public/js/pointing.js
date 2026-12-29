// Pointing at something the other headset sees: finds what your ray meets in its two pictures (matching.js, point.js),
// shows you that, and tells the other one.
import * as THREE from 'three';
import { createCursor } from './marks.js';
import { createMatching } from './matching.js';
import { createMedian } from './numbers.js';
import { depthsAlong, packPoint, pointAt, pointInto, SPOTS } from './point.js';

/** How far it is taken to be until it's known, m. */
const USUAL = 2;
/** The middle one of so many looks counts, so that a wrong one does nothing. */
const LOOKS = 5;

/**
 * What of the picture is before you.
 * @typedef {object} Before
 * @property {THREE.Vector3} head
 * @property {THREE.Vector3[]} eyes  the left and the right one, from the head
 * @property {boolean} deep  each eye has its own picture
 * @property {THREE.Group} group  where the picture is centred, and which way it is
 * @property {number} distance
 * @property {number} size
 * @property {number} wide  what its cameras see to each side, for 1 m ahead
 * @property {number} high
 * @property {number} apart  m between them
 */

/** @param {THREE.WebGLRenderer} renderer @param {THREE.Texture} texture @param {(message: Float64Array) => void} send */
export function createPointing(renderer, texture, send) {
  const matching = createMatching(renderer, texture);
  const cursor = createCursor();
  const back = new THREE.Quaternion();
  const v = new THREE.Vector3();
  const spot = new THREE.Vector3();
  /** How near it was at the last looks: 1 / m along the ray. */
  const near = createMedian(LOOKS);
  const far = () => 1 / (near.value ?? 1 / USUAL);
  /** What you point at in this frame. @type {import('./point.js').Pointed|null} */
  let pointed = null;
  /** The last word sent. @type {{ t: number, place: number[] }|null} */
  let told = null;
  let round = 0; // counts the times you begin

  /** Tells that you have let go. */
  function end() {
    if (told) send(packPoint(told.t, told.place, false));
    told = pointed = null;
    near.clear();
    round++;
  }

  return {
    cursor: cursor.mesh,
    /** Whether how far it is has been seen. */
    get known() {
      return near.value !== null;
    },
    /** What it was last said to be, by the cameras that see it. */
    get place() {
      return told?.place ?? null;
    },
    /**
     * Each frame, before it's drawn. Gives how far along the ray it is, m; undefined where it meets no picture.
     * @param {{ origin: THREE.Vector3, way: THREE.Vector3 }|null} hand  that points, if any does @param {Before} before @param {THREE.Quaternion} facing
     * @returns {number|undefined}
     */
    aim(hand, { head, eyes, deep, group, distance, size, wide, high, apart }, facing) {
      if (!hand) {
        if (pointed || told) end();
        cursor.show(null, head, facing);
        return undefined;
      }
      // By the picture's own directions.
      back.copy(group.quaternion).invert();
      const by = (/** @type {THREE.Vector3} */ it) => v.copy(it).applyQuaternion(back).toArray();
      const way = by(hand.way);
      const view = { eyes: eyes.map(by), off: by(spot.copy(head).sub(group.position)), distance, size, wide, high, apart };
      let off;
      if (deep) {
        pointed = pointInto({ from: by(spot.copy(hand.origin).sub(head)), way }, view);
        off = pointed?.within(far());
      } else {
        // The picture is flat, and the ray ends on it.
        const [x, y, z] = by(spot.copy(hand.origin).sub(group.position));
        const t = way[2] < -0.01 ? (-distance - z) / way[2] : -1;
        const at = [(x + t * way[0]) / distance / size, (y + t * way[1]) / distance / size];
        const on = t > 0 && Math.abs(at[0]) < wide && Math.abs(at[1]) < high;
        pointed = on ? pointAt(at, view) : null;
        off = on ? t : undefined;
      }
      cursor.show(off === undefined ? null : spot.copy(hand.way).multiplyScalar(off).add(hand.origin), head, facing);
      return off;
    },
    /** Looks once for nothing, so that what the chip needs for it is ready when you first point. */
    warm: () => void matching.take(new Float32Array(2 * SPOTS))?.catch(() => {}),
    /** With a new picture in the texture, once it's drawn: finds out how far it is, and tells the other one. @param {number} t  when it was taken, by the other headset's clock, ms */
    look(t) {
      const its = pointed;
      const now = round;
      if (!its) return;
      matching.take(its.spots)?.then((read) => {
        if (now !== round) return; // let go meanwhile
        near.add(1 / its.meets(depthsAlong(read)));
        const place = its.place(its.within(far()));
        told = { t, place };
        send(packPoint(t, place, true));
      }, (err) => console.warn('telep: what is pointed at could not be looked at', err));
    },
  };
}
