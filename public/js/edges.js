// Where things end in a picture in 3D, for relief.js: worked out by the graphics chip, once for each picture.
//
// The depth is coarse: one of its cells is some 9 points of the picture wide, so an outline cut along the cells
// is a staircase. But nearly always the picture itself shows where a thing ends, by its colour. So wherever
// there is a step in the depth, two surfaces take the place of the one: the near thing's, continued outward for
// some cells, and that of what is behind, continued inward under it. For each point of the picture its colour
// then tells which of the two it's on, and the near one is cut out along that.
//
// How the colours tell them apart is found around each cell by itself, as the plane through the colours that
// best parts the near cells from the far ones (a guided filter, He et al. 2010). Where the colours don't tell,
// what remains is how many of the cells about are near: that rounds the staircase off.
import * as THREE from 'three';
import { createFilling, createTarget, drawAside } from './aside.js';
import { SHARE } from './strip.js';

/** How far around a cell it's looked, in cells. */
const REACH = 4;
/** And how far from a step the two surfaces go. */
const LAPS = 2;
/** So much out of the plane, for how near things are there, is a step and no slope. */
const STEP = 0.07;
/** Colours that differ less than this (its square) don't tell things apart, but are the camera's and the video's noise. */
const NOISE = 0.004;

/** What the shaders share: which picture is on show, and where it shows what the depth has. */
export const CHOSEN = `
uniform sampler2D choice;
uniform highp sampler2D frames;
uniform highp sampler2DArray pictures;
uniform highp sampler2DArray depths;
uniform ivec2 size;
vec4 told(int number, int what) { return texelFetch(frames, ivec2(what, number), 0); }
/** The slot of the one on show, or -1; its number; the number whose depth it has; the layer that is in, or -1. */
ivec4 chosen() { return ivec4(texelFetch(choice, ivec2(0), 0) * 255.0 + 0.5) - ivec4(1, 0, 0, 1); }
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
/** The way to what the depth has there, 1 m ahead. Places are 0 to 1, from the upper left. */
vec3 ahead(int number, vec2 there) {
  vec4 lens = told(number, 2);
  return vec3((vec2(2.0 * there.x - 1.0, 1.0 - 2.0 * there.y) + lens.zw) / lens.xy, -1.0);
}
/** Where a picture shows a place that is so near on that way, though the depth is another's; and how far ahead. */
vec3 shown(ivec4 its, vec2 there, float near) {
  if (its.y == its.z) return vec3(there, 1.0);
  vec3 p = turned(told(its.z, 0), ahead(its.z, there) / near) + told(its.z, 1).xyz;
  vec3 seen = turned(told(its.y, 0) * vec4(-1.0, -1.0, -1.0, 1.0), p - told(its.y, 1).xyz);
  vec4 lens = told(its.y, 2);
  vec2 on = lens.xy * seen.xy / max(-seen.z, 1e-3) - lens.zw;
  return vec3(0.5 + 0.5 * on.x, 0.5 - 0.5 * on.y, -seen.z);
}
/** The picture there: its part of the frame, clear of the strip. */
vec3 picture(vec2 on, int slot) { return textureLod(pictures, vec3(on.x, max(1.0 - on.y * ${1 - SHARE}, ${SHARE + 0.004}), float(slot)), 0.0).rgb; }
bool within(vec3 at) { return at.z > 0.0 && at.x >= 0.0 && at.x <= 1.0 && at.y >= 0.0 && at.y <= 1.0; }`;

/** How much a point of the picture is of the near thing: more than half, and it's on that. */
export const TELL = `
uniform sampler2D parting;
uniform sampler2D behind;
float nearness(vec3 seen, vec2 there) {
  vec4 by = texture(parting, there);
  // Farther from the step the depth is right, whatever the colours say. The near thing goes on beyond it for
  // up to a cell, but hardly ever ends before it.
  float about = texture(behind, there).a;
  float unsure = smoothstep(0.03, 0.15, about) * smoothstep(0.2, 0.5, 1.0 - about);
  return mix(about, dot(by.rgb, seen) + by.a, unsure);
}
/** The colour there, smoothed a little: the video has colours only for every other point, and noise. */
vec3 around(vec2 on, vec2 point, int slot) {
  return 0.25 * (picture(on + point * vec2(-0.9, -0.4), slot) + picture(on + point * vec2(0.4, -0.9), slot) + picture(on + point * vec2(0.9, 0.4), slot) + picture(on + point * vec2(-0.4, 0.9), slot));
}`;

