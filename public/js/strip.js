// Which picture this is, written into the picture: a strip along its lower edge with a number from 0 to
// 255 in black and white. In 3D each picture must be laid over the depth that was measured with it, and
// the browser doesn't say which of the camera's pictures it is showing, only about when that was taken.
//
// Both ends are here, for the graphics chip: the tablet writes the number (depth-camera.js), and the
// headset reads it (relief.js).

/** The strip's share of the frame's height. The picture has the rest. */
export const SHARE = 1 / 50;

/**
 * Ten pairs of blocks, each a one (white, black) or a nought (black, white): first a one, then the number,
 * then a nought. So large that no coding blurs them away, and a picture without a strip has no such row.
 */
export const WRITE_STRIP = `
float strip(float along, int number) {
  int block = int(along * 20.0);
  int pair = block / 2;
  bool one = pair == 0 || (pair < 9 && ((number >> (8 - pair)) & 1) == 1);
  return one == (block % 2 == 0) ? 1.0 : 0.0;
}`;

/** `strip()`: the number / 255, and 1 when there is one. `picture` is the frame, the right way up. */
export const READ_STRIP = `
float bright(sampler2D picture, float block) {
  float sum = 0.0;
  for (int i = 0; i < 3; i++) sum += dot(textureLod(picture, vec2((block + 0.35 + 0.15 * float(i)) / 20.0, ${SHARE / 2}), 0.0).rgb, vec3(0.3, 0.6, 0.1));
  return sum / 3.0;
}
vec4 strip(sampler2D picture) {
  int number = 0;
  bool there = true;
  for (int pair = 0; pair < 10; pair++) {
    float more = bright(picture, float(2 * pair)) - bright(picture, float(2 * pair + 1));
    if (abs(more) < 0.3) there = false;
    if (pair == 0) there = there && more > 0.0;
    else if (pair == 9) there = there && more < 0.0;
    else number = 2 * number + (more > 0.0 ? 1 : 0);
  }
  return vec4(float(number) / 255.0, there ? 1.0 : 0.0, 0.0, 1.0);
}`;
