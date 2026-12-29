// A headset's two front cameras, for someone elsewhere to see through with both eyes. Their pictures go out as
// one, twice as wide: the left eye's half, then the right eye's. In one, they stay together on the way, whatever
// the network does. The cameras go on while the wearer is in VR or has their own room before them.
// Or only the left one, for a tablet to see through.
import { whyNoCamera } from './cameras.js';
import { lensOf } from './optics.js';
import { bothCameras, createPairing, LENS, poseOf } from './pair.js';
import { height } from './turns.js';

/** Neither of these is in TypeScript's list yet. */
const { MediaStreamTrackProcessor: Processor, MediaStreamTrackGenerator: Generator } = /** @type {any} */ (globalThis);

/** Of each camera. They have more, but this much was seen to go both ways at once, with 90 drawn a second. */
const WIDTH = 1280;
const HEIGHT = 960;
const RATE = 30;
/** Seconds the two may be half a beat apart before one is opened anew; and at the start, when nobody sees it stop. */
const PATIENT_S = 5;
const EAGER_S = 1;
/** So often it's tried in a row: cameras that never come together are better left alone. */
const TRIES = 6;
/** The browser takes the cameras away as the headset is put down. They're asked for again so often, so far apart. */
const ASKS = 8;
const ASK_MS = 700;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Why the cameras didn't start, and what to do. @param {any} error */
export const whyNoPair = (error) =>
  ['OverconstrainedError', 'NotFoundError'].includes(error?.name)
    ? 'The browser gives this page only your avatar. Tap the lock to the left of the address, allow “Headset cameras”, and start them again.'
    : whyNoCamera(error);

/** The two cameras. They're named only once a camera is allowed, and are there only for a page that asked for them: any other gets the avatar. */
async function find() {
  const { mediaDevices } = navigator;
  const listed = async () => bothCameras(await mediaDevices.enumerateDevices());
  let two = await listed();
  if (!two) {
    const first = await mediaDevices.getUserMedia({ video: { facingMode: { exact: 'environment' }, width: { ideal: WIDTH }, height: { ideal: HEIGHT } } });
    for (const track of first.getTracks()) track.stop();
    two = await listed();
  }
  if (!two) throw new DOMException('there is only the avatar’s camera', 'NotFoundError');
  return two;
}

/**
 * @param {{ onEnd: (why: unknown) => void, one?: boolean }} o  onEnd: the cameras were taken away for good, and not by `close`. one: only the left one
 * @returns {Promise<{ track: MediaStreamTrack, mm: number, pose: import('./pair.js').Pose, describe: () => string, show: (g: CanvasRenderingContext2D) => void, close: () => void }>}
 */