/** The newest picture that is complete. @param {number} slots */
const CHOOSE = (slots) => `
uniform sampler2D strips;
uniform int turn;
uniform highp sampler2D frames;
vec4 told(int number, int what) { return texelFetch(frames, ivec2(what, number), 0); }
void main() {
  colour = vec4(0.0);
  int least = 256;
  for (int i = 0; i < ${slots}; i++) {
    vec4 strip = texelFetch(strips, ivec2(i, 0), 0);
    int number = int(strip.r * 255.0 + 0.5);
    int age = (turn - int(strip.b * 255.0 + 0.5) + 256) % 256;
    if (strip.g < 0.5 || age >= least || told(number, 3).x < 0.5) continue;
    least = age;
    // Its depth is its own, or that of one a little before.
    float from = told(number, 3).y;
    colour = vec4(float(i + 1), float(number), from, told(int(from + 0.5), 1).w) / 255.0;
  }
}`;

/** For each cell of a square that reaches so far. @param {number} reach */
const EACH = (reach) => `for (int y = -${reach}; y <= ${reach}; y++) for (int x = -${reach}; x <= ${reach}; x++)`;

/** The picture's colour at each of the depth's cells; and 0 where it doesn't show that, 1 where it does, and 0.5 beside a step, where a cell can have something of both sides. */
const COLOURS = `${CHOSEN}
void main() {
  ivec4 its = chosen();
  colour = vec4(0.0);
  if (its.x < 0 || its.w < 0) return;
  ivec2 cell = ivec2(gl_FragCoord.xy);
  vec3 at = shown(its, (vec2(cell) + 0.5) / vec2(size), texelFetch(depths, ivec3(cell, its.w), 0).r);
  if (!within(at)) return;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 16; i++) sum += picture(at.xy + (vec2(i % 4, i / 4) - 1.5) / (4.0 * vec2(size)), its.x);
  float least = 1e9, most = 0.0;
  ${EACH(2)} {
    float near = texelFetch(depths, ivec3(clamp(cell + ivec2(x, y), ivec2(0), size - 1), its.w), 0).r;
    least = min(least, near);
    most = max(most, near);
  }
  colour = vec4(sum / 16.0, most > 1.25 * least ? 0.5 : 1.0);
}`;

/** The sum of x² over a square that reaches so far. */
const SQUARES = (reach) => ((2 * reach + 1) * reach * (reach + 1) * (2 * reach + 1)) / 3;
/** Whether there is a step within so many cells: how far the farthest is out of the plane that fits them best. */
const STEPS = (name, reach) => `
bool ${name}(ivec2 mid, int layer) {
  float n = ${(2 * reach + 1) ** 2}.0, sum = 0.0, off = 0.0;
  vec2 slope = vec2(0.0);
  ${EACH(reach)} {
    float near = texelFetch(depths, ivec3(mid + ivec2(x, y), layer), 0).r;
    sum += near;
    slope += near * vec2(x, y);
  }
  slope /= ${SQUARES(reach).toFixed(1)};
  ${EACH(reach)} off = max(off, abs(texelFetch(depths, ivec3(mid + ivec2(x, y), layer), 0).r - sum / n - dot(slope, vec2(x, y))));
  return off > ${STEP} * sum / n;
}`;

/**
 * For each cell: how near the two surfaces are, whether it's by a step, and how sure the colour behind is; how
 * the colours part them; and what colour there is behind, and how many of the cells about are near.
 */
