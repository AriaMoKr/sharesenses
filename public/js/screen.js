// The picture in space: a flat screen some way in front of a point, which is where your eyes are or
// were. It never turns with your head. The headset redraws it at once when you look about, however late
// the picture itself is, so that stays smooth; a picture tied to your head would swim.
//
// It has the camera's own angles (optics.js), so at size 1 things look life-size from that point. One
// lens gives no depth: everything in the picture is as far as the screen, and the distance only sets
// how far your eyes feel it to be.
//
// Two lenses side by side, as another headset has them, do give depth: its picture holds one for each eye, and each
// eye gets its half on a plane of its own. That plane is before that eye, as its camera was where the eye is now, so
// the distance changes nothing: things are as far as they were.
//
// Or it is pinned: a picture of its own size standing at a spot in the room, its lower edge there. Then both planes
// are where the picture is, and near things stand out of it.
import * as THREE from 'three';
import { DEFAULT_MM, screenSize } from './optics.js';
import { WIDTH } from './pin.js';

export const DISTANCE = { least: 1, most: 20, usual: 4 }; // m
export const SIZE = { least: 0.25, most: 2, usual: 1 }; // of life-size

/** Between a spot and a pinned picture's lower edge, m: clear of what it stands on. */
const CLEAR = 0.03;

const between = (x, { least, most }) => Math.min(most, Math.max(least, x));

/** @param {THREE.Texture} texture */
export function createScreen(texture) {
  // At the eyes, turned the way the camera points; the picture is straight ahead in it.
  const group = new THREE.Group();
  const picture = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide }));
  picture.visible = false;
  group.add(picture);
  // For a picture that holds two: the left half for both eyes, on this page too, or each half for its eye. three shows
  // layer 1 only to the left eye, and layer 2 to the right one.
  const half = (/** @type {number} */ i) => {
    const plane = new THREE.PlaneGeometry(1, 1);
    const { uv } = plane.attributes;
    for (let k = 0; k < uv.count; k++) uv.setX(k, (uv.getX(k) + i) / 2);
    return plane;
  };
  const its = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false, side: THREE.DoubleSide });
  const one = new THREE.Mesh(half(0), its);
  const each = [0, 1].map((i) => new THREE.Mesh(half(i), its));
  each.forEach((mesh, i) => mesh.layers.set(i + 1));
  for (const mesh of [one, ...each]) {
    mesh.visible = false;
    picture.add(mesh); // as large as it, and there when it is
  }
  const state = { mm: DEFAULT_MM, width: 16, height: 9, distance: DISTANCE.usual, size: SIZE.usual, pinned: false, across: WIDTH.usual };

  function lay() {
    if (state.pinned) {
      const longer = Math.max(state.width, state.height);
      picture.scale.set((state.across * state.width) / longer, (state.across * state.height) / longer, 1);
      picture.position.set(0, picture.scale.y / 2 + CLEAR, 0);
      return;
    }
    const { w, h } = screenSize(state);
    picture.scale.set(w, h, 1);
    picture.position.set(0, 0, -state.distance);
  }
  lay();
  const back = new THREE.Quaternion();
  const skins = [picture.material, its];

  return {
    group,
    picture,
    /** Whether your own room can show through it at all: once for each session, since the chip's program for it is another. @param {boolean} yes */
    glass(yes) {
      for (const skin of skins) {
        if (skin.transparent === yes) continue;
        skin.transparent = yes;
        skin.needsUpdate = true;
      }
      this.clear = 0;
    },
    /** How much of what is behind it shows through, 0 to 1: once it's made of glass. */
    get clear() {
      return 1 - its.opacity;
    },
    set clear(share) {
      for (const skin of skins) skin.opacity = 1 - share;
    },
    get size() {
      return state.size;
    },
    get distance() {
      return state.distance;
    },
    /** What is shown: the lens (mm equivalent) and the picture's shape in pixels. @param {number} mm @param {number} width @param {number} height */
    shape(mm, width, height) {
      if (!width || !height || (mm === state.mm && width === state.width && height === state.height)) return;
      Object.assign(state, { mm, width, height });
      lay();
    },
    /** @param {{ size?: number, distance?: number }} o */
    set({ size = state.size, distance = state.distance }) {
      state.size = between(size, SIZE);
      state.distance = between(distance, DISTANCE);
      lay();
    },
    /** The pinned picture's longer side, m. */
    get across() {
      return state.across;
    },
    /** @param {number} m */
    set across(m) {
      state.across = between(m, WIDTH);
      lay();
    },
    /** Larger or smaller, whichever way it is shown. @param {number} by */
    grow(by) {
      if (state.pinned) this.across = state.across * by;
      else this.set({ size: state.size * by });
    },
    /** Stands it in the room, a picture of its own size. @param {import('./pin.js').Standing} standing */
    pin({ spot, q }) {
      group.position.fromArray(spot);
      group.quaternion.fromArray(q);
      if (state.pinned) return;
      state.pinned = true;
      lay();
    },
    /**
     * Whether the picture holds two, side by side, and how they are shown: each to its eye, or the left one to both.
     * @param {boolean} pair @param {THREE.Vector3[]|null} [eyes]  where each eye is, from the middle of the two, in the room's directions
     */
    split(pair, eyes = null) {
      one.visible = pair && !eyes;
      each.forEach((mesh, i) => {
        mesh.visible = pair && !!eyes;
        if (!eyes) return;
        if (state.pinned) mesh.position.set(0, 0, 0);
        else mesh.position.copy(eyes[i]).applyQuaternion(back.copy(group.quaternion).invert()).divide(picture.scale);
      });
    },
    unpin() {
      state.pinned = false;
      lay();
    },
    /** Where the eyes are that it's in front of. @param {THREE.Vector3} position */
    move: (position) => void group.position.copy(position),
    /** Which way it is from there. @param {number[]} q  a direction, as in turns.js */
    face: (q) => void group.quaternion.fromArray(q),
  };
}