export async function openPairCamera({ onEnd, one = false }) {
  const two = await find();
  const sides = /** @type {const} */ (one ? [0] : [0, 1]);
  const canvas = new OffscreenCanvas(one ? 320 : 2 * WIDTH, one ? 240 : HEIGHT);
  const g = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  const out = new Generator({ kind: 'video' });
  const frames = out.writable.getWriter();
  const pairing = createPairing();
  /** What each camera is giving now. @type {(MediaStreamTrack|null)[]} */
  const tracks = [null, null];
  /** Each one's last picture, while it has no partner. @type {any[]} */
  const last = [null, null];
  let closed = false;
  let busy = false; // opening cameras
  let looks = false; // whether the one's next picture is wanted on the canvas
  // Since it was last asked what it gives.
  let count = { pairs: 0, together: 0, left: 0, work: 0, since: performance.now() };

  /** @param {0|1} side @param {any} frame */
  function take(side, frame) {
    const now = performance.now();
    if (one) {
      count.pairs++;
      if (looks) g.drawImage(frame, 0, 0, canvas.width, canvas.height);
      looks = false;
      if (frames.desiredSize > 0) frames.write(frame).catch(() => {});
      else {
        count.left++;
        frame.close();
      }
      return;
    }
    last[side]?.close();
    last[side] = frame;
    if (!pairing.add(side, frame.timestamp / 1000, now)) return;
    // A pair the video coder has no time for is left out, rather than waited for.
    if (frames.desiredSize > 0) {
      for (const i of [0, 1]) g.drawImage(last[i], i * WIDTH, 0, WIDTH, HEIGHT);
      frames.write(new VideoFrame(canvas, { timestamp: Math.round(now * 1000) })).catch(() => {});
    } else count.left++;
    for (const i of [0, 1]) last[i] = last[i].close() ?? null;
    count.work += performance.now() - now;
  }

  /** Lets a camera go, without that being taken for a loss. @param {0|1} side */
  function letGo(side) {
    const track = tracks[side];
    tracks[side] = null;
    track?.stop();
  }

  /** Opens a camera and takes its pictures from then on. @param {0|1} side */
  async function start(side) {
    letGo(side);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: two[side].deviceId }, width: { ideal: WIDTH }, height: { ideal: HEIGHT }, frameRate: { ideal: RATE } } });
    const [track] = stream.getVideoTracks();
    if (closed) return track.stop();
    tracks[side] = track;
    pairing.restart(side);
    read(side, track).catch((err) => console.warn('telep: a camera’s pictures could not be read', err)).finally(() => tracks[side] === track && lost());
  }
  /** @param {0|1} side @param {MediaStreamTrack} track */
  async function read(side, track) {
    const reader = new Processor({ track }).readable.getReader();
    for (;;) {
      const { value: frame, done } = await reader.read();
      if (done) return;
      if (tracks[side] === track) take(side, frame);
      else frame.close();
    }
  }

  /** The browser took a camera away, as when the headset is put down. */
  async function lost() {
    if (closed || busy) return;
    busy = true;
    /** @type {unknown} */
    let why = null;
    for (let i = 0; i < ASKS && !closed; ) {
      await wait(ASK_MS);
      if (document.visibilityState !== 'visible') continue; // nobody is there to be seen through
      i++;
      try {
        for (const side of sides) await start(side);
        busy = false;
        return;
      } catch (err) {
        why = err;
      }
    }
    if (closed) return;
    close();
    onEnd(why);
  }

  // Which of its pictures each stream has is chance. Opened anew until they're the same ones, the two are of one
  // moment; what moves would else seem nearer or farther than it is.
  let apart = 0; // s
  let tries = 0;
  let met = false;
  const tend = one ? 0 : setInterval(async () => {
    const { pairs, together } = pairing.take();
    count.pairs += pairs;
    count.together += pairs * together;
    if (busy || pairs < 10) return;
    if (together > 0.5) {
      met = true;
      apart = tries = 0;
    } else apart++;
    if (apart < (met ? PATIENT_S : EAGER_S) || tries >= TRIES) return;
    apart = 0;
    tries++;
    busy = true;
    try {
      await start(1);
      busy = false;
    } catch (err) {
      busy = false;
      if (!closed) lost();
    }
  }, 1000);

  function close() {
    closed = true;
    clearInterval(tend);
    letGo(0);
    letGo(1);
    for (const i of [0, 1]) last[i] = last[i]?.close() ?? null;
    out.stop();
  }

  try {
    for (const side of sides) await start(side);
  } catch (err) {
    close();
    throw err;
  }
  const pose = poseOf(tracks[0]?.getSettings(), tracks[1]?.getSettings());
  const down = `${pose.told ? 'They look' : 'The browser doesn’t say how far down they look, so that’s taken to be'} ${((-height(pose.looks) * 180) / Math.PI).toFixed(1)}°${pose.told ? ` down, and sit ${(pose.apart * 1000).toFixed(1)} mm apart` : ''}.`;
  return {
    track: out,
    mm: lensOf(LENS),
    /** How they sit on the headset. */
    pose,
    /** 'Each camera gives 1280 × 960, 30 a second, 99% of them at the same moment, 1.5 ms of work a pair.', since the last time it was asked. */
    describe() {
      const { pairs, together, left, work, since } = count;
      count = { pairs: 0, together: 0, left: 0, work: 0, since: performance.now() };
      if (!pairs) return '';
      if (one) return `The left camera gives ${WIDTH} × ${HEIGHT}, ${Math.round((pairs * 1000) / (count.since - since))} a second${left ? `; ${left} left out` : ''}.`;
      return `Each camera gives ${WIDTH} × ${HEIGHT}, ${Math.round((pairs * 1000) / (count.since - since))} a second, ${Math.round((100 * together) / pairs)}% of them at the same moment, ${(work / pairs).toFixed(1)} ms of work a pair${left ? `; ${left} left out` : ''}. ${down}`;
    },
    /** What is sent, small, for whoever sends it: the left eye's. */
    show(small) {
      small.drawImage(canvas, 0, 0, one ? canvas.width : WIDTH, canvas.height, 0, 0, small.canvas.width, small.canvas.height);
      looks = true;
    },
    close,
  };
}