const EDGES = `${CHOSEN}
uniform sampler2D colours;
/** The cells of one surface about here: how much they count, and the sums for the plane that fits them best. */
struct Plane { float n; vec2 x; vec3 xx; float d; vec2 xd; };
void add(inout Plane s, float w, vec2 x, float d) {
  s.n += w;
  s.x += w * x;
  s.xx += w * vec3(x.x * x.x, x.x * x.y, x.y * x.y);
  s.d += w * d;
  s.xd += w * x * d;
}
/** How near that plane is here. */
float here(Plane s) {
  vec2 x = s.x / s.n;
  float d = s.d / s.n;
  vec3 xx = s.xx / s.n - vec3(x.x * x.x, x.x * x.y, x.y * x.y) + vec3(0.3, 0.0, 0.3); // rather level, where the cells are few
  vec2 xd = s.xd / s.n - x * d;
  vec2 slope = vec2(xx.z * xd.x - xx.y * xd.y, xx.x * xd.y - xx.y * xd.x) / (xx.x * xx.z - xx.y * xx.y);
  return clamp(d - dot(slope, x), 0.75 * d, 1.33 * d);
}
${STEPS('stepped', LAPS)}
${STEPS('steppedAbout', REACH)}
void main() {
  ivec4 its = chosen();
  surfaces = parting = beside = vec4(0.0);
  if (its.x < 0 || its.w < 0) return;
  ivec2 cell = ivec2(gl_FragCoord.xy);
  float own = texelFetch(depths, ivec3(cell, its.w), 0).r;
  surfaces = vec4(own, own, 0.0, 0.0);
  beside = vec4(texelFetch(colours, cell, 0).rgb, 1.0);
  // At the picture's edges it looks at the nearest cells that have all of theirs.
  ivec2 mid = clamp(cell, ivec2(${REACH}), size - 1 - ${REACH});
  if (!steppedAbout(mid, its.w)) return;

  float least = 1e9, most = 0.0;
  ${EACH(REACH)} {
    float near = texelFetch(depths, ivec3(mid + ivec2(x, y), its.w), 0).r;
    least = min(least, near);
    most = max(most, near);
  }
  float half_ = 0.5 * (least + most);

  // The plane through the colours that parts them best.
  float n = 0.0, p = 0.0, about = 0.0, all = 0.0;
  vec3 c = vec3(0.0), cp = vec3(0.0);
  mat3 cc = mat3(0.0);
  ${EACH(REACH)} {
    ivec2 other = mid + ivec2(x, y);
    vec2 off = vec2(other - cell);
    float near = step(half_, texelFetch(depths, ivec3(other, its.w), 0).r);
    vec4 seen = texelFetch(colours, other, 0);
    float w = exp(-dot(off, off) / 14.0);
    float close = exp(-dot(off, off) / 2.4);
    about += close * near;
    all += close;
    if (seen.a < 0.25) continue;
    n += w;
    p += w * near;
    c += w * seen.rgb;
    cp += w * near * seen.rgb;
    cc += w * outerProduct(seen.rgb, seen.rgb);
  }
  about /= all;
  parting.a = about;
  if (n > 0.0) {
    c /= n;
    p /= n;
    parting.rgb = inverse(cc / n - outerProduct(c, c) + mat3(${NOISE})) * (cp / n - c * p);
    parting.a = p - dot(parting.rgb, c);
  }

  // How near each surface is here, as the plane through its cells goes on: above all through those away from
  // the step, since beside it the tablet's own are off. And what colour there is behind, from the cells that are
  // clearly of that.
  Plane before = Plane(0.0, vec2(0.0), vec3(0.0), 0.0, vec2(0.0));
  Plane after = before;
  vec4 back = vec4(0.0);
  ${EACH(REACH)} {
    ivec2 other = mid + ivec2(x, y);
    vec2 off = vec2(other - cell);
    float near = texelFetch(depths, ivec3(other, its.w), 0).r;
    vec4 seen = texelFetch(colours, other, 0);
    float w = exp(-dot(off, off) / 14.0) * (seen.a > 0.75 ? 1.0 : 0.05);
    if (near >= half_) add(before, w, off, near);
    else {
      add(after, w, off, near);
      float clear = clamp(1.0 - 4.0 * (dot(parting.rgb, seen.rgb) + parting.a), 0.05, 1.0) * (seen.a > 0.75 ? 1.0 : 0.02);
      if (seen.a > 0.25) back += exp(-dot(off, off) / 8.0) * clear * vec4(seen.rgb, 1.0);
    }
  }
  surfaces = vec4(here(before), here(after), stepped(clamp(cell, ivec2(${LAPS}), size - 1 - ${LAPS}), its.w) ? 1.0 : 0.0, back.a);
  // Unless it's of neither, as where three things meet.
  if (own >= half_ && abs(own / surfaces.x - 1.0) > 0.25) surfaces.x = own;
  if (own < half_ && abs(own / surfaces.y - 1.0) > 0.12) surfaces.y = own;
  beside = vec4(back.a > 0.0 ? back.rgb / back.a : beside.rgb, about);
}`;

