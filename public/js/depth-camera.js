// The tablet's camera in 3D. Chrome's AR (Google's ARCore) gives with each picture where the tablet is,
// which way it points, and how far things are. The picture goes on as a video track like any camera's, a
// number written into it (strip.js), and the rest with the same number beside it (depth.js).
//
// AR takes the camera for itself, the main one: the ordinary camera has to be let go first, and this one
// before that comes back. It fills the screen too, with the page's own words and buttons over it.
import { ABOUT, gridOf, HERE, isWithin, layOver, sharpened } from './depth.js';
import { createSteady } from './steady.js';
import { SHARE, WRITE_STRIP } from './strip.js';

/** The picture's longer side, px: as sharp as the ultrawide's flat one, and it leaves the tablet time for the rest. */
const LONGER = 1280;
/** What is known still, though not measured anew, is sent again so often, for a device that has come since. */
const AGAIN_MS = 1000;
/** After so many frames that went wrong in a row, it is taken to be broken. */
const BROKEN = 30;

/** Any of this isn't in TypeScript's list yet. */
const { XRWebGLBinding: Binding, XRWebGLLayer: Layer, MediaStreamTrackGenerator: Generator } = /** @type {any} */ (globalThis);

/** Whether this device has it. */
export async function seesDepth() {
  if (!navigator.xr || !Generator || !(Binding && 'getCameraImage' in Binding.prototype)) return false;
  return navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
}

/** Why it didn't start, and what to do. @param {any} error */
export function whyNoDepth(error) {
  switch (error?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '3D needs your permission to see the room and the camera’s picture. Try again, and allow it when the browser asks.';
    case 'InvalidStateError':
      return 'Another page is showing AR. Close it, then try again.';
    default:
      return `3D didn’t start: ${error?.message || error}`;
  }
}

