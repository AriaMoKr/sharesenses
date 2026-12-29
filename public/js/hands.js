// What your hands do in VR, with controllers or bare: they point at the menu and press it, put the
// screen in front of you, pin it to a spot and drag it about, and set its size and distance.
//
//   trigger, or a pinch   on the menu: presses it. While pinning: leaves the picture there. On a pinned
//                         picture: holds it, to drag it. Else: puts the screen in front of you; or where you can
//                         point at what another headset sees, held on, it points, and let go at once it does that
//   B or Y                the menu; and a bare left hand's own menu gesture, a pinch with the palm up
//   A or X                a pinned picture: back around you. Else: the usual size and distance
//   grip                  the numbers
//   thumbstick            up and down: larger, smaller. Left and right: nearer, farther
import * as THREE from 'three';
import { carry, reach, REACH, stand } from './pin.js';

/** A press that is held for longer than this points, ms. */
const HELD_MS = 300;
const [A_OR_X, B_OR_Y] = [4, 5]; // of a controller's buttons
const PALM_UP = 4; // of a bare hand's, which are gestures

/** @param {XRInputSource} source */
const isBare = (source) => !!source.hand || source.profiles.some((profile) => profile.includes('hand'));

const within = (x, { least, most }) => Math.min(most, Math.max(least, x));

/** What a hand points at: where on it, 0 to 1 from its lower left, and how far off. @typedef {{ on: 'menu'|'opener'|'asks'|'picture', u: number, v: number, far: number }} Hit */
/**
 * @typedef {object} Hand
 * @property {XRInputSource|null} source
 * @property {boolean} bare
 * @property {THREE.Group} group
 * @property {THREE.Line} line  its ray
 * @property {THREE.Vector3} origin
 * @property {THREE.Vector3} way
 * @property {Hit|null} hit
 * @property {string|null} sliding  the menu's slider it holds
 * @property {Hit|null} grab  where it holds the pinned picture
 * @property {number} since  when it was pressed beside everything else, where holding on points (ms); else 0
 * @property {{ menu: boolean, back: boolean }} down  its buttons, a frame ago
 */

/**
 * @param {object} o
 * @param {THREE.WebGLRenderer} o.renderer
 * @param {THREE.Scene} o.scene
 * @param {ReturnType<typeof import('./screen.js').createScreen>} o.screen
 * @param {ReturnType<typeof import('./menu.js').createMenu>} o.menu
 * @param {THREE.Vector3} o.head  kept where the head is, as `facing` is the way it faces
 * @param {THREE.Quaternion} o.facing
 * @param {() => void} o.place  puts the screen in front of you
 * @param {() => void} o.usual  its usual size and distance
 * @param {() => boolean} o.sized  whether it has a size and a distance to change, as a scene in 3D has not
 * @param {() => void} o.numbers  shows or hides the numbers
 * @param {() => boolean} o.points  whether there is something to point at, in what another headset sees
 * @param {() => void} o.changed  something the menu shows has changed
 */
