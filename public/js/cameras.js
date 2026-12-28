// Pure: the camera page's choices, and what they ask the browser for.

/**
 * Picture sizes to ask for. The camera gives the nearest it has; the page shows what came.
 * 4:3 uses the whole sensor, so it sees more above and below than 16:9.
 */
export const PICTURES = [
  { id: '1080', width: 1920, height: 1080, fps: 30, name: '1080p, 30 a second' },
  { id: '1080-60', width: 1920, height: 1080, fps: 60, name: '1080p, 60 a second' },
  { id: '720', width: 1280, height: 720, fps: 30, name: '720p, 30 a second' },
  { id: 'tall', width: 1440, height: 1080, fps: 30, name: '4:3, 1440 × 1080, sees more up and down' },
  { id: 'tall-large', width: 1920, height: 1440, fps: 30, name: '4:3, 1920 × 1440' },
  { id: '2160', width: 3840, height: 2160, fps: 30, name: '4K, 30 a second' },
];

/** The most the picture may use, in Mbit/s. The browser sends less when the network can't carry it. */
export const RATES = [4, 8, 12, 20, 40];
export const DEFAULT_RATE = 12;

/** @param {string} id */
export function pictureFor(id) {
  return PICTURES.find((p) => p.id === id) ?? PICTURES[0];
}

/**
 * getUserMedia's video constraints: the camera chosen, or else the back one. `resizeMode: 'none'`
 * asks for a size the camera itself has, not one the browser crops out of a larger picture, which
 * would narrow the view.
 * @param {{ deviceId?: string, picture: { width: number, height: number, fps: number } }} o
 * @returns {MediaTrackConstraints}
 */
export function videoConstraints({ deviceId = '', picture }) {
  return {
    ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }),
    width: { ideal: picture.width },
    height: { ideal: picture.height },
    frameRate: { ideal: picture.fps },
    // @ts-ignore: Chrome's, not in TypeScript's list
    resizeMode: { ideal: 'none' },
  };
}

/** The microphone's: cleaned up, and without the headset's voice coming out of the speaker. */
export const VOICE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

const SIDES = { back: 'Back', front: 'Front', external: 'External' };

/**
 * A camera's name for the list. Chrome on Android calls them "camera 0, facing back" (older ones
 * "camera2 0, facing back"); other systems name them properly.
 * @param {string} label
 * @param {number} index
 */
export function cameraName(label, index) {
  const m = /^camera2? (\d+), facing (back|front|external)/.exec(label);
  if (m) return `${SIDES[m[2]]} camera ${m[1]}`;
  return label || `Camera ${index + 1}`;
}

/** Why the camera or microphone didn't start, and what to do. @param {any} error @returns {string} */
export function whyNoCamera(error) {
  switch (error?.name) {
    case 'NotAllowedError':
      return 'This page isn’t allowed to use the camera. Allow it in the browser’s site settings, then try again.';
    case 'NotFoundError':
      return 'No camera was found on this device.';
    case 'NotReadableError':
    case 'AbortError':
      return 'The camera didn’t start. Close other apps that use it, then try again.';
    case 'OverconstrainedError':
      return 'That camera isn’t there any more. Choose another.';
    default:
      return `The camera didn’t start: ${error?.message || error}`;
  }
}
