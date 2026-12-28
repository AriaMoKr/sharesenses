// Pure: pinning the picture to a spot, such as above a tablet on a table: which spot a pointer means,
// how the screen stands there, and how it keeps its place when the headset recentres.
import { heading, level, times } from './turns.js';

/** Nothing tells the page where your table is, so one that is pointed down at is taken to be this high, m. */
const TABLE = 0.72;
/** How far off a spot can be, and how far it is taken to be when the pointer doesn't point down. */
export const REACH = { least: 0.25, most: 6, usual: 1.2 };
/** The pinned picture's longer side, m. */
export const WIDTH = { least: 0.15, most: 4, usual: 0.6 };

/**
 * How far along its ray a pointer means. Down, to a table; a thumbstick changes it from there.
 * @param {number[]} origin
 * @param {number[]} way  of length 1
 */
export function reach([, y], [, down]) {
  if (down > -0.15 || y < TABLE + 0.1) return REACH.usual;
  return Math.min(2.5, Math.max(REACH.least, (y - TABLE) / -down));
}

const within = (x, most) => Math.min(most, Math.max(-most, x));
/** A way in space, turned by `q`. @param {number[]} q @param {number[]} v */
export const turned =(q, v) => times(times(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);

/**
 * How a screen stands: the spot it stands on, and a direction as in turns.js, for its front (+z).
 * @typedef {{ spot: number[], q: number[] }} Standing
 */

/**
 * How a screen stands so that it faces `head` with one of its points at `at`: its lower edge level, and
 * leaning back as far as you look down at it.
 * @param {number[]} at
 * @param {number[]} head
 * @param {number[]} facing  which way the head faces, for a place right below it
 * @param {number[]} [point]  which of its points: m to the right of its spot, and up along the screen
 * @returns {Standing}
 */
export function stand(at, head, facing, [right, up] = [0, 0]) {
  const [x, y, z] = at.map((n, i) => n - head[i]);
  // Seen from the spot, the head is straight out of the screen. So from the head, the point is `right`,
  // `up` and `far` ahead, once turned: first back, for its height, then round, for the rest.
  const far = Math.sqrt(Math.max(1e-4, x * x + y * y + z * z - right * right - up * up));
  const back = within(Math.atan2(up, far) - Math.asin(within(y / Math.hypot(up, far), 1)), Math.PI / 2);
  const ahead = up * Math.sin(back) + far * Math.cos(back);
  const yaw = Math.hypot(x, z) < 0.15 ? heading(facing) : Math.atan2(x, z) - Math.atan2(right, -ahead);
  const q = times(level(yaw), [-Math.sin(back / 2), 0, 0, Math.cos(back / 2)]);
  const off = turned(q, [right, up, 0]);
  return { spot: at.map((n, i) => n - off[i]), q };
}

/** Where a head is, and which way it faces: radians to the left. @typedef {{ at: number[], yaw: number }} Head */

/** Faster than anyone's head: m/s, and radians/s. */
const DASH = 3;
const SPIN = 6;

/**
 * Whether the headset now measures from another place, having just said that it would. It doesn't say
 * from where, but a head only gets so far from one frame to the next. After a longer gap nobody can
 * tell, and it is taken to have.
 * @param {Head} was  a frame ago
 * @param {Head} now
 * @param {number} dt  between them, s
 */
export function jumped(was, now, dt) {
  const far = Math.hypot(...now.at.map((n, i) => n - was.at[i]));
  return dt >= 0.1 || far > DASH * dt || Math.abs(Math.sin((now.yaw - was.yaw) / 2)) > Math.sin((SPIN * dt) / 2);
}

/**
 * The same place in the room by the headset's new measure: where it was, seen from the head.
 * @param {Standing} standing
 * @param {Head} was
 * @param {Head} now
 * @returns {Standing}
 */
export function carry({ spot, q }, was, now) {
  const round = level(now.yaw - was.yaw);
  const off = turned(round, spot.map((n, i) => n - was.at[i]));
  return { spot: off.map((n, i) => n + now.at[i]), q: times(round, q) };
}

/** A slider's place, 0 to 1, for a size or a distance, where each step multiplies. @param {number} x @param {{ least: number, most: number }} range */
export const toSlider = (x, { least, most }) => Math.log(x / least) / Math.log(most / least);
/** @param {number} place @param {{ least: number, most: number }} range */
export const fromSlider = (place, { least, most }) => least * (most / least) ** place;
