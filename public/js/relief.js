// The scene in 3D: the camera's picture, laid over the shape of what it saw (depth.js).
//
// It stands where the camera says it was, at its real size, so what doesn't move stays put while the
// camera is carried about, and you can lean to look round it. Which place and depth belong to a picture
// is told by the number written into it (strip.js), and the graphics chip looks them up itself: however
// late a picture is, it's always laid over what was measured with it.
//
// The two come different ways, and either can be there first. So the last few pictures are kept, and the
// newest one is shown that is complete.
//
// The same pictures can be shown flat, before you or at a spot (screen.js), and at a spot raised a little,
// as a relief.
import * as THREE from 'three';
import { createFilling, createTarget, drawAside } from './aside.js';
import { ABOUT, isWithin } from './depth.js';
import { createMedian } from './numbers.js';
import { READ_STRIP, SHARE } from './strip.js';
import { createClocks } from './turns.js';

/** How many pictures are kept: what goes with one can come so many pictures later. */
const SLOTS = 8;
/** How many depths are kept: a picture can come so many later than its own. */
const LAYERS = 32;

const SPACE = 0;
const FLAT = 1;
const SPOT = 2;

const VERTEX = `
uniform sampler2D strips;
uniform int turn;
uniform highp sampler2D frames;
uniform highp sampler2DArray depths;
uniform ivec2 size;
uniform int way;
uniform bool turns;
uniform float far;
uniform float scale;
uniform vec4 sheet;
uniform float mid;
out vec2 cell;
out vec3 at;
flat out int layer;
flat out int slot;

vec4 told(int number, int what) { return texelFetch(frames, ivec2(what, number), 0); }
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }

void main() {
  // The newest picture that is complete, and the one whose depth it has: its own, or one a little before.
  int now = 0;
  int least = 256;
  slot = -1;
  for (int i = 0; i < ${SLOTS}; i++) {
    vec4 strip = texelFetch(strips, ivec2(i, 0), 0);
    int number = int(strip.r * 255.0 + 0.5);
    int age = (turn - int(strip.b * 255.0 + 0.5) + 256) % 256;
    if (strip.g > 0.5 && age < least && told(number, 3).x > 0.5) {
      least = age;
      slot = i;
      now = number;
    }
  }
  if (slot < 0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  int from = int(told(now, 3).y + 0.5);
  layer = int(told(from, 1).w + 0.5) - 1;

  // 1 / distance, and the way there.
  float near = layer < 0 ? 1.0 / far : texelFetch(depths, ivec3(gl_VertexID % size.x, gl_VertexID / size.x, layer), 0).r;
  vec2 where = vec2(2.0 * position.x - 1.0, 1.0 - 2.0 * position.y);
  vec4 lens = told(from, 2);
  vec3 ahead = vec3((where + lens.zw) / lens.xy, -1.0);

  cell = position.xy * vec2(size) - 0.5;
  at = vec3(position.xy, 1.0);
  vec3 p;
  if (way == ${SPACE}) {
    p = turned(told(from, 0), ahead / near) + told(from, 1).xyz;
    if (from != now) {
      // Where this picture shows it, taken from somewhere else.
      vec3 its = turned(told(now, 0) * vec4(-1.0, -1.0, -1.0, 1.0), p - told(now, 1).xyz);
      vec4 lens = told(now, 2);
      vec2 on = lens.xy * its.xy / max(-its.z, 1e-3) - lens.zw;
      at = vec3(0.5 + 0.5 * on.x, 0.5 - 0.5 * on.y, -its.z);
    }
  } else if (way == ${FLAT}) {
    p = vec3(ahead.xy * scale, -1.0) * far;
    if (turns) p = turned(told(now, 0), p);
  } else {
    // As deep as it would look from where the picture is life-size, but never more than a third of its width.
    float most = 0.3 * sheet.x;
    float lift = layer < 0 ? 0.0 : most * tanh((near / mid - 1.0) * 0.5 * sheet.x * lens.x / most);
    p = vec3(0.5 * where * sheet.xy, lift * sheet.w) + vec3(0.0, sheet.z, 0.0);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FRAGMENT = `
uniform highp sampler2DArray pictures;
uniform highp sampler2DArray depths;
uniform ivec2 size;
uniform int way;
in vec2 cell;
in vec3 at;
flat in int layer;
flat in int slot;
out vec4 colour;

