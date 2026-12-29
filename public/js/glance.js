// A glance at the picture, for timing.js: its brightness along its width and along its height, 160
// samples each. The graphics chip adds them up into a tiny picture, which is read back when it's ready,
// so drawing never waits for it. Of a picture that holds two, one for each eye, it looks at the left one.
import { createFilling, createTarget, drawAside } from './aside.js';

export const SAMPLES = 160;

/** Each point of the lower row is a column of the picture, each of the upper one a row, over the middle of the other side, where a turn slides everything alike. */
const LOOK = `
uniform sampler2D map;
uniform float share;
void main() {
  bool rows = at.y > 0.5;
  float sum = 0.0;
  for (int i = 0; i < 48; i++) {
    float across = 0.2 + 0.6 * (float(i) + 0.5) / 48.0;
    for (int j = 0; j < 3; j++) {
      float along = at.x + (float(j) - 1.0) / 480.0;
      sum += dot(texture(map, rows ? vec2(across * share, 1.0 - along) : vec2(along * share, across)).rgb, vec3(0.3, 0.6, 0.1));
    }
  }
  float bright = clamp(sum / 144.0, 0.0, 0.999);
  colour = vec4(floor(bright * 255.0) / 255.0, fract(bright * 255.0), 0.0, 1.0);
}`;

/** @param {import('three').WebGLRenderer} renderer @param {import('three').Texture} texture */
export function createGlance(renderer, texture) {
  const target = createTarget(SAMPLES, 2);
  const share = { value: 1 };
  const look = createFilling(LOOK, { map: { value: texture }, share });
  let busy = false;

  return {
    /**
     * Looks at the picture as it is in the texture now. Null while the last look is still on its way.
     * @param {boolean} [pair]  it holds two pictures
     * @returns {Promise<{ across: Float32Array, down: Float32Array }>|null}
     */
    take(pair = false) {
      if (busy) return null;
      busy = true;
      share.value = pair ? 0.5 : 1;
      drawAside(renderer, target, look);
      const bytes = new Uint8Array(SAMPLES * 2 * 4);
      return renderer.readRenderTargetPixelsAsync(target, 0, 0, SAMPLES, 2, bytes).then(
        () => {
          busy = false;
          const row = (r) => Float32Array.from({ length: SAMPLES }, (_, i) => bytes[(r * SAMPLES + i) * 4] / 255 + bytes[(r * SAMPLES + i) * 4 + 1] / 65025);
          return { across: row(0), down: row(1) };
        },
        (err) => {
          busy = false;
          throw err;
        },
      );
    },
  };
}
