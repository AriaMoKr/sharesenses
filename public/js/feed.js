// The picture as it arrives: a <video> playing the camera's stream, a texture of it for three, and
// how old each frame is when it can be shown.
import * as THREE from 'three';
import { createMedian } from './numbers.js';

/** Without word of a new frame for this long, the picture is taken as it is: a browser may stop telling in VR. */
const QUIET_MS = 250;
/** And after this long the last delay says nothing about now. */
const STALE_MS = 2000;
/** For a browser that doesn't tell when a frame was taken. */
const USUAL_DELAY_MS = 120;

export function createFeed() {
  const video = document.createElement('video');
  video.muted = true; // the sound comes by itself (camera-page.js)
  video.playsInline = true;
  video.autoplay = true;
  // three takes each new frame when the browser says there is one (requestVideoFrameCallback).
  const texture = new THREE.VideoTexture(video);
  texture.colorSpace = THREE.SRGBColorSpace;

  const delay = createMedian();
  let toldAt = -Infinity;
  let takenAt = 0;
  /** @type {''|'capture'|'arrival'} */
  let clock = '';
  let count = 0;
  /** @param {number} now @param {any} frame */
  function onFrame(now, frame) {
    toldAt = performance.now();
    // For a frame from another device, captureTime is the browser's own estimate of when the camera
    // took it, on this device's clock.
    if (frame.captureTime) delay.add((frame.expectedDisplayTime ?? now) - frame.captureTime);
    takenAt = frame.captureTime ?? now - USUAL_DELAY_MS;
    clock = frame.captureTime ? 'capture' : 'arrival';
    count++;
    video.requestVideoFrameCallback(onFrame);
  }
  if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(onFrame);

  const ready = () => video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth > 0;
  return {
    video,
    texture,
    /** Whether there is a picture to show. */
    get ready() {
      return ready();
    },
    /** From the camera taking a frame to the headset being able to show it, in ms, or null. */
    get delay() {
      return performance.now() - toldAt > STALE_MS ? null : delay.value;
    },
    /** Another number for each frame taken into the texture. */
    get frame() {
      return count;
    },
    /** When the camera took that frame, by this device's clock (performance.now). */
    get takenAt() {
      return takenAt;
    },
    /**
     * How it knows: from the browser's capture time, or from the frame's arrival, as in the first
     * second or two, while the browser compares the two devices' clocks. '' for a picture taken as it
     * is, which may be the last one again.
     */
    get clock() {
      return clock;
    },
    /** @param {MediaStream|null} stream */
    play(stream) {
      if (video.srcObject === stream) return;
      video.srcObject = stream;
      delay.clear();
      if (stream) video.play().catch(() => {}); // muted, so always allowed; replaced streams abort it
    },
    /** Every frame: takes the picture as it is, where the browser doesn't say when it changes. */
    refresh() {
      if (!ready() || performance.now() - toldAt <= QUIET_MS) return;
      texture.needsUpdate = true;
      takenAt = performance.now() - (delay.value ?? USUAL_DELAY_MS);
      clock = '';
      count++;
    },
  };
}
