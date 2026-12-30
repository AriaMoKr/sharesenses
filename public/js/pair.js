// Pure: a headset's two front cameras, and how their pictures are put together for the two eyes of
// someone elsewhere (pair-camera.js).
//
// A Quest 3 looks out through two cameras about as far apart as eyes are. Both take 60 pictures a second,
// and a page gets every second one of each. So the two streams are of the same moments, or always half a
// beat apart, and which of the two it is can change when a picture is lost on its way.
import { height, lookingOut, times, undo } from './turns.js';

/**
 * What a Quest 3's front cameras see. Across: 1180 of its sensor's 1728 points ahead (read with Camera2),
 * so 72° at 1280 × 960, which was seen to hold. How far they look down wasn't read: about, as marks were right on things.
 */
export const LENS = 1180 / 864; // how far ahead, for half the width
export const LOOKS_DOWN = (11 * Math.PI) / 180;

/**
 * How the two cameras sit on a headset, by its wearer's own directions: right, up, back.
 * @typedef {object} Pose
 * @property {number[]} sits  the middle between them, from the middle between the eyes, m
 * @property {number[]} looks  which way they look, as in turns.js
 * @property {number} apart  m
 * @property {boolean} told  the browser says so
 */
/**
 * As far as it's known for a Quest 3: 63.7 mm apart (github.com/CravApp/quest-face-masks/pull/3), and about so far down and before the eyes.
 * A Quest 3S's were read from the headset: 1.3 cm down and 7.5 cm ahead, looking some 6° down (github.com/DavidJBarnes/wanly-console/pull/735).
 * @type {Pose}
 */
export const USUAL_POSE = { sits: [0, -0.017, -0.063], looks: lookingOut([0, 0, 0, 1], LOOKS_DOWN), apart: 0.0637, told: false };

/** What a browser says of one camera, or null. @param {any} settings @returns {{ at: number[], looks: number[] }|null} */
function told(settings) {
  const { lensTranslation: t, lensRotation: r } = settings ?? {};
  const at = [t?.x, t?.y, t?.z];
  const q = [r?.x, r?.y, r?.z, r?.w];
  const length = Math.hypot(...q);
  if (![...at, length].every(Number.isFinite) || !(length > 0.5)) return null;
  const its = q.map((n) => n / length);
  // Android turns the head's directions into the camera's, and those are right, down and ahead. A browser might turn
  // them into those of WebXR. Whichever it is, the camera looks ahead, and it's down that it looks rather than up.
  const ahead = [times(undo(its), [1, 0, 0, 0]), its].find(([, , , w]) => Math.abs(w) > 0.9);
  return ahead ? { at, looks: height(ahead) > 0 ? undo(ahead) : ahead } : null;
}

/**
 * How the two cameras sit, by their tracks' settings: `lensTranslation` and `lensRotation`, which Meta has proposed for
 * browsers (github.com/w3c/mediacapture-extensions/pull/167). Where they aren't there, or can't be right, as usual.
 * @param {any} left @param {any} right @returns {Pose}
 */
export function poseOf(left, right) {
  const [a, b] = [told(left), told(right)];
  if (!a || !b) return USUAL_POSE;
  const apart = Math.abs(b.at[0] - a.at[0]);
  const [, y, z] = a.at.map((n, i) => (n + b.at[i]) / 2);
  const same = a.looks.reduce((sum, n, i) => sum + n * b.looks[i], 0) < 0 ? -1 : 1;
  const sum = a.looks.map((n, i) => n + same * b.looks[i]);
  const looks = sum.map((n) => n / Math.hypot(...sum));
  if (apart < 0.05 || apart > 0.08 || Math.abs(y) > 0.06 || Math.abs(z) > 0.12 || height(looks) < -0.45) return USUAL_POSE;
  return { sits: [0, y, -Math.abs(z)], looks, apart, told: true };
}

/** Two pictures farther apart than this are not of one pair, ms: each camera's next one comes after 33. */
const APART_MS = 20;
/** Of the same moment. */
const TOGETHER_MS = 3;
/** Clocks farther apart than this count from different starts. Less is how late the pictures come. */
const STARTS_MS = 10;

/**
 * The two front cameras in the browser's list, the left one first, or null. They are "camera 1, facing back"
 * and "camera 2, facing back": the left one has the lower number, though a Quest 3 lists it last. "Camera 0,
 * facing front" is the avatar.
 * @template {{ kind: string, label: string }} T
 * @param {T[]} devices
 * @returns {[T, T]|null}
 */
export function bothCameras(devices) {
  const number = (/** @type {T} */ d) => Number(/(\d+), facing back/.exec(d.label)?.[1] ?? NaN);
  const back = devices.filter((d) => d.kind === 'videoinput' && number(d) >= 0).sort((a, b) => number(a) - number(b));
  return back.length >= 2 ? [back[0], back[1]] : null;
}

/** Puts the two cameras' pictures together as they come: 0 is the left camera, 1 the right one. */
export function createPairing() {
  /** How late each one's pictures come, by its own clock: the least so far. */
  const late = [Infinity, Infinity];
  /** When each one's last picture was taken, if it has no partner yet. @type {(number|null)[]} */
  const alone = [null, null];
  let pairs = 0;
  let together = 0;
  return {
    /**
     * A picture has come: whether it and the other camera's last one make a pair.
     * @param {0|1} side @param {number} t  by the camera's clock, ms @param {number} arrived  by the page's
     */
    add(side, t, arrived) {
      late[side] = Math.min(late[side], arrived - t);
      alone[side] = t;
      const other = alone[1 - side];
      if (other === null) return false;
      const start = late[side] - late[1 - side];
      const gap = Math.abs(t - other + (Math.abs(start) > STARTS_MS ? start : 0));
      if (gap > APART_MS) return false; // the other one is of the pair before, and this one's partner still to come
      alone.fill(null);
      pairs++;
      if (gap < TOGETHER_MS) together++;
      return true;
    },
    /** A camera was opened anew, and may count from another start. @param {0|1} side */
    restart(side) {
      late[side] = Infinity;
      alone[side] = null;
    },
    /** How many pairs came since the last time it was asked, and which share of them was of one moment. */
    take() {
      const out = { pairs, together: pairs ? together / pairs : 1 };
      pairs = together = 0;
      return out;
    },
  };
}

/** From how far tipped sideways the two eyes' pictures don't fit any more, and from how little they do again, radians. */
const TIPPED = (20 * Math.PI) / 180;
const UPRIGHT = (15 * Math.PI) / 180;

/**
 * Whether each eye may have its own picture. The two cameras were side by side as the other person held their
 * head. With one of you tipped sideways against the other, one eye's picture is higher than the other's: a
 * little is hardly noticed, more makes you see double. Then both eyes are better off with the same one.
 */
export function createTilt() {
  let tipped = false;
  return {
    /** @param {number[]} line  from the left eye to the right one, in the picture's own directions: right, up, back */
    fits([x, y, z]) {
      const by = Math.abs(Math.atan2(y, Math.hypot(x, z)));
      tipped = by > (tipped ? UPRIGHT : TIPPED);
      return !tipped;
    },
  };
}