export function createHands({ renderer, scene, screen, menu, head, facing, place, usual, sized, numbers, points, changed }) {
  const caster = new THREE.Raycaster();
  const to = new THREE.Vector3();
  /** @type {'no'|'aiming'|'pinned'} */
  let pinning = 'no';
  /** The hand that aims it: the one that chose to. @type {Hand|null} */
  let aimer = null;
  /** How much farther along its ray than `reach` says. */
  let farther = 1;
  /** How far the ray goes of a hand that points, m; undefined where it meets nothing. @type {number|undefined} */
  let meets;

  /** @type {Hand[]} */
  const hands = [0, 1].map((i) => {
    const group = renderer.xr.getController(i);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: '#fff0d6', transparent: true, opacity: 0.8, depthTest: false }),
    );
    line.renderOrder = 12; // over the menu
    line.visible = false;
    group.add(line);
    scene.add(group);
    /** @type {Hand} */
    const hand = { source: null, bare: false, group, line, origin: new THREE.Vector3(), way: new THREE.Vector3(), hit: null, sliding: null, grab: null, since: 0, down: { menu: false, back: false } };
    group.addEventListener('connected', (e) => {
      hand.source = e.data;
      hand.bare = isBare(e.data);
    });
    group.addEventListener('disconnected', () => {
      hand.source = null;
      hand.bare = false;
      letGo(hand);
    });
    group.addEventListener('selectstart', () => press(hand));
    group.addEventListener('selectend', () => {
      const brief = hand.since && performance.now() - hand.since < HELD_MS;
      letGo(hand);
      if (brief) place();
    });
    group.addEventListener('squeeze', numbers);
    return hand;
  });
  const aiming = () => (pinning !== 'aiming' ? null : aimer?.source ? aimer : (hands.find((hand) => hand.source) ?? null));

  /** @param {Hand} hand */
  function letGo(hand) {
    hand.sliding = null;
    hand.grab = null;
    hand.since = 0;
  }
  const pointer = () => hands.find((hand) => hand.source && hand.since && performance.now() - hand.since >= HELD_MS) ?? null;

  /** @param {Hand} hand */
  function press(hand) {
    point(hand); // three has just put the hand where it was when it pressed
    const { hit } = hand;
    if (hit?.on === 'menu') {
      const el = menu.panel.elementAt(hit.u, hit.v);
      if (el?.type === 'slider') hand.sliding = el.id ?? null;
      aimer = hand; // for when that was "Pin to a spot"
      menu.panel.click(hit.u, hit.v);
    } else if (hit?.on === 'opener') menu.opener.click(hit.u, hit.v);
    else if (hit?.on === 'asks') menu.asks.click(hit.u, hit.v);
    else if (pinning === 'aiming') pinning = 'pinned';
    else if (hit?.on === 'picture') {
      for (const other of hands) other.grab = null;
      hand.grab = hit;
    } else if (pinning === 'no' && !menu.open) { // beside the menu, a press does nothing
      for (const other of hands) other.since = 0;
      if (points()) hand.since = performance.now();
      else place();
    }
    changed();
  }

  /** Finds what a hand points at. @param {Hand} hand */
  function point(hand) {
    hand.hit = null;
    if (!hand.source) return;
    hand.group.updateMatrixWorld();
    hand.origin.setFromMatrixPosition(hand.group.matrixWorld);
    hand.way.set(0, 0, -1).transformDirection(hand.group.matrixWorld);
    if (hand.grab) return;
    caster.set(hand.origin, hand.way);
    // The menu first, though a pinned picture may be nearer: it's drawn over it.
    hand.hit =
      (menu.open && meet('menu', menu.panel.mesh)) ||
      (menu.asks.visible && meet('asks', menu.asks.mesh)) ||
      (menu.opener.visible && meet('opener', menu.opener.mesh)) ||
      (pinning === 'pinned' && screen.picture.visible && meet('picture', screen.picture)) ||
      null;
  }
  /** @param {Hit['on']} on @param {THREE.Mesh} mesh @returns {Hit|null} */
  function meet(on, mesh) {
    mesh.updateWorldMatrix(true, false);
    const [first] = caster.intersectObject(mesh, false);
    return first?.uv ? { on, u: first.uv.x, v: first.uv.y, far: first.distance } : null;
  }

  /** Stands the screen facing you, with one of its points (as pin.js has them) so far along a hand's ray. @param {Hand} hand @param {number} far @param {number[]} [point] */
  function standAt(hand, far, point) {
    to.copy(hand.way).multiplyScalar(far).add(hand.origin);
    screen.pin(stand(to.toArray(), head.toArray(), facing.toArray(), point));
  }
  /** Where on the screen that is. @param {Hit} grab */
  const held = ({ u, v }) => [(u - 0.5) * screen.picture.scale.x, screen.picture.position.y + (v - 0.5) * screen.picture.scale.y];

  /** Its buttons but the trigger and the grip, which tell by themselves, and its stick. @param {Hand} hand @param {number} dt */
  function readButtons({ source, bare, down }, dt) {
    const buttons = source?.gamepad?.buttons ?? [];
    const forMenu = !!buttons[bare ? PALM_UP : B_OR_Y]?.pressed && !(bare && source?.handedness !== 'left'); // the right palm's is the headset's own
    const back = !bare && !!buttons[A_OR_X]?.pressed;
    if (forMenu && !down.menu) {
      if (pinning === 'aiming') around(); // thought better of it
      menu.open = !menu.open;
    }
    if (back && !down.back) {
      if (pinning !== 'no') around();
      else if (sized()) usual();
      changed();
    }
    down.menu = forMenu;
    down.back = back;

    const [, , x = 0, y = 0] = source?.gamepad?.axes ?? [];
    if (Math.max(Math.abs(x), Math.abs(y)) < 0.25 || !sized()) return;
    // One way at a time, so changing the size doesn't move the screen too.
    if (Math.abs(y) > Math.abs(x)) screen.grow(Math.exp(-y * dt * 0.8));
    else {
      const more = Math.exp(x * dt * 0.8);
      const grab = hands.find((hand) => hand.grab)?.grab;
      if (pinning === 'aiming') farther *= more;
      else if (grab) grab.far = within(grab.far * more, REACH);
      else if (pinning === 'no') screen.set({ distance: screen.distance * more });
    }
    changed();
  }

  /** The picture comes off its spot, back around you. */
  function around() {
    pinning = 'no';
    for (const hand of hands) hand.grab = null;
    screen.unpin();
    place();
  }

  /** Whether a bare hand points about at the small button: its ray then shows, to find it by. @param {Hand} hand */
  const nearOpener = ({ bare, origin, way }) => bare && menu.opener.visible && to.setFromMatrixPosition(menu.opener.mesh.matrixWorld).sub(origin).angleTo(way) < 0.5;

  return {
    /** Whether the picture has a spot of its own, or is being given one. */
    get pinned() {
      return pinning !== 'no';
    },
    /** What to do next, while it is being given one; else ''. */
    get hint() {
      const hand = aiming();
      if (!hand) return '';
      if (hand.bare) return 'Point where it should stand, and pinch.';
      return 'Point where it should stand, and pull the trigger.\nThe stick: larger, smaller, nearer, farther.\nB or Y: never mind.';
    },
    /** Hangs the picture on the pointer that pressed last, until the next press leaves it there. */
    pin() {
      pinning = 'aiming';
      farther = 1;
      menu.open = false;
    },
    around,
    /** The hand that points, if one does. @returns {{ origin: THREE.Vector3, way: THREE.Vector3 }|null} */
    get pointer() {
      return pointer();
    },
    /** How far off is what it points at. */
    set meets(/** @type {number|undefined} */ far) {
      meets = far;
    },
    /** Each frame in VR, before drawing. @param {number} dt */
    update(dt) {
      const points = pointer();
      menu.opener.visible = !menu.open && pinning !== 'aiming' && hands.some((hand) => hand.bare);
      /** @type {{ menu?: Hit, opener?: Hit, asks?: Hit, picture?: Hit }} */
      const over = {};
      for (const hand of hands) {
        readButtons(hand, dt);
        point(hand);
        if (hand === points) hand.hit = null; // it goes through whatever hangs before that
        const { hit, grab } = hand;
        if (hit) over[hit.on] = hit;
        if (hit?.on === 'menu' && hand.sliding && menu.panel.elementAt(hit.u, hit.v)?.id === hand.sliding) menu.panel.click(hit.u, hit.v);
        let far = hand === points ? meets : hit?.far;
        if (hand === aiming()) standAt(hand, (far = within(reach(hand.origin.toArray(), hand.way.toArray()) * farther, REACH)));
        else if (grab) standAt(hand, (far = grab.far), held(grab));
        hand.line.visible = !!hand.source && (far !== undefined || hand === points || menu.open || menu.asks.visible || nearOpener(hand));
        hand.line.scale.z = far ?? 1.5;
      }
      for (const [panel, hit] of /** @type {const} */ ([[menu.panel, over.menu], [menu.opener, over.opener], [menu.asks, over.asks]])) {
        if (hit) panel.pointerMove(hit.u, hit.v);
        else panel.pointerLeave();
      }
    },
    /** The headset now measures from another place: a pinned picture keeps its own. @param {import('./pin.js').Head} was @param {import('./pin.js').Head} now */
    carry(was, now) {
      const { position, quaternion } = screen.group;
      if (pinning !== 'no') screen.pin(carry({ spot: position.toArray(), q: quaternion.toArray() }, was, now));
    },
    /** Leaving VR. */
    rest() {
      if (pinning !== 'no') around();
      menu.open = false;
      menu.opener.visible = false;
      for (const hand of hands) {
        letGo(hand);
        hand.line.visible = false;
        hand.down = { menu: false, back: false };
      }
    },
  };
}