void main() {
  if (at.z <= 0.0 || at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) discard;
  vec2 on = at.xy;
  if (layer >= 0 && way != ${FLAT}) {
    // Between a thing and what is behind it, the surface is stretched over what the camera couldn't see.
    // There it shows more of what is behind, from a cell farther on, rather than the thing smeared out.
    ivec2 a = clamp(ivec2(floor(cell)), ivec2(0), size - 1);
    ivec2 b = min(a + 1, size - 1);
    float n00 = texelFetch(depths, ivec3(a, layer), 0).r;
    float n10 = texelFetch(depths, ivec3(b.x, a.y, layer), 0).r;
    float n01 = texelFetch(depths, ivec3(a.x, b.y, layer), 0).r;
    float n11 = texelFetch(depths, ivec3(b, layer), 0).r;
    if (max(max(n00, n10), max(n01, n11)) > 1.2 * min(min(n00, n10), min(n01, n11)))
      on -= normalize(vec2(n10 + n11 - n00 - n01, n01 + n11 - n00 - n10) + 1e-6) / vec2(size);
  }
  on = clamp(on, 0.0, 1.0);
  // The picture's part of the frame, clear of the strip.
  colour = vec4(textureLod(pictures, vec3(on.x, max(1.0 - on.y * ${1 - SHARE}, ${SHARE + 0.004}), float(slot)), 0.0).rgb, 1.0);
}`;

/** What came with a picture, its depth as depth-worker.js gives it. @typedef {Omit<import('./depth.js').Taken, 'grid'> & { map: import('./depth-worker.js').Map|null }} Taken */
/** What is remembered of that: \`from\` is the number whose depth it has, its own unless it came without. @typedef {Omit<Taken, 'map'> & { deep: boolean, from: number }} Known */
/** A picture that is kept: its number, or null for none, and its place in the order they came. @typedef {{ number: number|null, turn: number }} Slot */

/** @param {THREE.WebGLRenderer} renderer @param {THREE.Texture} texture  the frames, as they come */
export function createRelief(renderer, texture) {
  // For each number: which way the camera pointed; where it was, and the layer its depth is in; its lens;
  // and whether it's known, and the number whose depth it has.
  const table = new Float32Array(256 * 4 * 4);
  const frames = new THREE.DataTexture(table, 4, 256, THREE.RGBAFormat, THREE.FloatType);
  /** @type {THREE.DataArrayTexture} */
  let depths;
  // The pictures that are kept, and for each its number, whether it has one, and its place in the order.
  const strips = createTarget(SLOTS, 1);
  const pictures = new THREE.WebGLArrayRenderTarget(16, 16, SLOTS, { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  const order = { value: 0 };
  const readStrip = createFilling(`uniform sampler2D picture; uniform float order; ${READ_STRIP} void main() { colour = strip(picture); colour.b = order; }`, { picture: { value: texture }, order });
  const copy = createFilling('uniform sampler2D picture; void main() { colour = vec4(textureLod(picture, at, 0.0).rgb, 1.0); }', { picture: { value: texture } });
  const nothing = createFilling('void main() { colour = vec4(0.0); }', {});
  const uniforms = {
    pictures: { value: pictures.texture },
    strips: { value: strips.texture },
    turn: { value: 0 },
    frames: { value: frames },
    depths: { value: /** @type {THREE.Texture|null} */ (null) },
    size: { value: new THREE.Vector2() },
    way: { value: SPACE },
    turns: { value: true },
    far: { value: 4 },
    scale: { value: 1 },
    sheet: { value: new THREE.Vector4() },
    mid: { value: 0.5 },
  };
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, glslVersion: THREE.GLSL3, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.frustumCulled = false;
  mesh.visible = false;

  /** A surface with a corner for each of the grid's cells, the outermost at the picture's edges. @param {number} cols @param {number} rows */
  function shape(cols, rows) {
    const corners = new Float32Array(cols * rows * 3);
    const along = (i, n) => (i === 0 ? 0 : i === n - 1 ? 1 : (i + 0.5) / n);
    for (let i = 0; i < cols * rows; i++) {
      corners[3 * i] = along(i % cols, cols);
      corners[3 * i + 1] = along(Math.floor(i / cols), rows);
    }
    const between = [];
    for (let r = 0; r < rows - 1; r++) for (let i = r * cols; i < (r + 1) * cols - 1; i++) between.push(i, i + cols, i + 1, i + 1, i + cols, i + cols + 1);
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(corners, 3));
    mesh.geometry.setIndex(between);
    depths?.dispose();
    depths = new THREE.DataArrayTexture(new Float32Array(cols * rows * LAYERS), cols, rows, LAYERS);
    depths.format = THREE.RedFormat;
    depths.type = THREE.FloatType;
    depths.needsUpdate = true;
    uniforms.depths.value = depths;
    uniforms.size.value.set(cols, rows);
  }
  shape(16, 10); // for a picture without depth

  /** What came with each number. @type {(Known|null)[]} */
  const known = Array(256).fill(null);
  /** The last that had a depth. @type {Known|null} */
  let deepest = null;
  let layer = 0;
  /** The number whose depth is in each layer. @type {(number|null)[]} */
  const owners = Array(LAYERS).fill(null);

  /** @type {Slot[]} */
  let slots = [];
  let slot = 0;
  let turn = 0; // the last picture's place in the order they came, round 256
  let wipe = true; // the pictures that are kept are of no use any more
  /** The one on show, as the page knows it: a frame or two later than the graphics chip. @type {{ slot: number, known: Known }|null} */
  let seen = null;
  let version = -1; // of the texture, when a picture was last taken from it
  let reading = false;
  let round = 0; // another for each camera, or each time it's started
  const bytes = new Uint8Array(4 * SLOTS);

  const clocks = createClocks();
  const delay = createMedian();
  let heard = { maps: 0, bytes: 0, at: performance.now() };
  /** How many pictures had to wait for what goes with them. */
  let waited = 0;

  /** Forgets what came with a number. @param {number} number */
  function forget(number) {
    table[number * 16 + 12] = 0;
    known[number] = null;
  }

  /** Finds the one on show, as the shader does. */
  function find() {
    const age = (s) => (turn - s.turn + 256) % 256;
    let best = -1;
    slots.forEach((s, i) => {
      if (s.number !== null && known[s.number] && (best < 0 || age(s) < age(slots[best]))) best = i;
    });
    const its = best < 0 ? null : known[slots[best].number];
    if (!its || its === seen?.known) return;
    seen = { slot: best, known: its };
    delay.add(performance.now() - its.t - clocks.apart);
  }

  /** Reads back which numbers the pictures have, when that's ready. */
  function readNumbers() {
    if (reading) return;
    reading = true;
    const mine = round;
    const [last, its] = [slot, turn];
    renderer.readRenderTargetPixelsAsync(strips, 0, 0, SLOTS, 1, bytes).then(
      () => {
        reading = false;
        if (mine !== round) return;
        slots = Array.from({ length: SLOTS }, (_, i) => ({ number: bytes[4 * i + 1] > 127 ? bytes[4 * i] : null, turn: bytes[4 * i + 2] }));
        const { number, turn } = slots[last];
        if (turn === its && number !== null && !known[number]) waited++;
        find();
      },
      (err) => {
        // The chip finds them all the same; the page goes by the newest it was told of.
        console.warn('telep: the pictures’ numbers could not be read', err);
        if (deepest) seen = { slot: last, known: deepest };
      },
    );
  }

  /** @param {number} way @param {ArrayLike<number>} at @param {ArrayLike<number>} q */
  function stand(way, at, q) {
    uniforms.way.value = way;
    mesh.position.fromArray(/** @type {number[]} */ (at));
    mesh.quaternion.fromArray(/** @type {number[]} */ (q));
  }

  return {
    mesh,
    /** What came with the picture on show, and whether that has a depth; null until there is one. */
    get seen() {
      return seen?.known ?? null;
    },
    /** From the camera taking a picture to the headset showing it, ms, or null. */
    get delay() {
      return delay.value;
    },
    /** What came with a picture. @param {Taken} its @param {number} arrived  when, by this device's clock, ms @param {number} size  in bytes */
    add({ number, t, at, q, lens, map }, arrived, size) {
      clocks.heard(t, arrived);
      // The video may stand still while the rest goes on: what is on show keeps what it has.
      const kept = seen?.known;
      if (number === kept?.number || number === kept?.from || (!map && number === deepest?.number)) return;
      if (map) {
        const { cols, rows, near, mid } = map;
        if (cols !== uniforms.size.value.x || rows !== uniforms.size.value.y) {
          shape(cols, rows);
          known.forEach((k, n) => k?.deep && forget(n));
          owners.fill(null);
          deepest = null;
        }
        do layer = (layer + 1) % LAYERS;
        while (kept && owners[layer] === kept.from);
        const owner = owners[layer];
        if (owner !== null) known.forEach((k, n) => k?.from === owner && forget(n));
        owners[layer] = number;
        /** @type {Float32Array} */ (depths.image.data).set(near, layer * near.length);
        depths.addLayerUpdate(layer);
        depths.needsUpdate = true;
        uniforms.mid.value += (mid - uniforms.mid.value) * (deepest ? 0.1 : 1);
        heard.maps++;
        heard.bytes += size;
      }
      // Without a depth of its own, it's laid over the last one, if the camera is about there still.
      const lent = !map && deepest && isWithin(deepest, { at, q }, ABOUT) ? deepest.number : null;
      table.set([...q, ...at, map ? layer + 1 : 0, ...lens, 1, lent ?? number, 0, 0], number * 16);
      known[number] = { number, t, at, q, lens, deep: !!map || lent !== null, from: lent ?? number };
      if (map) deepest = known[number];
      // Those to come had these numbers the last time round, and aren't to be taken for them.
      for (let i = 1; i <= 100; i++) if ((number + i) % 256 !== kept?.number) forget((number + i) % 256);
      frames.needsUpdate = true;
      find();
    },
    /** Another camera, or the same one started anew. */
    clear() {
      for (let n = 0; n < 256; n++) forget(n);
      frames.needsUpdate = true;
      owners.fill(null);
      slots = [];
      deepest = seen = null;
      wipe = true;
      round++;
      delay.clear();
      clocks.clear();
    },
    /** Each time it is drawn: keeps the picture that has come. @param {number} width @param {number} height  of the frames */
    look(width, height) {
      if (texture.version === version || !width || !height) return;
      version = texture.version;
      if (pictures.width !== width || pictures.height !== height) {
        pictures.setSize(width, height, SLOTS);
        wipe = true;
      }
      if (wipe) {
        strips.scissorTest = false;
        strips.viewport.set(0, 0, SLOTS, 1);
        drawAside(renderer, strips, nothing);
        strips.scissorTest = true;
        wipe = false;
      }
      do slot = (slot + 1) % SLOTS;
      while (slot === seen?.slot);
      turn = (turn + 1) % 256;
      order.value = turn / 255;
      uniforms.turn.value = turn;
      strips.viewport.set(slot, 0, 1, 1);
      strips.scissor.copy(strips.viewport);
      drawAside(renderer, strips, readStrip);
      drawAside(renderer, pictures, copy, slot);
      readNumbers();
    },
    /** The scene, at its own size. @param {number[]} spot  where the camera's measure begins in the room @param {number[]} q  how it is turned there @param {number} far  for a picture without depth, m */
    fill(spot, q, far) {
      uniforms.far.value = far;
      stand(SPACE, spot, q);
    },
    /** The picture flat before you, so far off and so large. @param {number[]} eyes @param {number[]} q @param {boolean} turns  as the camera is turned @param {number} far @param {number} scale */
    hang(eyes, q, turns, far, scale) {
      uniforms.turns.value = turns;
      uniforms.far.value = far;
      uniforms.scale.value = scale;
      stand(FLAT, eyes, q);
    },
    /** The picture at a spot, in place of the screen's. @param {{ group: THREE.Object3D, picture: THREE.Object3D }} screen @param {boolean} raised */
    replace({ group, picture }, raised) {
      uniforms.sheet.value.set(picture.scale.x, picture.scale.y, picture.position.y, raised ? 1 : 0);
      stand(SPOT, group.position.toArray(), group.quaternion.toArray());
    },
    /** 'depth 144 × 90, 28 a second, 4.7 kB each, 2 pictures waited for it', since the last time it was asked. */
    describe() {
      const { maps, bytes: total, at } = heard;
      const late = waited;
      heard = { maps: 0, bytes: 0, at: performance.now() };
      waited = 0;
      if (!maps) return 'no depth just now';
      const rate = Math.round((maps * 1000) / (performance.now() - at));
      return `depth ${uniforms.size.value.x} × ${uniforms.size.value.y}, ${rate} a second, ${(total / maps / 1000).toFixed(1)} kB each${late ? `, ${late} picture${late === 1 ? '' : 's'} waited for it` : ''}`;
    },
  };
}