const DRAW = `#version 300 es
precision highp float;
uniform sampler2D camera;
uniform vec2 size;
uniform int number;
out vec4 colour;
${WRITE_STRIP}
void main() {
  vec2 at = gl_FragCoord.xy / size;
  if (at.y < ${SHARE}) colour = vec4(vec3(strip(at.x, number)), 1.0);
  else colour = vec4(texture(camera, vec2(at.x, (at.y - ${SHARE}) / ${1 - SHARE})).rgb, 1.0);
}`;
const FILL = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0, 0.0, 1.0);
}`;

/** Draws the camera's picture, and the strip below it, on a canvas of its own. @param {WebGL2RenderingContext} gl */
function createDrawing(gl) {
  const program = gl.createProgram();
  for (const [type, source] of /** @type {[number, string][]} */ ([[gl.VERTEX_SHADER, FILL], [gl.FRAGMENT_SHADER, DRAW]])) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`the picture can’t be drawn: ${gl.getProgramInfoLog(program)}`);
  const [size, number] = ['size', 'number'].map((name) => gl.getUniformLocation(program, name));
  // The browser's texture has no smaller copies of itself, so it's read without.
  const sampler = gl.createSampler();
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.samplerParameteri(sampler, key, value);
  const { canvas } = gl;
  /** @param {WebGLTexture} picture @param {{ width: number, height: number }} its @param {number} n */
  return (picture, its, n) => {
    const scale = Math.min(1, LONGER / Math.max(its.width, its.height));
    const sixteens = (px) => Math.round((px * scale) / 16) * 16; // as video is coded
    const [width, height] = [sixteens(its.width), sixteens(its.height / (1 - SHARE))];
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.bindSampler(0, sampler);
    gl.uniform2f(size, width, height);
    gl.uniform1i(number, n);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };
}

const place = ({ x, y, z }) => [x, y, z];

/** What it knows: where the tablet is, and how far things are; and whether the browser tells that at all. @typedef {{ placed: boolean, deep: boolean, measures: boolean }} Knows */

/**
 * Starts it. The browser only lets someone's tap do that, and asks them the first time.
 * @param {object} o
 * @param {HTMLElement} o.over  what is shown over the camera's picture
 * @param {(taken: import('./depth.js').Taken) => void} o.onTaken  with each picture
 * @param {(knows: Knows) => void} o.onKnows  when that changes
 * @param {(why: unknown) => void} o.onEnd  it ended, and not by `close`: someone left it, or it went wrong
 * @returns {Promise<{ track: MediaStreamTrack, close: () => Promise<void>, describe: () => string }>}
 */
export async function openDepthCamera({ over, onTaken, onKnows, onEnd }) {
  const session = await navigator.xr.requestSession('immersive-ar', /** @type {any} */ ({
    requiredFeatures: ['camera-access'],
    optionalFeatures: ['depth-sensing', 'dom-overlay'],
    domOverlay: { root: over },
    // Chrome on Android has only this one use, and either format holds millimetres in 16 bits.
    depthSensing: { usagePreference: ['cpu-optimized'], dataFormatPreference: ['luminance-alpha', 'unsigned-short'] },
  }));
  /** @type {any} */
  let track = null;
  let closing = false;
  /** @type {unknown} */
  let why = null;
  session.addEventListener('end', () => {
    track?.stop();
    if (!closing) onEnd(why);
  });
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', /** @type {any} */ ({ xrCompatible: true, alpha: false, antialias: false, depth: false }));
    if (!gl) throw new Error('this browser can’t draw it');
    await gl.makeXRCompatible?.();
    const draw = createDrawing(gl);
    const layer = new Layer(session, gl, { alpha: true, antialias: false, depth: false });
    await session.updateRenderState({ baseLayer: layer });
    const binding = new Binding(session, gl);
    const space = await session.requestReferenceSpace('local');
    track = new Generator({ kind: 'video' });
    const frames = track.writable.getWriter();

    let number = 0;
    let wrong = 0;
    let knew = '';
    let measures = true;
    // Since it was last asked what it gives.
    let count = { pictures: 0, maps: 0, left: 0, work: 0, since: performance.now() };
    let sizes = '';
    /** @type {{ key: string, lay: ReturnType<typeof layOver> }|null} */
    let laid = null;
    const steady = createSteady();
    let last = new Uint16Array(0);
    /** What was last known, and where the tablet was. @type {{ grid: import('./depth.js').Grid, camera: { at: number[], q: number[] }, sent: number }|null} */
    let kept = null;
    /**
     * ARCore goes by how things shift as the tablet moves, so at rest it soon knows no distances any more.
     * What it knew holds as long as the tablet is about there.
     * @param {{ at: number[], q: number[] }} camera @param {number} time
     */
    const stillKnown = (camera, time) => {
      if (!kept || !isWithin(kept.camera, camera, ABOUT)) return null;
      if (time - kept.sent < AGAIN_MS || !isWithin(kept.camera, camera, HERE)) return 'as before';
      kept.sent = time;
      return kept.grid;
    };
    /**
     * How far things are: a grid, or null when that isn't known, or 'as before'. With nothing new, Chrome
     * gives the last map again, which belongs to where the tablet was then.
     * @param {any} frame @param {any} view @param {{ at: number[], q: number[], lens: number[] }} camera @param {number} time
     */
    const depth = (frame, view, camera, time) => {
      let info = null;
      try {
        info = measures && frame.getDepthInformation(view);
      } catch (err) {
        measures = false; // it was asked for, but the browser didn't grant it
        console.warn('telep: this browser gives no depth', err);
      }
      if (!info) return stillKnown(camera, time);
      const { width, height, normDepthBufferFromNormView: { matrix } } = info;
      const key = [width, height, ...matrix].join();
      if (laid?.key !== key) laid = { key, lay: layOver({ width, height, matrix }) };
      const values = new Uint16Array(info.data);
      if (values.length === last.length && values.every((value, i) => value === last[i])) return 'as before';
      last = values.slice();
      const measured = gridOf(values, info.rawValueToMeters, laid.lay);
      if (!measured) return stillKnown(camera, time);
      count.maps++;
      kept = { grid: sharpened(steady.take(measured, camera)), camera, sent: time };
      return kept.grid;
    };
    /** @param {number} time @param {any} frame */
    const each = (time, frame) => {
      const began = performance.now();
      session.requestAnimationFrame(each);
      try {
        // Nothing of the page's own over the camera, but Chrome wants to be told so each time.
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        const view = frame.getViewerPose(space)?.views[0];
        const picture = view?.camera && binding.getCameraImage(view.camera);
        /** @type {ReturnType<typeof depth>} */
        let map = null;
        if (picture) {
          number = (number + 1) % 256;
          draw(picture, view.camera, number);
          // A frame the video coder has no time for is left out, rather than waited for.
          if (frames.desiredSize > 0) frames.write(new VideoFrame(canvas, { timestamp: Math.round(time * 1000) })).catch(() => {});
          else count.left++;
          const { position, orientation } = view.transform;
          const p = view.projectionMatrix;
          const camera = { at: place(position), q: [...place(orientation), orientation.w], lens: [p[0], p[5], p[8], p[9]] };
          map = depth(frame, view, camera, time);
          const grid = map === 'as before' ? null : map;
          if (grid) sizes = `${view.camera.width} × ${view.camera.height} with depth ${grid.cols} × ${grid.rows}`;
          else if (!map) sizes = `${view.camera.width} × ${view.camera.height}`;
          count.pictures++;
          onTaken({ number, t: time, ...camera, grid });
        }
        const knows = { placed: !!picture, deep: !!map, measures };
        const now = JSON.stringify(knows);
        if (now !== knew) onKnows(knows);
        knew = now;
        wrong = 0;
        count.work += performance.now() - began;
      } catch (err) {
        if (++wrong === 1) console.warn('telep: a frame in 3D went wrong', err);
        if (wrong < BROKEN) return;
        why = err;
        session.end();
      }
    };
    session.requestAnimationFrame(each);
    return {
      track,
      /** 'AR gives 1728 × 1080 with depth 144 × 90, 30 a second, 5 ms of work each. The depth wavers by 2.1%.', since the last time it was asked. */
      describe: () => {
        const { pictures, maps, left, work, since } = count;
        count = { pictures: 0, maps: 0, left: 0, work: 0, since: performance.now() };
        if (!pictures) return '';
        const rate = (n) => Math.round((n * 1000) / (count.since - since));
        const fewer = sizes.includes('depth') && maps < 0.9 * pictures ? ` (${maps ? `new depth ${rate(maps)}` : 'the depth as it was, at rest'})` : '';
        const wavers = maps ? ` The depth wavers by ${(100 * steady.wobble).toFixed(1)}%.` : '';
        return `AR gives ${sizes}, ${rate(pictures)} a second${fewer}, ${(work / pictures).toFixed(1)} ms of work each${left ? `; ${left} left out` : ''}.${wavers}`;
      },
      close: () => {
        closing = true;
        return session.end().catch(() => {}); // it may have ended by itself
      },
    };
  } catch (err) {
    closing = true;
    await session.end().catch(() => {});
    throw err;
  }
}
