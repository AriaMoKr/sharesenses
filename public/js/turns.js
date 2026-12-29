// Pure: which way the camera points, from its device's motion sensor, so that the headset can hang the
// picture in that direction and keep it level.
//
// A direction is a quaternion [x, y, z, w] as three has them: y is up, and a camera that hasn't been
// turned looks along -z. The sensor knows down, but not north: its heading starts anywhere and drifts
// a little, so the headset lines it up with its own (viewer-page.js).

const RAD = Math.PI / 180;

/** A turn by `angle` radians about an axis. */
const about = (x, y, z, angle) => {
  const s = Math.sin(angle / 2);
  return [x * s, y * s, z * s, Math.cos(angle / 2)];
};

/** The turn `b`, then `a`. @param {number[]} a @param {number[]} b */
export const times = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

/** The turn back. @param {number[]} q */
export const undo = ([x, y, z, w]) => [-x, -y, -z, w];

/** A turn to the left by `yaw` radians, level. @param {number} yaw */
export const level = (yaw) => about(0, 1, 0, yaw);

/**
 * Which way a camera points, from a deviceorientation event of its device.
 * @param {{ alpha: number|null, beta: number|null, gamma: number|null }} e  degrees; null without a sensor
 * @param {number} [screenAngle]  screen.orientation.angle, as the picture comes the way up the screen is
 * @param {boolean} [front]  the front camera looks the other way
 * @returns {number[]|null}
 */
export function pointing({ alpha, beta, gamma }, screenAngle = 0, front = false) {
  if (alpha === null || beta === null || gamma === null) return null;
  const device = times(about(0, 1, 0, alpha * RAD), times(about(1, 0, 0, beta * RAD), about(0, 0, 1, -gamma * RAD)));
  const back = times(device, about(1, 0, 0, -Math.PI / 2)); // out of its back, not its top edge
  const upright = times(back, about(0, 0, 1, -screenAngle * RAD));
  return front ? times(upright, about(0, 1, 0, Math.PI)) : upright;
}

/** Which way a headset's cameras point, from the way its wearer faces: some way down from there. @param {number[]} facing @param {number} down  radians */
export const lookingOut = (facing, down) => times(facing, about(1, 0, 0, -down));

/** The way it looks, of length 1. @param {number[]} q */
const along = ([x, y, z, w]) => [-2 * (x * z + w * y), -2 * (y * z - w * x), -1 + 2 * (x * x + y * y)];

/** How far up a direction is, radians. @param {number[]} q */
export const height = (q) => Math.asin(Math.min(1, Math.max(-1, along(q)[1])));

/**
 * Which way a direction heads, level: radians to the left of -z. Straight up or down, its upper edge
 * tells, as for someone looking at their feet.
 * @param {number[]} q
 */
export function heading(q) {
  const [x, y, z, w] = q;
  let [fx, fy, fz] = along(q);
  if (Math.hypot(fx, fz) < 0.2) {
    const s = fy > 0 ? -1 : 1;
    fx = s * 2 * (x * y - w * z);
    fz = s * 2 * (y * z + w * x);
  }
  return Math.atan2(-fx, -fz);
}

/** A reading as it is sent: when, by the camera's clock (ms), and the direction. @param {number} t @param {number[]} q */
export const packTurn = (t, q) => Float64Array.of(t, ...q);

/** A reading as it came, or null when it isn't one. @param {unknown} data @returns {{ t: number, q: number[] }|null} */
export function readTurn(data) {
  let bytes;
  if (data instanceof ArrayBuffer) bytes = data;
  else if (ArrayBuffer.isView(data)) bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  if (bytes?.byteLength !== 40) return null;
  const [t, ...q] = new Float64Array(bytes);
  const length = Math.hypot(...q);
  return Number.isFinite(t) && Math.abs(length - 1) < 0.01 ? { t, q: q.map((n) => n / length) } : null;
}

/** How far a locked picture may leave its place, radians, and how fast it comes back, s. */
const LEASH = 0.08;
const BACK_S = 1;

/** How soon it is before you again once you have turned from it: within about 4.7 / COME s. And how close that is, radians. */
const COME = 6;
const THERE = 0.035;
/** So far down you only glance, at your hands or a table, and it isn't to come there: radians. */
const GLANCE = 0.6;

/**
 * Which way the screen faces: level, the way it was put, or turned as the camera is. The camera's
 * heading is lined up with the way the screen was put, so that it doesn't jump when it begins to turn.
 * Or it is locked: it stays before you, and what the camera sees goes past in it. Then it can also come
 * along when you turn yourself.
 */
