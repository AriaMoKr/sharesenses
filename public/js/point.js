// Pure: pointing at something another headset sees, so that its wearer finds a mark there in their own room.
//
// You point along a ray, into what you see: two pictures, one for each eye. The ray goes across them, from near you to
// far off. All along that way it's worked out how far off the things in the picture are: `matching.js` compares the
// two pictures for each spot and each distance, and `depthsAlong` finds the distances that fit best and fit each other,
// so that a bare wall has that of what is on it. Where the ray comes to be as far off as what is seen there, it has met
// it: that's the place that is meant. It may go behind a thing on its way, past the edge of that, and come out again.
//
// The place is told by the cameras that saw it, with the time by the other headset's clock. That one remembers where its
// wearer's head was then, and so knows where the place is in its room.
//
// Places are [right, up, back] in metres, and directions quaternions, as in turns.js. How something is seen from a
// camera is told as [right, up] for 1 m ahead of it.
import { times, undo } from './turns.js';

/** From how near to how far along the ray it's looked, m. */
const NEAR = 0.25;
const FAR = 15;

/** At how many spots along the ray's way across the picture. */
export const SPOTS = 96;
/** And there for how many shifts between the two pictures: each is one point of what matching.js compares, and the first are for cameras that squint a little. */
export const SHIFTS = 120;
export const LEAST_SHIFT = -6;
/** The points across one picture there. */
export const ACROSS = 640;

/** How much farther a thing may be shifted than the one beside it: a little costs a little, and beyond its edge anything goes. */
const STEP = 0.07;
const EDGE = 0.5;
/** The ray is no more than so many points behind a thing where it meets it: any farther, and it goes past it, behind its edge. */
const MEETS = 3;
/** And so many where its way across the picture begins: it met the thing just before that. */
const BEGINS = 10;
/** Where it meets a thing, the two pictures agree at least so well about its own place; unless there is so little to tell by. */
const AGREES = 0.5;
const BARE = 0.3;

/** A way in space, turned. @param {number[]} q @param {number[]} v */
const turn = (q, v) => times(times(q, [...v, 0]), undo(q)).slice(0, 3);
const plus = (a, b) => a.map((n, i) => n + b[i]);

/**
 * How someone sees a picture that holds one for each eye (screen.js).
 * @typedef {object} View
 * @property {number[][]} eyes  the left and the right eye, from the middle between them, by the picture's own directions
 * @property {number[]} off  that middle, from where the picture is centred: nothing, unless you have walked off
 * @property {number} distance  of the picture, m
 * @property {number} size  1 for life-size
 * @property {number} wide  what a camera sees to each side, for 1 m ahead
 * @property {number} high  and up and down
 * @property {number} apart  m between the two cameras
 */

/**
 * Where an eye sees a place in its picture, as its camera did. Null for a place that isn't before it.
 * @param {number[]} place  from the middle between the eyes, by the picture's own directions
 * @param {number[]} eye @param {View} view
 */
export function seenBy(place, eye, { off, distance, size }) {
  const [x, y, z] = place.map((n, i) => n - eye[i]);
  if (z > -0.02) return null;
  const far = (distance + off[2]) / -z;
  return [(off[0] + far * x) / distance / size, (off[1] + far * y) / distance / size];
}

/**
 * Where a place is that both cameras see, from the middle between them.
 * @param {number[]} left  as the left one sees it @param {number} shift  how much farther to the left the right one does @param {number} apart  m between them
 */
export function placeOf([x, y], shift, apart) {
  const z = Math.min(FAR, apart / Math.max(shift, 1e-6));
  return [x * z - apart / 2, y * z, -z];
}

/**
 * How far off things are along a way, as `depthsAlong` finds it.
 * @typedef {object} Depths
 * @property {Float32Array} shifts  how far each spot is shifted between the two pictures, in points
 * @property {Float32Array} agree  how well they agree about that, 1 being the most
 * @property {(spot: number, shift: number) => number} fits  and about any other shift there
 */
/**
 * Something pointed at.
 * @typedef {object} Pointed
 * @property {Float32Array} spots  for matching.js: where in the left picture, 0 to 1 from the lower left, [across, up] for each
 * @property {(depths: Depths) => number} meets  how far off is what is meant, along the ray, m
 * @property {(far: number) => number} within  that far, or as near to it as the picture shows the ray
 * @property {(far: number) => number[]} place  what is so far along it, by the cameras
 */

/** @param {(spot: number) => number[]} seen  from the left camera @param {View} view */
function spotsOf(seen, { wide, high }) {
  const spots = new Float32Array(SPOTS * 2);
  for (let i = 0; i < SPOTS; i++) {
    const [x, y] = seen(i);
    spots.set([x / wide / 2 + 0.5, y / high / 2 + 0.5], 2 * i);
  }
  return spots;
}

