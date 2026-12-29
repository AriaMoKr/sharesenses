// Marks in space, for pointing: a ring with a dot in it that faces you, wherever it is, and is never too small to find.
// One shows you what you point at. Another shows someone else what you do, in their own room: it stands out as it
// comes, stays for a while after you let go, and an arrow tells the way to it when they look elsewhere.
import * as THREE from 'three';

/** How large it is, m, but no smaller than this angle, radians. */
const SIZE = 0.05;
const LEAST = 0.035;
/** So long it stays once it was let go, and of that so long it fades, s. */
const STAYS = 10;
const FADES = 2;
/** It comes this many times as large, and is as large as it is after so long, s. */
const COMES = 5;
const SETTLES = 0.35;
/** How soon it is where it was moved to, s; farther than this, m, it's another place, and it is there at once. */
const GLIDES = 0.07;
const JUMP = 0.5;
/** So far aside it's out of view, and the arrow is this far aside: radians. And how far off, m. */
const ASIDE = 0.55;
const ARROW = 0.38;
const AWAY = 1.2;
const COLOUR = '#ff7a1a';

/** A picture on a plane that is drawn over all else. @param {(g: CanvasRenderingContext2D) => void} draw  within 256 × 256 */
function plate(draw) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
  draw(/** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false }));
  mesh.renderOrder = 13; // over the menu, and a hand's ray
  mesh.visible = false;
  return mesh;
}
/** Every line twice, the wider one dark, so that it shows on anything. @param {CanvasRenderingContext2D} g @param {number} width */
function line(g, width) {
  for (const [colour, w] of /** @type {[string, number][]} */ ([['rgba(0, 0, 0, 0.75)', width + 14], ['#ffffff', width + 4], [COLOUR, width - 4]])) {
    g.strokeStyle = colour;
    g.lineWidth = w;
    g.stroke();
  }
}

/** The ring and its dot. */
const ring = () =>
  plate((g) => {
    g.beginPath();
    g.arc(128, 128, 96, 0, 7);
    line(g, 22);
    for (const [colour, r] of /** @type {[string, number][]} */ ([['rgba(0, 0, 0, 0.75)', 25], ['#ffffff', 20], [COLOUR, 14]])) {
      g.fillStyle = colour;
      g.beginPath();
      g.arc(128, 128, r, 0, 7);
      g.fill();
    }
  });
/** It points up. */
const arrow = () =>
  plate((g) => {
    g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    g.moveTo(48, 160);
    g.lineTo(128, 72);
    g.lineTo(208, 160);
    line(g, 30);
  });

const to = new THREE.Vector3();

/** Faces a mark to a head, as large as it is to be from there. @param {THREE.Mesh} mesh @param {THREE.Vector3} head @param {THREE.Quaternion} facing @param {number} [times] */
function show(mesh, head, facing, times = 1) {
  const far = to.copy(mesh.position).sub(head).length();
  mesh.scale.setScalar(Math.max(SIZE, LEAST * far) * times);
  mesh.quaternion.copy(facing);
}

/** Where you point yourself. */
export function createCursor() {
  const mesh = ring();
  return {
    mesh,
    /** @param {THREE.Vector3|null} at @param {THREE.Vector3} head @param {THREE.Quaternion} facing */
    show(at, head, facing) {
      mesh.visible = !!at;
      if (!at) return;
      mesh.position.copy(at);
      show(mesh, head, facing, 0.7);
    },
  };
}

/** What others point at, in your room: one mark for each of them. */
export function createMarks() {
  const group = new THREE.Group();
  /** @type {Map<string, { mesh: THREE.Mesh, to: THREE.Vector3, since: number, held: boolean, left: number }>} */
  const marks = new Map();
  const pointer = arrow();
  group.add(pointer);
  const aside = new THREE.Vector3();
  const back = new THREE.Quaternion();

  /** @param {string} id */
  function drop(id) {
    const mark = marks.get(id);
    if (!mark) return;
    mark.mesh.removeFromParent();
    mark.mesh.geometry.dispose();
    const material = /** @type {THREE.MeshBasicMaterial} */ (mark.mesh.material);
    material.map?.dispose();
    material.dispose();
    marks.delete(id);
  }

  return {
    group,
    /** How many there are. */
    get count() {
      return marks.size;
    },
    /** Where someone's is, or null. @param {string} id */
    at: (id) => marks.get(id)?.mesh.position ?? null,
    /** Someone points there, or has just let go. @param {string} id @param {number[]} at @param {boolean} held */
    put(id, at, held) {
      let mark = marks.get(id);
      const place = new THREE.Vector3(...at);
      // Pointing anew, it comes anew, so that it's seen.
      if (mark && held && !mark.held) mark.since = 0;
      if (!mark) {
        const mesh = ring();
        mesh.position.copy(place);
        group.add(mesh);
        marks.set(id, (mark = { mesh, to: place, since: 0, held, left: STAYS }));
      }
      if (mark.mesh.position.distanceTo(place) > JUMP) mark.mesh.position.copy(place);
      Object.assign(mark, { to: place, held, left: STAYS });
    },
    drop,
    clear: () => [...marks.keys()].forEach(drop),
    /** Each frame. @param {THREE.Vector3} head @param {THREE.Quaternion} facing @param {number} dt  s */
    update(head, facing, dt) {
      pointer.visible = false;
      let nearest = ASIDE;
      for (const [id, mark] of marks) {
        mark.since += dt;
        mark.left -= dt; // counted from the last word of it: whoever pointed may be gone
        if (mark.left <= 0) {
          drop(id);
          continue;
        }
        const { mesh } = mark;
        mesh.visible = true;
        mesh.position.lerp(mark.to, 1 - Math.exp(-dt / GLIDES));
        const coming = Math.max(0, 1 - mark.since / SETTLES);
        show(mesh, head, facing, 1 + (COMES - 1) * coming * coming);
        const fades = Math.min(1, mark.left / FADES);
        /** @type {THREE.MeshBasicMaterial} */ (mesh.material).opacity = fades;
        // The way to it, by your own directions: right, up, back.
        aside.copy(mesh.position).sub(head).applyQuaternion(back.copy(facing).invert()).normalize();
        const off = Math.acos(Math.max(-1, Math.min(1, -aside.z)));
        if (off < nearest) continue;
        nearest = off;
        const way = Math.atan2(aside.y, aside.x);
        pointer.visible = true;
        pointer.position.set(Math.sin(ARROW) * Math.cos(way), Math.sin(ARROW) * Math.sin(way), -Math.cos(ARROW)).multiplyScalar(AWAY).applyQuaternion(facing).add(head);
        pointer.quaternion.copy(facing).multiply(back.setFromAxisAngle(to.set(0, 0, 1), way - Math.PI / 2));
        pointer.scale.setScalar(0.09);
        /** @type {THREE.MeshBasicMaterial} */ (pointer.material).opacity = fades;
      }
    },
    /** Whether the arrow is there. */
    get tells() {
      return pointer.visible;
    },
  };
}
