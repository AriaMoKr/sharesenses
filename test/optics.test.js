import test from 'node:test';
import assert from 'node:assert/strict';
import { longAngle, readLens, screenSize, viewAngles } from '../public/js/optics.js';

const near = (a, b, by = 0.1) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

test('the angles of the lenses, from their mm equivalent', () => {
  // By hand: 2·atan(0.8 · 43.27 / 2 / mm)
  near((longAngle(26) * 180) / Math.PI, 67.3);
  near((longAngle(12) * 180) / Math.PI, 110.5);
  const wide = viewAngles(12, 1920, 1080);
  near(wide.across, 110.5);
  near(wide.down, 78.1);
});

test('4:3 sees as much along the long side as 16:9, and more along the short one', () => {
  const a = viewAngles(26, 1920, 1080);
  const b = viewAngles(26, 1440, 1080);
  near(a.across, b.across, 1e-9);
  assert.ok(b.down > a.down + 10);
});

test('an upright picture has its long side up', () => {
  const lying = screenSize({ mm: 26, width: 1920, height: 1080, distance: 3 });
  const upright = screenSize({ mm: 26, width: 1080, height: 1920, distance: 3 });
  near(lying.w, upright.h, 1e-9);
  near(lying.h, upright.w, 1e-9);
});

test('life-size at any distance: the angle stays the camera’s', () => {
  for (const distance of [1, 4, 12]) {
    const { w } = screenSize({ mm: 26, width: 1920, height: 1080, distance });
    near(2 * Math.atan(w / 2 / distance), longAngle(26), 1e-9);
  }
  const half = screenSize({ mm: 26, width: 1920, height: 1080, distance: 4, size: 0.5 });
  const full = screenSize({ mm: 26, width: 1920, height: 1080, distance: 4 });
  near(half.w * 2, full.w, 1e-9);
});

test('a lens no camera has is refused', () => {
  for (const bad of ['', '  ', 'wide', 0, -5, 7, 1000, NaN, null, undefined]) assert.equal(readLens(bad), null, String(bad));
  assert.equal(readLens('13'), 13);
});
