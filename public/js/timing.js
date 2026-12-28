// Pure: how much earlier a frame was really taken than the browser says.
//
// To hang a frame the way the camera pointed when it was taken, the headset must know when that was,
// to a hundredth of a second or two. The browser's word for it is steady but off by some unknown
// amount: what the camera itself takes to hand a frame over (tens of ms, different on each device), and an error in
// comparing two devices' clocks. But when the camera is turned, the picture slides by as much. So the
// two movements, one seen and one told by the motion sensor, are laid over each other at every
// possible delay, and the one where they fit is the answer.
import { times } from './turns.js';

/** Until it has been found: about what a phone's camera takes. */
export const USUAL_LAG_MS = 60;
/** The delays tried. */
const LEAST_MS = -80;
const MOST_MS = 240;
const STEP_MS = 20;
/** How many are tried with each frame: a headset has little time between two of its own. */
const AT_ONCE = 2;
/** The frames compared: some 3 s. */
const STEPS = 80;
const ENOUGH_STEPS = 24;
/** How far the camera must have turned meanwhile, in all, for the answer to mean anything: radians. */
const ENOUGH_TURNING = 0.35;
/** How well the two must fit, at best 1. */
const FIT = 0.6;
/** How far off an answer may be, by its own reckoning, to count at all: ms. */
const SURE_MS = 12;
/** How many answers are kept: each from a second of turning or more. */
const ANSWERS = 15;
/** Of what there is to see, how much may be left unexplained by the slide. */
const LEFT_OVER = 0.7;

/**
 * How far a picture slid since the last one, from the brightness along one side of it (glance.js): in
 * samples, towards the end. Null when it can't tell: too little to see, or too far.
 * @param {ArrayLike<number>} before
 * @param {ArrayLike<number>} after
 * @returns {number|null}
 */
export function slide(before, after) {
  // The steps in brightness, not the brightness, which changes with the exposure.
  const n = before.length - 1;
  const a = new Float32Array(n);
  const b = new Float32Array(n);
  let power = 0;
  for (let i = 0; i < n; i++) {
    a[i] = before[i + 1] - before[i];
    b[i] = after[i + 1] - after[i];
    power += a[i] * a[i];
  }
  if (power / n < 1e-7) return null;
  const most = Math.floor(n / 6);
  const off = new Float32Array(2 * most + 1);
  let best = 0;
  for (let s = -most; s <= most; s++) {
    let sum = 0;
    const from = Math.max(0, s);
    const to = Math.min(n, n + s);
    for (let i = from; i < to; i++) sum += (b[i] - a[i - s]) ** 2;
    off[s + most] = sum / (to - from);
    if (off[s + most] < off[best]) best = s + most;
  }
  if (best === 0 || best === 2 * most || off[best] > (LEFT_OVER * power) / n) return null;
  // Between the samples: the bottom of the curve through the best and its neighbours.
  const [l, m, r] = [off[best - 1], off[best], off[best + 1]];
  const bend = l - 2 * m + r;
  return best - most + (bend > 0 ? (l - r) / (2 * bend) : 0);
}

/** Finds how much earlier frames were taken than they say. */
export function createTiming() {
  /** From one frame to the next: their times, and how the picture slid, right and down. @typedef {{ from: number, to: number, right: number, down: number }} Step */
  /** @type {Step[]} */
  let steps = [];
  let fresh = 0; // steps since the last search began
  /** A lag, and how far off it may be (one standard error), ms. @typedef {{ lag: number, error: number }} Answer */
  /** @type {Generator<undefined, Answer|null>|null} */
  let searching = null;
  /** @type {Answer[]} */
  let found = [];

  /**
   * How well the sensor's turning fits the picture's sliding, had each frame been taken `lag` earlier.
   * @param {Step[]} steps
   * @param {(time: number) => number[]} pointed
   * @param {number} lag
   */
  function fit(steps, pointed, lag) {
    let both = 0;
    let seen = 0;
    let told = 0;
    let turned = 0;
    let time = NaN;
    let q = null;
    for (const { from, to, right, down } of steps) {
      const [x, y, z, w] = from === time ? q : pointed(from - lag);
      time = to;
      q = pointed(to - lag);
      const [tx, ty, , tw] = times([-x, -y, -z, w], q);
      const sign = tw < 0 ? -2 : 2;
      // Turned left, the camera sees things slide right; tipped up, down.
      const r = sign * ty;
      const d = sign * tx;
      both += r * right + d * down;
      seen += right * right + down * down;
      told += r * r + d * d;
      turned += Math.hypot(r, d);
    }
    return { fits: seen && told ? both / Math.sqrt(seen * told) : 0, turned };
  }

  /** One delay after another, so that it can be done a little with each frame. @param {Step[]} steps @param {(time: number) => number[]} pointed @returns {Generator<undefined, Answer|null>} */
  function* search(steps, pointed) {
    const tried = [];
    for (let lag = LEAST_MS; lag <= MOST_MS; lag += STEP_MS) {
      tried.push(fit(steps, pointed, lag));
      yield;
    }
    let best = 0;
    tried.forEach((t, i) => (best = t.fits > tried[best].fits ? i : best));
    if (best === 0 || best === tried.length - 1) return null;
    const { fits, turned } = tried[best];
    if (turned < ENOUGH_TURNING || fits < FIT) return null;
    // How much of the sliding each delay leaves unexplained. From what the best leaves, its noise, and
    // from how much more those 60 ms beside it leave follows how far off it may be. For a camera turned
    // evenly they leave no more, so nothing follows; closer by, noise alone could make it look sharp.
    const left = tried.map((t) => 1 - t.fits * t.fits);
    const more = Math.min(left[best - 3] ?? Infinity, left[best + 3] ?? Infinity) - left[best];
    const error = more > 0 ? 3 * STEP_MS * Math.sqrt(left[best] / (2 * (steps.length - 1) * more)) : Infinity;
    if (error > SURE_MS) return null;
    // Between the delays tried: the bottom of the curve through the best and its neighbours.
    const [l, r] = [left[best - 1], left[best + 1]];
    const bend = l - 2 * left[best] + r;
    return { lag: LEAST_MS + STEP_MS * (best + (bend > 0 ? (l - r) / (2 * bend) : 0)), error };
  }

  return {
    /** Angles in radians. @param {Step} step */
    add(step) {
      if (step.to - step.from > 250) return; // the picture stopped for a moment
      steps.push(step);
      if (steps.length > STEPS) steps.shift();
      fresh++;
    },
    /**
     * Searches a little further, with each frame; the lag in ms so far, or null until the camera has
     * been turned about enough.
     * @param {(time: number) => number[]} pointed  where the camera pointed (turns.js `at`)
     * @returns {number|null}
     */
    find(pointed) {
      if (!searching && fresh >= ENOUGH_STEPS) {
        searching = search([...steps], pointed);
        fresh = 0;
      }
      for (let i = 0; searching && i < AT_ONCE; i++) {
        const { done, value } = searching.next();
        if (!done) continue;
        searching = null;
        if (value) found.push(value);
        if (found.length > ANSWERS) found.shift();
      }
      // The middle one, so that a single odd answer changes nothing, the surer ones counting for more.
      const weight = ({ error }) => 1 / (error * error + 1);
      let half = found.reduce((sum, answer) => sum + weight(answer), 0) / 2;
      for (const answer of [...found].sort((a, b) => a.lag - b.lag)) if ((half -= weight(answer)) <= 0) return answer.lag;
      return null;
    },
    /** For another camera. */
    clear() {
      steps = [];
      fresh = 0;
      searching = null;
      found = [];
    },
  };
}