export function createAim() {
  let put = 0;
  /** How far up it is: level, unless it comes along with you. */
  let rise = 0;
  /** Whether it is on its way to where you look now, and how fast it goes, to the left and up: radians/s. */
  let coming = false;
  let speed = [0, 0];
  const front = () => times(level(put), about(1, 0, 0, rise));
  /** What to add to the camera's heading; null until it's lined up. @type {number|null} */
  let apart = null;
  let q = level(0);
  /** Locked: the way the camera points that is straight ahead, which comes after it. @type {number[]|null} */
  let ahead = null;
  return {
    /** Straight ahead, where it was put or has come to. */
    get front() {
      return front();
    },
    /** Puts it straight ahead of someone facing `yaw`, wherever the camera now points. @param {number} yaw @param {number} [up]  and so far up */
    place(yaw, up = 0) {
      put = yaw;
      rise = up;
      coming = false;
      speed = [0, 0];
      apart = ahead = null;
      q = front();
    },
    /** The camera is another, or looks out of its other side: lines up anew, the screen staying put. */
    loosen() {
      put = heading(q);
      apart = ahead = null;
    },
    /** Staying the way it faces, and level again. */
    hold() {
      if (apart !== null || ahead) this.loosen();
      return (q = front());
    },
    /**
     * Comes along with you, before `hold` or `lock`. Tied to your head you could never look at its edges. So it stays
     * where it is as long as you look at it, and once you look past it, it glides to where you look now. For a glance
     * down it doesn't: it comes back from above for that, but no lower than level.
     * @param {number[]} facing  which way you do @param {number[]} reach  how far aside, and up or down, that is still at it: radians @param {number} dt  s
     */
    come(facing, [aside, up], dt) {
      const looks = height(facing);
      const left = heading(facing) - put;
      const to = [Math.atan2(Math.sin(left), Math.cos(left)), (looks < Math.min(0, rise) && looks > -GLANCE ? Math.min(0, rise) : looks) - rise];
      if (Math.abs(heading(times(undo(front()), facing))) > aside || Math.abs(to[1]) > up) coming = true;
      if (Math.hypot(...to) < THERE) coming = false;
      speed = speed.map((v, i) => (coming ? v + (COME * COME * to[i] - 2 * COME * v) * dt : v * Math.exp(-2 * COME * dt)));
      put += speed[0] * dt;
      rise += speed[1] * dt;
    },
    /** As the camera is turned. @param {number[]} way  where it points */
    turn(way) {
      if (ahead) this.loosen();
      apart ??= put - heading(way);
      return (q = times(level(apart), way));
    },
    /**
     * Straight ahead, wherever the camera is turned. Nobody holds one still, though, or their head: so the picture
     * goes with it at first, as far as the leash lets it, and then comes back. What trembles then is the picture's
     * place and not what is in it, which stays put as in `turn`, and glides on from there.
     * @param {number[]} way  where it points, also between two frames @param {number} dt  s
     */
    lock(way, dt) {
      if (apart !== null) this.loosen();
      const [x, y, z, w] = times(undo(ahead ?? way), way);
      const far = Math.hypot(x, y, z);
      const off = Math.min(LEASH, 2 * Math.atan2(far, Math.abs(w)) * Math.exp(-dt / BACK_S));
      const part = far ? (Math.sin(off / 2) / far) * (w < 0 ? -1 : 1) : 0;
      const left = [x * part, y * part, z * part, Math.cos(off / 2)];
      ahead = times(way, undo(left));
      return (q = times(front(), left));
    },
  };
}

/** How fast two devices' clocks may drift apart: 50 ms in 1000 s. */
const DRIFT = 5e-5;

/**
 * How far another device's clock is from this one's. What it sends carries its time, and arrives later
 * by the difference between the two and its time on the way. So the least lateness seen is the
 * difference, but for the quickest message's few ms.
 */
export function createClocks() {
  let apart = Infinity;
  let heardAt = 0;
  return {
    /** What to add to its time, ms. */
    get apart() {
      return apart;
    },
    /** @param {number} t  by its clock, ms @param {number} arrived  by this one's */
    heard(t, arrived) {
      apart = Math.min(apart + Math.max(0, arrived - heardAt) * DRIFT, arrived - t);
      heardAt = arrived;
    },
    clear() {
      apart = Infinity;
    },
  };
}

/** Browsers tell only of changes. After a longer silence than this, the camera was still, and moved just now. */
const STILL_MS = 100;
const MOVED_MS = 20;
const KEEP_MS = 6000;

/** Where the camera pointed lately. */
export function createTurns() {
  /** @type {{ t: number, q: number[] }[]} */
  const readings = [];
  const clocks = createClocks();
  return {
    get any() {
      return readings.length > 0;
    },
    /** A time of this device's clock, by the camera's. @param {number} time */
    theirs: (time) => time - clocks.apart,
    /** @param {{ t: number, q: number[] }} reading @param {number} arrived  by this device's clock, ms */
    add({ t, q }, arrived) {
      clocks.heard(t, arrived);
      if (readings.length && t <= readings[readings.length - 1].t) return;
      readings.push({ t, q });
      while (readings.length > 2 && readings[1].t < t - KEEP_MS) readings.shift();
    },
    /** Where it pointed at a time of this device's clock: between two readings, a blend of them. @param {number} time @returns {number[]} */
    at(time) {
      const t = time - clocks.apart;
      // The last reading not after it, by halving: timing.js asks thousands of times.
      let i = 0;
      for (let end = readings.length - 1; i < end; ) {
        const middle = (i + end + 1) >> 1;
        if (readings[middle].t > t) end = middle - 1;
        else i = middle;
      }
      const a = readings[i];
      const b = readings[i + 1];
      if (!b || t <= a.t) return a.q;
      const from = b.t - a.t > STILL_MS ? b.t - MOVED_MS : a.t;
      const k = Math.min(1, Math.max(0, (t - from) / (b.t - from)));
      const near = a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3] < 0 ? -1 : 1;
      const q = a.q.map((n, j) => n * (1 - k) + b.q[j] * near * k);
      const length = Math.hypot(...q);
      return q.map((n) => n / length);
    },
  };
}
