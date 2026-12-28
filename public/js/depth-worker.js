// Unpacks what goes with each picture in 3D (depth.js), away from the page's own thread: that one has to
// draw some 72 times a second, and a depth map would now and then cost it a turn.
import { middle, nearness, unpack } from './depth.js';

/** @typedef {{ cols: number, rows: number, near: Float32Array, mid: number }} Map  1 / m for each cell, and the middle one of them */

addEventListener('message', async ({ data: { message, ...with_ } }) => {
  const taken = await unpack(message);
  if (!taken) return;
  const { grid, ...rest } = taken;
  /** @type {Map|null} */
  const map = grid && { cols: grid.cols, rows: grid.rows, near: Float32Array.from(grid.levels, nearness), mid: nearness(middle(grid.levels)) };
  /** @type {any} */ (globalThis).postMessage({ ...with_, taken: { ...rest, map } }, map ? [map.near.buffer] : []);
});
