// Pure: where the scene stands around you in 3D. The camera measures the place it is in, and the headset
// the one you are in; this lays the one into the other: turned about the vertical, and moved.
//
// Put there, the scene stays, and you can look round things. But when someone carries the camera on, you
// would be left behind. So the farther it goes, the more of the way to it you are taken along: at most
// some 25 cm behind it. That goes by the camera's way alone, not by yours, so the scene doesn't slide while
// you move and it doesn't; and if you carry it about yourself, you both go the same way, and it stays.
//
// With the view locked, the scene is turned about the camera as well (turns.js), so that what it sees is before you.
import { turned } from './pin.js';
import { heading, level } from './turns.js';

/** How far the camera gets ahead of you, m. */
const BEHIND = 0.25;
/** How far you can step away from it before the scene comes along, m. */
const REACH = 1;
/** Taken along, you glide: a camera's way comes in small steps. */
const SMOOTH_S = 0.1;

/** Where the camera is, by its own measure, and which way it points. @typedef {{ at: number[], q: number[] }} Camera */
/** @typedef {import('./pin.js').Head} Head */

export function createStage() {
  /** Where the camera's measure begins, in your room, and how it is turned there. @type {import('./pin.js').Standing} */
  let standing = { spot: [0, 0, 0], q: level(0) };
  /** Where that is going. */
  let goal = [0, 0, 0];
  /** Where the camera was. @type {number[]|null} */
  let was = null;
  const inRoom = (at) => turned(standing.q, at).map((n, i) => n + goal[i]);
  return {
    get standing() {
      return standing;
    },
    /** Puts the camera where your head is, pointing the way you face. @param {Head} head @param {Camera} camera */
    put({ at, yaw }, camera) {
      const q = level(yaw - heading(camera.q));
      const off = turned(q, camera.at);
      goal = at.map((n, i) => n - off[i]);
      standing = { spot: goal, q };
      was = camera.at;
    },
    /** Turns it about the camera. @param {number[]} q @param {number[]} camera  where it is */
    turn(q, camera) {
      const from = turned(standing.q, camera);
      const to = turned(q, camera);
      const keep = (spot) => spot.map((n, i) => n + from[i] - to[i]);
      goal = keep(goal);
      standing = { spot: keep(standing.spot), q };
    },
    /**
     * Each time it is drawn.
     * @param {number[]} head  where it is
     * @param {number[]} camera  where it is
     * @param {number} dt  s
     * @param {boolean} along  whether you are taken along, and the scene comes with you
     */
    go(head, camera, dt, along) {
      if (along && was) {
        const went = Math.hypot(...camera.map((n, i) => n - was[i]));
        const off = inRoom(camera).map((n, i) => n - head[i]);
        const far = Math.hypot(...off);
        const keep = far ? Math.min(REACH / far, Math.exp(-went / BEHIND)) : 1;
        goal = goal.map((n, i) => n - off[i] * (1 - Math.min(1, keep)));
      }
      was = camera;
      const step = 1 - Math.exp(-dt / SMOOTH_S);
      standing = { ...standing, spot: standing.spot.map((n, i) => n + (goal[i] - n) * step) };
    },
  };
}