/**
 * Pointing into what you see in depth: the ray goes on in there. Null when its way isn't across the picture.
 * @param {{ from: number[], way: number[] }} ray  from the middle between the eyes, by the picture's own directions; way: of length 1
 * @param {View} view @returns {Pointed|null}
 */
export function pointInto({ from, way }, view) {
  const { wide, high, apart } = view;
  // It goes across the picture in even steps when what is even is 1 / how far.
  const along = (/** @type {number} */ k) => 1 / (1 / NEAR + (1 / FAR - 1 / NEAR) * k);
  const eyes = (/** @type {number} */ far) => {
    const place = plus(from, way.map((n) => n * far));
    return view.eyes.map((eye) => seenBy(place, eye, view));
  };
  const inside = (/** @type {number} */ k) => {
    const left = seenBy(plus(from, way.map((n) => n * along(k))), view.eyes[0], view);
    return !!left && Math.abs(left[0]) < wide && Math.abs(left[1]) < high;
  };
  let [first, last] = [-1, -1];
  for (let i = 0; i <= 200; i++) if (inside(i / 200)) [first, last] = [first < 0 ? i / 200 : first, i / 200];
  if (first < 0) return null;
  const at = (/** @type {number} */ spot) => along(first + ((last - first) * spot) / (SPOTS - 1));
  const shift = (/** @type {number} */ far) => {
    const [left, right] = eyes(far);
    return left[0] - right[0];
  };
  const point = (2 * wide) / ACROSS;
  return {
    get spots() {
      return spotsOf((i) => eyes(at(i))[0], view);
    },
    meets({ shifts, agree, fits }) {
      const its = (/** @type {number} */ spot) => shift(at(spot)) / point;
      // Before what is seen there, the ray is shifted more than that; behind it, less.
      let last = its(0) - shifts[0];
      if (last <= 0 && last > -BEGINS) return at(0);
      let hidden = -1; // where it went behind something it hasn't come out from
      for (let i = 1; i < SPOTS; i++) {
        const ahead = its(i) - shifts[i];
        if (ahead > 0) hidden = -1;
        else if (last > 0) {
          const sure = Math.max(fits(i - 1, its(i - 1)), fits(i, its(i)));
          if (ahead > -MEETS && (sure > AGREES || Math.min(agree[i - 1], agree[i]) < BARE)) return at(i - 1 + last / (last - ahead));
          hidden = i;
        } else if (hidden >= 0 && ahead > -MEETS && fits(i, its(i)) > AGREES) return at(i); // it came out right where it meets the next thing
        last = ahead;
      }
      return at(hidden < 0 ? SPOTS - 1 : hidden);
    },
    within: (far) => Math.min(at(SPOTS - 1), Math.max(at(0), far)),
    place: (far) => placeOf(eyes(far)[0], shift(far), apart),
  };
}

/** Pointing at a picture without depth, that the left camera took: only how far the thing is has to be found. @param {number[]} at  where it was seen @param {View} view @returns {Pointed} */
export function pointAt([x, y], view) {
  const { wide, apart } = view;
  // By a stretch of the picture to both sides, as far as there is one.
  const reach = 0.25 * wide;
  const from = Math.max(-wide, Math.min(wide - 2 * reach, x - reach));
  return {
    spots: spotsOf((i) => [from + (2 * reach * i) / (SPOTS - 1), y], view),
    meets: ({ shifts }) => Math.min(FAR, (apart * ACROSS) / 2 / wide / Math.max(1e-6, shifts[Math.round(((x - from) / 2 / reach) * (SPOTS - 1))])),
    within: (far) => far,
    place: (far) => placeOf([x, y], apart / far, apart),
  };
}

/**
 * How far things are shifted between the two pictures, in points, at each spot along a way: those that fit the pictures
 * best, while each fits the one beside it, too. The two are weighed against each other from one end to the other.
 * @param {Uint8Array} read  matching.js's answer: for each shift a row of spots, four numbers each, and the first is how well the two pictures agree
 * @returns {Depths}
 */
