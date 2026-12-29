// How well a headset's two pictures agree along a way across them: for each spot of it, whether the left one shows there
// what the right one does so much farther to the left, for every shift that point.js wants to know of. The graphics chip
// compares small patches, and larger ones in pictures made coarser, since a bare spot tells nothing by itself. In a patch
// only what looks like its middle counts: else a thing would seem to reach over its own edge. What it finds is read back
// when it's ready, so drawing never waits for it.
import * as THREE from 'three';
import { createFilling, createTarget, drawAside } from './aside.js';
import { ACROSS, LEAST_SHIFT, SHIFTS, SPOTS } from './point.js';

/** Of both pictures, side by side: half of what they have, which is as fine as a video of them is. */
const WIDTH = 2 * ACROSS;
const HEIGHT = (ACROSS * 3) / 4;

const COARSER = `
uniform sampler2D map;
void main() {
  /* Four points of the picture for each of these. */
  vec2 d = vec2(0.25 / ${WIDTH}.0, 0.25 / ${HEIGHT}.0);
  colour = 0.25 * (texture(map, at + d) + texture(map, at - d) + texture(map, at + vec2(d.x, -d.y)) + texture(map, at + vec2(-d.x, d.y)));
}`;

/** Each column is a spot, each row a shift: how well the two agree there, 0 for opposite, 1 for alike, and in the middle where there's nothing to tell by. */
const AGREE = `
uniform sampler2D both, spots;
const int R = 4;
/* Colours farther apart than this are likely of another thing; the two cameras may see the same one so differently. */
const float OTHER = 0.1, ALIKE = 0.12;
/* What there has to be to compare: less is noise, and from the second on it counts in full. As shares of white. */
const float FAINT = 0.004, CLEAR = 0.016;
void main() {
  ivec2 here = ivec2(at * vec2(${SPOTS}.0, ${SHIFTS}.0));
  vec2 spot = texelFetch(spots, ivec2(here.x, 0), 0).xy * vec2(0.5, 1.0);
  float shift = float(here.y + (${LEAST_SHIFT})) / ${WIDTH}.0;
  float sum = 0.0, all = 0.1;
  for (int k = 0; k < 3; k++) {
    float level = float(k);
    vec2 d = exp2(level) / vec2(${WIDTH}.0, ${HEIGHT}.0);
    /* No patch goes over the edge between the two. */
    vec2 least = 0.5 * d, most = vec2(0.5, 1.0) - least, right = vec2(0.5, 0.0);
    if (spot.x - shift < least.x) continue; /* the right one doesn't show it */
    vec3 l[81];
    float own[81];
    vec3 middle = textureLod(both, clamp(spot, least, most), level).rgb;
    for (int i = 0; i < 81; i++) {
      vec2 to = vec2(i % 9 - R, i / 9 - R);
      l[i] = textureLod(both, clamp(spot + d * to, least, most), level).rgb;
      own[i] = exp(-distance(l[i], middle) / OTHER - length(to) / float(R));
    }
    /* The two cameras may not be quite level with each other. */
    float best = -1.0, there = 0.0;
    for (int up = -1; up <= 1; up++) {
      vec2 centre = right + spot + vec2(-shift, d.y * float(up));
      middle = textureLod(both, clamp(centre, right + least, right + most), level).rgb;
      float n = 0.0, ll = 0.0, rr = 0.0, lr = 0.0;
      vec3 sl = vec3(0.0), sr = vec3(0.0);
      for (int i = 0; i < 81; i++) {
        vec3 r = textureLod(both, clamp(centre + d * vec2(i % 9 - R, i / 9 - R), right + least, right + most), level).rgb;
        float w = own[i] * exp(-distance(r, middle) / OTHER);
        n += w;
        sl += w * l[i];
        sr += w * r;
        ll += w * dot(l[i], l[i]);
        rr += w * dot(r, r);
        lr += w * dot(l[i], r);
      }
      sl /= n;
      sr /= n;
      float vl = max(ll / n - dot(sl, sl), 0.0), vr = max(rr / n - dot(sr, sr), 0.0);
      vec3 apart = sl - sr;
      float alike = (lr / n - dot(sl, sr)) / sqrt(max(vl * vr, 1e-9)) * exp(-dot(apart, apart) / (2.0 * ALIKE * ALIKE));
      if (alike > best) {
        best = alike;
        there = min(vl, vr);
      }
    }
    float clear = clamp((sqrt(there) - FAINT) / (CLEAR - FAINT), 0.0, 1.0);
    sum += clear * best;
    all += clear;
  }
  colour = vec4(clamp(sum / all, -1.0, 1.0) * 0.5 + 0.5, 0.0, 0.0, 1.0);
}`;

/** @param {THREE.WebGLRenderer} renderer @param {THREE.Texture} texture  the picture that holds both */
export function createMatching(renderer, texture) {
  const both = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapNearestFilter, magFilter: THREE.LinearFilter });
  const answer = createTarget(SPOTS, SHIFTS);
  const spots = new THREE.DataTexture(new Float32Array(SPOTS * 2), SPOTS, 1, THREE.RGFormat, THREE.FloatType);
  const coarser = createFilling(COARSER, { map: { value: texture } });
  const agree = createFilling(AGREE, { both: { value: both.texture }, spots: { value: spots } });
  let busy = false;
  return {
    /**
     * Compares the two as they are in the texture now. Null while the last answer is still on its way.
     * @param {Float32Array} where  point.js's `spots`
     * @returns {Promise<Uint8Array>|null}
     */
    take(where) {
      if (busy) return null;
      busy = true;
      /** @type {Float32Array} */ (spots.image.data).set(where);
      spots.needsUpdate = true;
      drawAside(renderer, both, coarser);
      drawAside(renderer, answer, agree);
      const read = new Uint8Array(SPOTS * SHIFTS * 4);
      return renderer.readRenderTargetPixelsAsync(answer, 0, 0, SPOTS, SHIFTS, read).then(
        () => {
          busy = false;
          return read;
        },
        (err) => {
          busy = false;
          throw err;
        },
      );
    },
  };
}
