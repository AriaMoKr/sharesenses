// Words in space: a dark plate with lines of text, drawn again only when they change.
import * as THREE from 'three';

const PX = 1200; // across the plate
const PAD = 36;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * @param {{ width: number, lines: number, size?: number }} o  width in metres, size in px of the
 *   1200 across the plate; a longer line is drawn smaller
 */
export function createLabel({ width, lines, size = 46 }) {
  const canvas = document.createElement('canvas');
  canvas.width = PX;
  canvas.height = Math.round(lines * size * 1.4 + 2 * PAD);
  const g = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, (width * canvas.height) / PX),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false }),
  );
  mesh.renderOrder = 10; // over the picture
  mesh.visible = false;
  let shown = '';

  /** @param {string} text */
  function draw(text) {
    g.clearRect(0, 0, PX, canvas.height);
    g.fillStyle = 'rgba(11, 13, 18, 0.86)';
    g.beginPath();
    g.roundRect(0, 0, PX, canvas.height, 28);
    g.fill();
    g.fillStyle = '#e8ecf2';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    const rows = text.split('\n').slice(0, lines);
    const top = canvas.height / 2 - ((rows.length - 1) * size * 1.4) / 2;
    rows.forEach((row, i) => {
      g.font = `${size}px ${FONT}`;
      const fits = Math.min(1, (PX - 2 * PAD) / g.measureText(row).width);
      if (fits < 1) g.font = `${Math.floor(size * fits)}px ${FONT}`;
      g.fillText(row, PX / 2, top + i * size * 1.4);
    });
    texture.needsUpdate = true;
  }

  return {
    mesh,
    /** What it says, or last said. */
    get text() {
      return shown;
    },
    /** Shows `text`, or hides the plate when there is none. @param {string} text */
    show(text) {
      mesh.visible = !!text;
      if (!text || text === shown) return;
      shown = text;
      draw(text);
    },
  };
}
