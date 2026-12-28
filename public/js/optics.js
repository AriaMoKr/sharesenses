// Pure: how large the picture must be drawn to look life-size from where you stand.
//
// A lens is given as spec sheets give it, in "mm equivalent": the focal length that sees as much on
// a 36 × 24 mm frame, by the diagonal. Phone and tablet sensors are 4:3, and a 16:9 picture trims
// the short side, so the angle across the long side is the same for both shapes.

const FRAME_DIAGONAL = Math.hypot(36, 24); // mm
const LONG_SIDE = 4 / 5; // of a 4:3 sensor's diagonal

/** Until a camera's lens is known (lens.js): a phone's main lens, near enough. */
export const DEFAULT_MM = 26;

/** A lens in mm equivalent, or null when no camera has such a one. @param {unknown} value @returns {number|null} */
export function readLens(value) {
  const mm = typeof value === 'string' && !value.trim() ? NaN : Number(value);
  return mm >= 8 && mm <= 200 ? mm : null;
}

/** The lens of a camera whose picture's long side spans twice as far as `ahead` is off: 1 / tan of half the angle. @param {number} ahead */
export const lensOf = (ahead) => ((FRAME_DIAGONAL * LONG_SIDE) / 2) * ahead;

/** The angle across the picture's long side, in radians. @param {number} mm */
export function longAngle(mm) {
  return 2 * Math.atan((FRAME_DIAGONAL * LONG_SIDE) / 2 / mm);
}

/**
 * The angles a width × height picture sees across and down, in degrees.
 * @param {number} mm
 * @param {number} width
 * @param {number} height
 * @returns {{ across: number, down: number }}
 */
export function viewAngles(mm, width, height) {
  const { w, h } = screenSize({ mm, width, height, distance: 1 });
  const degrees = (side) => (2 * Math.atan(side / 2) * 180) / Math.PI;
  return { across: degrees(w), down: degrees(h) };
}

/**
 * The screen's width and height in metres, `distance` metres from the eyes. At `size` 1 everything
 * in the picture is seen at the angle the camera saw it, so it looks life-size at any distance;
 * another size scales that.
 * @param {{ mm: number, width: number, height: number, distance: number, size?: number }} o
 * @returns {{ w: number, h: number }}
 */
export function screenSize({ mm, width, height, distance, size = 1 }) {
  const long = 2 * distance * Math.tan(longAngle(mm) / 2) * size;
  const short = (long * Math.min(width, height)) / Math.max(width, height);
  return width >= height ? { w: long, h: short } : { w: short, h: long };
}