export function depthsAlong(read) {
  const alike = (/** @type {number} */ spot, /** @type {number} */ s) => (read[(s * SPOTS + spot) * 4] / 255) * 2 - 1;
  const cost = new Float32Array(SPOTS * SHIFTS);
  const came = new Int16Array(SPOTS * SHIFTS);
  const over = new Float32Array(SHIFTS);
  const from = new Int16Array(SHIFTS);
  for (let s = 0; s < SHIFTS; s++) cost[s] = 1 - alike(0, s);
  for (let i = 1; i < SPOTS; i++) {
    const last = (i - 1) * SHIFTS;
    let least = 0;
    for (let s = 0; s < SHIFTS; s++) {
      over[s] = cost[last + s];
      from[s] = s;
      if (over[s] < over[least]) least = s;
    }
    const edge = over[least] + EDGE;
    for (let s = 1; s < SHIFTS; s++) if (over[s - 1] + STEP < over[s]) [over[s], from[s]] = [over[s - 1] + STEP, from[s - 1]];
    for (let s = SHIFTS - 2; s >= 0; s--) if (over[s + 1] + STEP < over[s]) [over[s], from[s]] = [over[s + 1] + STEP, from[s + 1]];
    for (let s = 0; s < SHIFTS; s++) {
      const jump = edge < over[s];
      cost[i * SHIFTS + s] = (jump ? edge : over[s]) + 1 - alike(i, s);
      came[i * SHIFTS + s] = jump ? least : from[s];
    }
  }
  const shifts = new Float32Array(SPOTS);
  const agree = new Float32Array(SPOTS);
  let s = 0;
  const end = (SPOTS - 1) * SHIFTS;
  for (let k = 1; k < SHIFTS; k++) if (cost[end + k] < cost[end + s]) s = k;
  const at = (/** @type {number} */ i, /** @type {number} */ s) => (s < 0 || s >= SHIFTS ? -1 : alike(i, s));
  for (let i = SPOTS - 1; i >= 0; i--) {
    // To fit the one beside it, it may be next to the top; and the very top lies between two points: that of a parabola through three.
    const top = at(i, s - 1) > at(i, s) && at(i, s - 1) >= at(i, s + 1) ? s - 1 : at(i, s + 1) > at(i, s) ? s + 1 : s;
    const [a, b, c] = [at(i, top - 1), at(i, top), at(i, top + 1)];
    const bend = a - 2 * b + c;
    shifts[i] = LEAST_SHIFT + top + (b >= a && b >= c && bend < -1e-3 ? (a - c) / 2 / bend : 0);
    agree[i] = b;
    s = came[i * SHIFTS + s];
  }
  return { shifts, agree, fits: (spot, shift) => at(spot, Math.round(shift) - LEAST_SHIFT) };
}

/** A pointer as it is sent: when, by the clock of whoever's room it is (ms), the place, and whether it's still held. @param {number} t @param {number[]} place @param {boolean} held */
export const packPoint = (t, place, held) => Float64Array.of(t, ...place, held ? 1 : 0);

/** One as it came, or null when it isn't one. @param {unknown} data @returns {{ t: number, place: number[], held: boolean }|null} */
export function readPoint(data) {
  let bytes;
  if (data instanceof ArrayBuffer) bytes = data;
  else if (ArrayBuffer.isView(data)) bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (bytes?.byteLength !== 40) return null;
  const [t, x, y, z, held] = new Float64Array(bytes);
  if (![t, x, y, z].every(Number.isFinite) || Math.hypot(x, y, z) > 3 * FAR || z >= 0) return null;
  return { t, place: [x, y, z], held: held === 1 };
}

/** Where a head was, and which way it faced. @typedef {{ at: number[], q: number[] }} Pose */

/** So long it's kept where the head was, ms: a picture is there and back well within that. */
const KEEP_MS = 4000;

/** Where the head has been lately. */
export function createTrail() {
  /** @type {(Pose & { t: number })[]} */
  let steps = [];
  return {
    /** @param {number} t  ms @param {number[]} at @param {number[]} q */
    add(t, at, q) {
      if (steps.length && t <= steps[steps.length - 1].t) return;
      steps.push({ t, at, q });
      while (steps[0].t < t - KEEP_MS) steps.shift();
    },
    /** Between two steps, a blend of them; null for a time from before. @param {number} t @returns {Pose|null} */
    at(t) {
      const i = steps.findLastIndex((step) => step.t <= t);
      if (i < 0) return null;
      const [a, b] = [steps[i], steps[i + 1]];
      if (!b) return a;
      const k = (t - a.t) / (b.t - a.t);
      const near = a.q.reduce((sum, n, j) => sum + n * b.q[j], 0) < 0 ? -1 : 1;
      const q = a.q.map((n, j) => n * (1 - k) + b.q[j] * near * k);
      const length = Math.hypot(...q);
      return { at: a.at.map((n, j) => n * (1 - k) + b.at[j] * k), q: q.map((n) => n / length) };
    },
    clear() {
      steps = [];
    },
  };
}

/**
 * Where a place is in the room of whoever wears the cameras.
 * @param {Pose} head @param {{ sits: number[], looks: number[] }} cameras  the middle between them from the head's, and which way they look by it @param {number[]} place
 */
export const inRoom = ({ at, q }, { sits, looks }, place) => plus(at, turn(q, plus(sits, turn(looks, place))));