/** The colour behind, from where it's sure to where it isn't: farther in, under the near thing, the cells of what is behind are out of reach. */
const SPREAD_IN = `
uniform sampler2D surfaces;
uniform sampler2D beside;
void main() {
  ivec2 cell = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(beside, 0) - 1;
  colour = texelFetch(beside, cell, 0);
  vec4 sum = vec4(0.0);
  ${EACH(REACH)} {
    ivec2 other = clamp(cell + ivec2(x, y), ivec2(0), last);
    float sure = texelFetch(surfaces, other, 0).w;
    if (sure > 0.0) sum += exp(-float(x * x + y * y) / 6.0) * sure * vec4(texelFetch(beside, other, 0).rgb, 1.0);
  }
  if (sum.a > 0.0) colour.rgb = sum.rgb / sum.a;
}`;

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {{ strips: THREE.Texture, turn: { value: number }, frames: THREE.Texture, pictures: THREE.Texture, slots: number }} from  what relief.js keeps
 */
export function createEdges(renderer, { strips, turn, frames, pictures, slots }) {
  const choice = createTarget(1, 1);
  const colours = createTarget(16, 10);
  const edges = new THREE.WebGLRenderTarget(16, 10, { count: 3, type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  const [surfaces, parting, beside] = edges.textures;
  const behind = new THREE.WebGLRenderTarget(16, 10, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  /** For a shader that has \`CHOSEN\`, and \`TELL\`. */
  const uniforms = {
    choice: { value: choice.texture },
    frames: { value: frames },
    pictures: { value: pictures },
    depths: { value: /** @type {THREE.Texture|null} */ (null) },
    size: { value: new THREE.Vector2() },
    surfaces: { value: surfaces },
    parting: { value: parting },
    behind: { value: behind.texture },
  };
  const choose = createFilling(CHOOSE(slots), { strips: { value: strips }, turn, frames: uniforms.frames });
  const { choice: chosen, depths, size } = uniforms;
  const shared = { choice: chosen, frames: uniforms.frames, pictures: uniforms.pictures, depths, size };
  const colour = createFilling(COLOURS, shared);
  const part = createFilling(EDGES, { ...shared, colours: { value: colours.texture } }, ['surfaces', 'parting', 'beside']);
  const spread = createFilling(SPREAD_IN, { surfaces: uniforms.surfaces, beside: { value: beside } });
  return {
    uniforms,
    /** For depths of so many cells. @param {THREE.Texture} texture @param {number} cols @param {number} rows */
    shape(texture, cols, rows) {
      depths.value = texture;
      size.value.set(cols, rows);
      colours.setSize(cols, rows);
      edges.setSize(cols, rows);
      behind.setSize(cols, rows);
    },
    /** Once there is another picture, or more is known of one. */
    find() {
      drawAside(renderer, choice, choose);
      drawAside(renderer, colours, colour);
      drawAside(renderer, edges, part);
      drawAside(renderer, behind, spread);
    },
  };
}
