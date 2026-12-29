// The headset's side: asks the camera with the same code for its picture and sound, and shows the
// picture on a screen in space (screen.js), in VR, over your own room, or on this page. In VR the screen
// can move with you, and it turns as the camera is turned (turns.js), or is locked before you and shows
// whatever the camera is turned to. It never turns with your head, but it can come after you. From a camera that
// sends it in 3D, the scene stands around you instead, at its real size (relief.js, stage.js). From another
// headset the picture holds one for each eye, and hangs where its wearer looks; this one may be a camera for
// that one at the same time (both.js). The picture and the sound can each be turned off here: then the camera is told,
// and doesn't send them (ways.js). In another headset's picture you can point at things (pointing.js), and what someone
// points at in yours is marked in your room (marks.js).
import * as THREE from 'three';
import { viewerKey } from './allowed.js';
import { VOICE } from './cameras.js';
import { choice, keepChoice } from './choices.js';
import { createFeed } from './feed.js';
import { createGlance, SAMPLES } from './glance.js';
import { createHands } from './hands.js';
import { createLabel } from './label.js';
import { connect, showLog, store } from './link.js';
import { createMarks } from './marks.js';
import { createMenu, OWN_ROOM } from './menu.js';
import { createMeter, createPace, createTraffic, describePath, describeReceiving, describeTraffic } from './numbers.js';
import { DEFAULT_MM, longAngle, readLens, screenSize, viewAngles } from './optics.js';
import { createTilt, USUAL_POSE } from './pair.js';
import { fromSlider, jumped, toSlider, WIDTH } from './pin.js';
import { createTrail, inRoom } from './point.js';
import { createPointing } from './pointing.js';
import { createRelief } from './relief.js';
import { createScreen, DISTANCE, SIZE } from './screen.js';
import { createStage } from './stage.js';
import { SHARE } from './strip.js';
import { createTiming, slide, USUAL_LAG_MS } from './timing.js';
import { createAim, createTurns, heading, height, level, readTurn, times, undo } from './turns.js';
import { hearingSays, KINDS, withoutPicture } from './ways.js';

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const EYES = 1.6; // m, on this page
const ASK_AGAIN_S = 5;
const RELAY_WAIT_S = 10;
const SENSOR_WAIT_S = 4;
const SETTLE = 15; // frames, for the headset to say where the head is
const SLACK = 0.35; // radians the picture may turn before the words and the small button go along
const STILL_FLAT_S = 3; // without depth for so long, it says what to do
const TOLD_S = 6; // so long the words stand in your own room that the other one's cameras are off
const CLEAR = 0.7; // so far your room shows through the picture while something is marked in it
const CLEARS_S = 0.2;
/** How much of the way to its edges you can face and still be looking at the picture, and the least of that: radians. */
const AT_IT = 0.7;
const LEAST = 0.17;
/** Until it has been found, for another headset: 22 ms from the light to the page there, and that tells its poses ahead of time. */
const PAIR_LAG_MS = 40;
/** About how far ahead the headset says where the head will be, where it doesn't tell. */
const AHEAD_MS = 21;
const DARK = new THREE.Color('#0b0d12');

/**
 * A camera with this code.
 * @typedef {object} Camera
 * @property {string} id  its peer id
 * @property {string} name
 * @property {''|'asking'|'allowed'|'refused'} state  '' until it answers
 * @property {boolean} on
 * @property {boolean} sounds  its microphone is on
 * @property {number} mm  its lens
 * @property {boolean} front  whether it's the one on the screen's side
 * @property {boolean} deep  whether it sends in 3D
 * @property {boolean} placed  in 3D: whether it knows where it is
 * @property {boolean} pair  whether its picture holds two, one for each eye: another headset
 * @property {boolean} room  its wearer sees their own room, and so what is marked there
 * @property {ReturnType<typeof createTurns>} turns  which way it points
 * @property {number} since  when its picture came, in this page's seconds
 * @property {MediaStream|null} picture
 * @property {MediaStream|null} sound
 */

/**
 * @param {string} code
 * @param {{ link?: ReturnType<typeof connect>, mine?: import('./camera-page.js').Mine|null }} [o]  of a headset that is a camera
 *   too: the link of both, and its own cameras
 */
export function open(code, { link = connect({ code, page: 'viewer' }), mine = null } = {}) {
  const key = viewerKey(store('localStorage'));
  const meter = createMeter('receiving');
  const pace = createPace();
  let traffic = createTraffic();
  /** @type {Map<string, Camera>} */
  const cameras = new Map();
  /** The one shown: the last whose picture came. @type {Camera|null} */
  let current = null;
  /** @type {MediaStream|null} */
  let voice = null;
  let seconds = 0;
  let numbers = '';

  // --- the scene

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  // There is only the picture to draw, so draw it sharp: as many pixels as the headset's own, to the edges.
  renderer.xr.setFramebufferScaleFactor(1.25);
  renderer.xr.setFoveation(0);
  $('view').append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = DARK;
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 60);
  camera.position.y = EYES;
  camera.rotation.order = 'YXZ';
  // Something still underfoot, small enough not to cross the picture.
  const ground = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.45, 48), new THREE.MeshBasicMaterial({ color: '#3a4a68' }));
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const feed = createFeed();
  const screen = createScreen(feed.texture);
  scene.add(screen.group);
  const relief = createRelief(renderer, feed.texture);
  scene.add(relief.mesh);
  const stage = createStage();
  /** Whether the scene in 3D has been put before you. */
  let staged = false;
  let flatFor = 0; // s
  const words = createLabel({ width: 1.5, lines: 2 }); // where the picture will be, until it comes
  const readout = createLabel({ width: 0.9, lines: 5, size: 40 }); // the numbers
  let showNumbers = false;

  const fit = () => {
    renderer.setSize(innerWidth, innerHeight);
    camera.aspect = innerWidth / innerHeight;
    // Beside the panel rather than behind it, where there is room.
    const over = innerWidth > 900 && !mine?.pairs ? $('viewer').querySelector('.panel').offsetWidth / 2 : 0;
    camera.setViewOffset(innerWidth, innerHeight, -over, 0, innerWidth, innerHeight);
  };
  addEventListener('resize', () => renderer.xr.isPresenting || fit());
  fit();

  // --- what is wanted of the other one

  /** With two headsets, the browser remembers it: that is how someone wants to use them. */
  const ticks = mine?.pairs ? { picture: $('their-picture'), sound: $('their-voice') } : { picture: $('show'), sound: $('sound') };
  const wants = {
    get picture() {
      return ticks.picture.checked;
    },
    get sound() {
      return ticks.sound.checked;
    },
  };
  for (const kind of KINDS) {
    const tick = ticks[kind];
    if (mine?.pairs) tick.checked = choice(store('localStorage'), tick.id, true);
    tick.onchange = () => {
      if (mine?.pairs) keepChoice(store('localStorage'), tick.id, tick.checked);
      cameras.forEach(ask); // who sends it holds it back, or goes on
      if (kind === 'picture') {
        for (const c of cameras.values()) c.turns = createTurns(); // nor does it say meanwhile which way it points
        changeKind();
        feed.play(toShow());
        drawWays();
      }
      playSound();
      draw();
      showMenu();
    };
  }
  const toShow = () => (wants.picture ? (current?.picture ?? null) : null);

  // --- the screen's place and size

  const aim = createAim();
  let aimedFor = -1; // which of the feed's frames
  const head = new THREE.Vector3();
  const facing = new THREE.Quaternion();
  /** Where each eye is, from the middle between them. */
  const eachEye = [new THREE.Vector3(), new THREE.Vector3()];
  /** Finds the head: where the headset says it is for the frame being drawn, since three's camera has the last one's. @param {XRFrame} [frame] */
  function findHead(frame) {
    const space = renderer.xr.getReferenceSpace();
    const pose = frame && space && frame.getViewerPose(space);
    if (pose) {
      head.copy(/** @type {any} */ (pose.transform.position));
      facing.copy(/** @type {any} */ (pose.transform.orientation));
      for (const view of pose.views) eachEye[view.eye === 'right' ? 1 : 0].copy(/** @type {any} */ (view.transform.position)).sub(head);
    } else if (!renderer.xr.isPresenting) {
      camera.getWorldPosition(head);
      camera.getWorldQuaternion(facing);
    }
  }
  /** Where the eyes are, or were, that the screen is around. */
  const eyes = new THREE.Vector3();
  let wordsYaw = 0;
  /** Puts the screen in front of the head, at its height, and lines the camera up with the way you face. @param {boolean} [up]  as far up or down as you look, if it comes along with you */
  function placeScreen(up = false) {
    screen.move(eyes.copy(head));
    aim.place((wordsYaw = heading(facing.toArray())), up && follow.stay ? height(facing.toArray()) : 0);
    aimedFor = -1;
    staged = false;
  }
  /** How far you can turn from its middle, aside, and up or down, and still be looking at it: radians. */
  const reach = () => ['x', 'y'].map((way) => Math.max(LEAST, AT_IT * Math.atan(screen.picture.scale[way] / 2 / screen.distance)));
  /**
   * Whether the screen moves with you, is locked before you, comes along as you turn, and is in depth where the camera sends that.
   * @type {{ move: boolean, lock: boolean, stay: boolean, deep: boolean }}
   */
  const follow = { move: true, lock: false, stay: false, deep: true };
  findHead();
  placeScreen();

  // How much earlier a frame was taken than it says, learned while the camera is turned about (timing.js).
  const glance = createGlance(renderer, feed.texture);
  const timing = createTiming();
  let lag = USUAL_LAG_MS;
  let learned = false;
  const usualLag = () => (current?.pair ? PAIR_LAG_MS : USUAL_LAG_MS);
  /** The picture's size in points: where it holds two, one for each eye, that of one. */
  const sizeOf = ({ videoWidth, videoHeight } = feed.video) => ({ width: videoWidth / (current?.pair ? 2 : 1), height: videoHeight });
  /** The last look at the picture. @type {{ at: number, across: Float32Array, down: Float32Array }|null} */
  let looked = null;
  let canLook = true;
  let clock = '';
  function look() {
    if (!feed.clock) return;
    if (feed.clock !== clock) {
      // The frames' times come from elsewhere now, and are off by something else.
      clock = feed.clock;
      relearn();
      lag = usualLag();
      learned = false;
    }
    const taken = feed.takenAt;
    // The angle one sample spans, in the middle of the picture.
    const { w, h } = screenSize({ mm: current.mm, ...sizeOf(), distance: 1 });
    glance.take(current.pair)?.then((seen) => {
      const right = looked && slide(looked.across, seen.across);
      const down = looked && slide(looked.down, seen.down);
      if (looked && right !== null && down !== null) timing.add({ from: looked.at, to: taken, right: (right * w) / SAMPLES, down: (down * h) / SAMPLES });
      looked = { at: taken, ...seen };
    }, blind);
    const found = timing.find(pointed);
    if (found === null) return;
    lag = found;
    learned = true;
  }
  const pointed = (time) => current?.turns.at(time) ?? level(0);
  function relearn() {
    timing.clear();
    looked = null;
  }
  /** The picture goes on without; only its timing stays as it is. @param {unknown} err */
  function blind(err) {
    canLook = false;
    console.warn('telep: the picture could not be looked at', err);
  }

  /** @param {keyof typeof follow} id @param {boolean} yes */
  function choose(id, yes) {
    $(id).checked = follow[id] = yes;
    keepChoice(store('localStorage'), id, yes);
  }
  for (const id of /** @type {const} */ (['move', 'lock', 'stay', 'deep'])) {
    $(id).checked = follow[id] = choice(store('localStorage'), id, follow[id]);
    $(id).onchange = () => {
      choose(id, $(id).checked);
      // It can't stay before you and hang where the camera points.
      if (id === 'stay' && follow.stay) choose('lock', true);
      if (id === 'lock' && !follow.lock) choose('stay', false);
      if ((id === 'lock' || id === 'stay') && renderer.xr.isPresenting && !hands.pinned) placeScreen(); // before you; and let go, a scene in 3D is level again
      draw();
      showMenu();
    };
  }
  function drawSettings() {
    $('size').value = Math.round(screen.size * 100);
    $('distance').value = screen.distance;
    $('size-says').textContent = Math.abs(screen.size - 1) < 0.005 ? 'life-size' : `${Math.round(screen.size * 100)}% of life-size`;
    $('distance-says').textContent = `${screen.distance.toFixed(1)} m`;
  }
  for (const [id, range, scale] of /** @type {const} */ ([['size', SIZE, 100], ['distance', DISTANCE, 1]])) {
    $(id).min = range.least * scale;
    $(id).max = range.most * scale;
    $(id).oninput = () => {
      screen.set({ [id]: Number($(id).value) / scale });
      drawSettings();
    };
  }
  const usual = () => {
    screen.set({ size: SIZE.usual, distance: DISTANCE.usual });
    drawSettings();
  };
  $('usual').onclick = usual;
  $('place').onclick = () => placeScreen();
  drawSettings();

  // On this page, drag to look about.
  /** @type {{ x: number, y: number }|null} */
  let drag = null;
  const canvas = renderer.domElement;
  canvas.style.touchAction = 'none';
  canvas.onpointerdown = (e) => {
    drag = { x: e.clientX, y: e.clientY };
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointerup = canvas.onpointercancel = () => (drag = null);
  canvas.onpointermove = (e) => {
    if (!drag) return;
    camera.rotation.y += (e.clientX - drag.x) * 0.004;
    camera.rotation.x = Math.max(-1.4, Math.min(1.4, camera.rotation.x + (e.clientY - drag.y) * 0.004));
    drag = { x: e.clientX, y: e.clientY };
  };

  // --- in VR: the menu, and what the hands do

  /** Presses one of the page's own switches, so that the page and the menu always agree. */
  const flip = (id) => $(id).click();
  const menu = createMenu({
    opened: () => {
      menu.put(head, facing);
      showMenu();
    },
    move: () => flip('move'),
    lock: () => flip('lock'),
    stay: () => flip('stay'),
    deep: () => flip('deep'),
    pin: () => hands.pin(),
    around: () => hands.around(),
    front: () => placeScreen(),
    size: (place) => {
      if (hands.pinned) screen.across = fromSlider(place, WIDTH);
      else screen.set({ size: fromSlider(place, SIZE) });
      showMenu();
    },
    distance: (place) => {
      screen.set({ distance: fromSlider(place, DISTANCE) });
      showMenu();
    },
    volume: (place) => {
      $('volume').value = Math.round(place * 100);
      $('volume').oninput();
    },
    picture: () => ticks.picture.click(),
    sound: () => ticks.sound.click(),
    talk: () => (mine?.pairs ? mine.flipMicrophone() : flip('talk')),
    mine: () => mine?.flip(),
    answer: (yes) => mine?.asking && mine.decide(mine.asking.id, yes),
    usual: () => {
      if (hands.pinned) screen.across = WIDTH.usual;
      else usual();
      showMenu();
    },
    numbers: () => (showNumbers = !showNumbers),
    leave: () => renderer.xr.getSession()?.end(),
  });
  scene.add(menu.group);
  const hands = createHands({
    renderer,
    scene,
    screen,
    menu,
    head,
    facing,
    place: () => placeScreen(true),
    usual,
    sized: () => !inScene(),
    numbers: () => (showNumbers = !showNumbers),
    points: () => canPoint && !!mine?.pairs && !!toShow() && current.pair && feed.ready,
    changed: () => showMenu(),
  });

  // --- pointing: in the other one's picture, and in your room

  const pointing = createPointing(renderer, feed.texture, (message) => current && link.point.send(message, current.id));
  const marks = createMarks();
  scene.add(pointing.cursor, marks.group);
  /** Where your head has been, for what others point at in a picture of a moment ago. */
  const trail = createTrail();
  /** When the picture shown was taken, by the clock of whoever took it. */
  let takenThere = 0;
  let canPoint = true;
  let warm = false;
  /** The drawing goes on without, whatever goes wrong with it. @template T @param {() => T} it @returns {T|undefined} */
  function trying(it) {
    if (!canPoint) return undefined;
    try {
      return it();
    } catch (err) {
      canPoint = false;
      console.warn('telep: there is no pointing any more', err);
      return undefined;
    }
  }
  function noMarks() {
    marks.clear();
    trail.clear();
  }
  if (mine)
    mine.marked = (id, mark) => {
      if (!mark) return marks.drop(id);
      const then = renderer.xr.isPresenting && trail.at(mark.t);
      if (then) marks.put(id, inRoom(then, mine.pose, mark.place), mark.held);
    };
  /** What there is to say about it, or ''. */
  function aboutPointing() {
    if (!ownRoom && marks.count) return 'They point at something in your room. To see where,\nleave, and choose “Show it in my room”.';
    if (!hands.pointer || !current?.pair) return '';
    if (!current.turns.any) return 'They aren’t in VR, or in their own room:\nyou can’t point at anything there now.';
    return current.room ? '' : 'They don’t see their own room now,\nand so not what you point at.';
  }
  /** Whether you're in the scene in 3D, where everything is as large and as far as it is. */
  const inScene = () => !!current?.deep && follow.deep && !hands.pinned;
  // A browser can't well ask for the microphone in VR, so there it's only for whom it was allowed before.
  let mayTalk = false;
  navigator.permissions?.query({ name: /** @type {any} */ ('microphone') }).then((microphone) => {
    const look = () => {
      mayTalk = microphone.state === 'granted';
      showMenu();
    };
    microphone.onchange = look;
    look();
  }, () => {});
  function showMenu() {
    if (mine?.asking) menu.ask(mine.asking.name, mine.pairs);
    if (!menu.open) return;
    const { pinned } = hands;
    menu.show({
      status: status() + (mine?.on && !mine.pairs ? ' They see what you see.' : ''),
      ...follow,
      sendsDeep: !!current?.deep || !!current?.pair,
      inScene: inScene(),
      pinned,
      size: pinned ? toSlider(screen.across, WIDTH) : toSlider(screen.size, SIZE),
      sizeSays: pinned ? `${Math.round(screen.across * 100)} cm` : Math.abs(screen.size - 1) < 0.005 ? 'life-size' : `${Math.round(screen.size * 100)}%`,
      distance: toSlider(screen.distance, DISTANCE),
      distanceSays: `${screen.distance.toFixed(1)} m`,
      volume: Number($('volume').value) / 100,
      picture: wants.picture,
      ownRoom,
      sound: wants.sound,
      pairs: !!mine?.pairs,
      talk: mine?.pairs ? mine.microphone : $('talk').checked,
      mayTalk: mayTalk || !!mine?.pairs,
      mine: mine?.wanted ? (mine.busy ? 'busy' : mine.on ? 'on' : 'off') : null,
      numbers: showNumbers,
    });
  }

  // The words, the numbers and the small Menu button go with the picture: before you, level, and about
  // where it is, as a camera in someone's hand is never quite still; or on it where it is pinned. For each,
  // its place before you and how it leans back there; and on a pinned picture how high up, from its lower
  // and upper edge, and how large, both by its longer side.
  const near = new THREE.Group();
  scene.add(near);
  const hung = [
    { mesh: words.mesh, at: [0, 0, -2], lean: 0, up: (low, high) => (low + high) / 2, size: 0.58 },
    { mesh: readout.mesh, at: [0, -0.55, -1.1], lean: 0.46, up: (low, high, side) => high + 0.14 * side, size: 1 },
    { mesh: menu.opener.mesh, at: [0, -0.62, -0.66], lean: 0.75, up: (low, high, side) => low - 0.15 * side, size: 1.6 },
    { mesh: menu.asks.mesh, at: [0, -0.3, -0.85], lean: 0.34, up: (low, high, side) => low - 0.3 * side, size: 1.2 },
  ];
  function hang() {
    const { pinned } = hands;
    const { position, scale } = screen.picture;
    const off = heading(screen.group.quaternion.toArray()) - wordsYaw;
    const apart = Math.atan2(Math.sin(off), Math.cos(off));
    if (!pinned && Math.abs(apart) > SLACK) wordsYaw += apart - Math.sign(apart) * SLACK;
    near.position.copy(eyes);
    near.quaternion.fromArray(follow.stay && !pinned ? aim.front : level(wordsYaw));
    for (const { mesh, at, lean, up, size } of hung) {
      const on = pinned ? screen.group : near;
      if (mesh.parent !== on) on.add(mesh);
      if (pinned) mesh.position.set(0, up(position.y - scale.y / 2, position.y + scale.y / 2, screen.across), 0.01);
      else mesh.position.fromArray(at);
      mesh.rotation.x = pinned ? 0 : -lean;
      mesh.scale.setScalar(pinned ? size * screen.across : 1);
    }
  }

  // --- VR, and your own room behind the picture

  let placeIn = 0; // frames until the screen is placed, once the headset knows where the head is
  const whereHead = () => ({ at: head.toArray(), yaw: heading(facing.toArray()) });
  /** @type {[string, XRSessionMode, string][]} */
  const ways = [['enter-vr', 'immersive-vr', 'Enter VR'], ['enter-ar', 'immersive-ar', 'Show it in my room']];
  let ownRoom = false; // you see it around you
  /** Without the picture there is only your own room to go to. */
  function drawWays(inside = renderer.xr.isPresenting) {
    for (const [id, , name] of ways) $(id).textContent = inside ? 'Leave' : name;
    if (!inside && !wants.picture) $('enter-ar').textContent = OWN_ROOM;
    $('enter-vr').hidden = !inside && !wants.picture;
    $('enter-ar').classList.toggle('main', !inside && !wants.picture);
  }
  drawWays();
  for (const [id, mode, name] of ways) {
    navigator.xr?.isSessionSupported(mode).then((ok) => ($(id).disabled = !ok), () => {});
    $(id).onclick = async () => {
      const running = renderer.xr.getSession();
      if (running) return running.end();
      try {
        const session = await navigator.xr.requestSession(mode, { optionalFeatures: ['local-floor', 'hand-tracking'] });
        ownRoom = mode === 'immersive-ar';
        if (mine) mine.ownRoom = ownRoom;
        screen.glass(ownRoom);
        scene.background = ownRoom ? null : DARK;
        ground.visible = !ownRoom;
        session.addEventListener('end', () => {
          drawWays(false);
          ownRoom = false;
          if (mine) mine.ownRoom = false;
          screen.glass(false);
          noMarks();
          scene.background = DARK;
          ground.visible = true;
          showNumbers = false;
          hands.rest();
          mine?.faces(null);
          camera.position.set(0, EYES, 0);
          camera.rotation.set(0, 0, 0);
          findHead();
          placeScreen();
          fit();
          drawSettings();
        });
        playSound(); // that was a touch, which it may have been waiting for
        await renderer.xr.setSession(session);
        drawWays(true);
        placeIn = SETTLE;
        // The headset's own recentring (holding its button) moves everything: bring the screen along.
        renderer.xr.getReferenceSpace()?.addEventListener('reset', () => {
          placeIn = SETTLE;
          noMarks(); // they'd be elsewhere now
        });
      } catch (err) {
        $('viewer-note').textContent = `${name} didn’t work: ${err.message}`;
      }
    };
  }
  if (!navigator.xr) $('viewer-note').textContent = 'This browser has no VR. The picture shows on this page; drag to look about.';

  let last = 0;
  let offFor = 0; // s that the other headset's cameras have been off
  let lookSoon = false;
  let way = level(0); // where the camera pointed when it took the frame shown
  const tilt = createTilt();
  const line = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  /** Whether each eye may have its own picture (pair.js). */
  const fits = () => tilt.fits(line.copy(eachEye[1]).sub(eachEye[0]).applyQuaternion(turned.copy(screen.group.quaternion).invert()).toArray());
  let tells = false; // the other headset, which way this one faces: with every second frame
  renderer.setAnimationLoop((time, frame) => {
    const dt = Math.min(0.1, (time - last) / 1000);
    last = time;
    pace.drawn(time);
    const inVR = renderer.xr.isPresenting;
    const was = placeIn && hands.pinned ? whereHead() : null;
    findHead(frame);
    if (mine && inVR) {
      const now = /** @type {any} */ (frame)?.predictedDisplayTime ?? performance.now() + AHEAD_MS;
      if ((tells = !tells)) mine.faces(facing.toArray(), now);
      trail.add(now, head.toArray(), facing.toArray());
    }
    if (inVR) {
      if (was && jumped(was, whereHead(), dt)) {
        hands.carry(was, whereHead());
        placeIn = 1; // that was it: a head turned fast is not to be taken for another
      }
      if (placeIn && !--placeIn) {
        if (!hands.pinned) placeScreen();
        menu.put(head, facing);
      }
      if (follow.move) {
        menu.group.position.add(head).sub(eyes);
        eyes.copy(head);
      }
      hands.update(dt);
      if (!hands.pinned) screen.move(eyes);
      if (follow.stay && !hands.pinned && !menu.open) aim.come(facing.toArray(), reach(), dt); // the menu is looked at by itself
    }
    feed.refresh();
    let there = wants.picture && !!current?.picture && feed.ready;
    // In 3D the pictures are numbered, and it's there once one is that the camera has told about.
    const deep = there && current.deep;
    if (deep) relief.look(feed.video.videoWidth, feed.video.videoHeight);
    there &&= !deep || !!relief.seen;
    const pair = there && current.pair;
    if (there) {
      const { width, height } = sizeOf();
      screen.shape(current.mm, width, height * (deep ? 1 - SHARE : 1)); // the number isn't part of the picture
    }
    screen.picture.visible = there;
    screen.picture.material.visible = !deep && !pair;
    relief.mesh.visible = there && deep;
    // Turned as the camera was when it took the frame shown, and only with a new frame: what is in the
    // picture then stays where it really is, while the picture's edges move.
    if (deep) {
      if (there) showDeep(dt, inVR);
    } else if (inVR && hands.pinned) aim.hold();
    else if (!(inVR && there && current.turns.any)) screen.face(aim.hold());
    else {
      if (feed.frame !== aimedFor) {
        way = current.turns.at(feed.takenAt - lag);
        takenThere = current.turns.theirs(feed.takenAt - lag);
        aimedFor = feed.frame;
        lookSoon = true;
        if (!follow.lock) screen.face(aim.turn(way));
      }
      if (follow.lock) screen.face(aim.lock(way, dt)); // which goes on between two frames
    }
    const deepPair = pair && inVR && follow.deep && fits();
    screen.split(pair, deepPair ? eachEye : null);
    const points = pair && inVR && !hands.pinned && current.turns.any ? hands.pointer : null;
    const wide = Math.tan(longAngle(current?.mm ?? DEFAULT_MM) / 2);
    hands.meets = trying(() => pointing.aim(points, { head, eyes: eachEye, deep: deepPair, group: screen.group, distance: screen.distance, size: screen.size, wide, high: wide * (screen.picture.scale.y / screen.picture.scale.x), apart: USUAL_POSE.apart }, facing));
    marks.group.visible = ownRoom;
    if (inVR) marks.update(head, facing, dt);
    // What they point at may be behind their picture.
    if (ownRoom) screen.clear += ((marks.count ? CLEAR : 0) - screen.clear) * (1 - Math.exp(-dt / CLEARS_S));
    menu.asks.visible = inVR && !menu.open && !!mine?.asking;
    hang();
    menu.update();
    const its = allowing();
    offFor = !there && its?.pair && !its.on ? offFor + dt : 0;
    words.show(there && current.on ? '' : inVR ? wordsInVR() : status());
    readout.show(hands.hint || (inVR && aboutPointing()) || (mine?.trouble ? `Your ${mine.trouble} didn’t start.\nOutside VR, this page says why.` : '') || (there && deep && inVR ? tip() : '') || (showNumbers ? numbers : ''));
    renderer.render(scene, camera);
    if (pair && !warm) {
      warm = true;
      trying(pointing.warm);
    }
    if (lookSoon && points) trying(() => pointing.look(takenThere));
    if (lookSoon && canLook) {
      try {
        look(); // now that the frame is in the texture
      } catch (err) {
        blind(err); // thrown out of here, it would stop the drawing
      }
    }
    lookSoon = false;
  });

  /** What stands before you there while there is no picture. Over your own room, nothing you know already: that is what you want to see. */
  function wordsInVR() {
    const off = !wants.picture && !!allowing();
    if (ownRoom && (off || offFor > TOLD_S)) return '';
    return off ? `${mine?.pairs ? 'Their' : 'The'} picture is off.\nTo see your own room, leave and choose “${OWN_ROOM}”.` : status();
  }

  /** What the camera in 3D needs, or ''. */
  function tip() {
    if (!current.placed) return status(); // and the picture stands still
    return inScene() && flatFor > STILL_FLAT_S ? 'Still flat: the camera has to be moved a little,\nto see how far things are.' : '';
  }

  /** The picture of a camera in 3D: the scene around you, or flat as any other. @param {number} dt @param {boolean} inVR */
  function showDeep(dt, inVR) {
    const taken = relief.seen;
    flatFor = taken.deep ? 0 : flatFor + dt;
    if (!staged) stage.put(whereHead(), taken);
    staged = true;
    if (inVR && follow.lock && !hands.pinned) stage.turn(times(aim.lock(taken.q, dt), undo(taken.q)), taken.at);
    stage.go(head.toArray(), taken.at, dt, follow.move);
    const { spot, q } = stage.standing;
    if (inVR && hands.pinned) {
      relief.replace(screen, follow.deep);
      aim.hold();
      return;
    }
    // On this page it stays where it is, as an ordinary camera's does.
    if (inVR && follow.deep) relief.fill(spot, q, screen.distance);
    else relief.hang(eyes.toArray(), inVR ? q : aim.hold(), inVR, screen.distance, screen.size);
    screen.face(inVR ? times(q, taken.q) : aim.hold()); // for what hangs before it
  }

  // --- the camera

  showLog(link.session, $('viewer-log'));
  $('me').textContent = link.session.self.name;
  link.session.on('self', (self) => ($('me').textContent = self.name));

  /** Asks to watch, and says what for: also when that changes. @param {Camera} c */
  const ask = (c) => link.watch.send({ key, eyes: !!mine, picture: wants.picture, sound: wants.sound }, c.id);
  link.session.on('join', (peer) => {
    if (peer.page !== 'camera' && peer.page !== 'both') return;
    /** @type {Camera} */
    const c = { id: peer.peerId, name: peer.name ?? 'the camera', state: '', on: true, sounds: true, mm: DEFAULT_MM, front: false, deep: false, placed: false, pair: false, room: false, turns: createTurns(), since: 0, picture: null, sound: null };
    cameras.set(c.id, c);
    ask(c);
    draw();
  });
  link.session.on('leave', (peer) => {
    const c = cameras.get(peer.peerId);
    if (!c) return;
    cameras.delete(c.id);
    if (current === c) show(next());
    draw();
  });
  link.watch.on((data, peer) => {
    const c = cameras.get(peer.peerId);
    const answer = /** @type {any} */ (data);
    if (!c || !['asking', 'allowed', 'refused'].includes(answer?.state)) return;
    c.state = answer.state;
    c.on = answer.on !== false;
    c.sounds = answer.sound !== false;
    c.mm = readLens(answer.mm) ?? DEFAULT_MM;
    if (c.front !== !!answer.front) {
      c.front = !!answer.front;
      if (current === c) {
        aim.loosen();
        looked = null;
      }
    }
    c.placed = !!answer.placed;
    c.room = !!answer.room;
    if (answer.points === false) c.turns = createTurns(); // its wearer left VR: where it pointed last means nothing now
    if (c.deep !== !!answer.deep || c.pair !== !!answer.pair) {
      c.deep = !!answer.deep;
      c.pair = !!answer.pair;
      if (current === c) changeKind();
    }
    if (c.state !== 'allowed') {
      c.picture = c.sound = null;
      if (current === c) show(next());
    } else if (c.pair && !c.on && c.picture) {
      c.picture = null; // its last one would hang there, while you may go on talking
      if (current === c) show(c);
    }
    draw();
  });
  /** Counts such changes, so that nothing from before is taken for what comes after. */
  let kind = 0;
  /** The camera is another, or sends in 3D now, or no longer. */
  function changeKind() {
    kind++;
    aim.loosen();
    relearn();
    relief.clear();
    staged = false;
    flatFor = 0;
    if (current?.pair) {
      lag = PAIR_LAG_MS;
      learned = false;
    }
  }
  /** Unpacks what goes with the pictures in 3D, from the first on. @type {Worker|null} */
  let unpacker = null;
  link.depth.on((data, peer) => {
    const c = cameras.get(peer.peerId);
    if (!c?.deep || c !== current || !ArrayBuffer.isView(data)) return;
    if (!unpacker) {
      unpacker = new Worker(new URL('./depth-worker.js', import.meta.url), { type: 'module' });
      unpacker.onmessage = ({ data: { taken, its, arrived, size } }) => its === kind && relief.add(taken, arrived, size);
    }
    unpacker.postMessage({ message: data, its: kind, arrived: performance.now(), size: data.byteLength });
  });
  link.turn.on((data, peer) => {
    const reading = readTurn(data);
    if (reading) cameras.get(peer.peerId)?.turns.add(reading, performance.now());
  });
  link.onStream((stream, peerId, kind) => {
    const c = cameras.get(peerId);
    if (!c || (kind !== 'picture' && kind !== 'sound')) return;
    c[kind] = stream;
    c.since = seconds;
    if (kind === 'picture' || !current || current === c) show(kind === 'picture' ? c : (current ?? c));
  });
  /** The one to show when the last is gone: with a picture, or else to be heard. */
  const next = () => {
    const all = [...cameras.values()];
    return all.find((c) => c.picture) ?? all.find((c) => c.sound) ?? null;
  };
  /** One that has let this device in. */
  const allowing = () => (current?.state === 'allowed' ? current : [...cameras.values()].find((c) => c.state === 'allowed'));

  /** @param {Camera|null} c */
  function show(c) {
    const changed = current !== c;
    if (changed && current && voice) link.unsend(voice, current.id);
    current = c;
    if (changed) {
      changeKind();
      traffic = createTraffic();
    }
    feed.play(toShow());
    if (changed && c && voice) link.send(voice, c.id, 'voice');
    playSound();
    draw();
  }

  // --- the sound, both ways

  const speaker = new Audio();
  function playSound() {
    speaker.muted = !wants.sound;
    speaker.volume = Number($('volume').value) / 100;
    const stream = current?.sound ?? null;
    if (speaker.srcObject !== stream) speaker.srcObject = stream;
    if (stream && !speaker.muted) speaker.play().then(() => ($('unmute').hidden = true), (err) => ($('unmute').hidden = err.name !== 'NotAllowedError'));
  }
  $('volume').oninput = $('unmute').onclick = () => {
    playSound();
    showMenu();
  };

  $('talk').onchange = async () => {
    showMenu();
    if (!$('talk').checked) {
      if (voice && current) link.unsend(voice, current.id);
      for (const track of voice?.getTracks() ?? []) track.stop();
      voice = null;
      return;
    }
    try {
      voice = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
      if (current) await link.send(voice, current.id, 'voice');
    } catch {
      $('talk').checked = false;
      $('viewer-note').textContent = 'The microphone didn’t start. Check that this page may use it.';
      showMenu();
    }
  };

  // --- the page

  const other = mine?.pairs ? 'the other headset' : 'the camera';
  const Other = other[0].toUpperCase() + other.slice(1);
  /** On a headset, the first page has a button for two that see through each other. Enter presses the one before it. */
  const looksOn = !mine?.pairs && !document.querySelector('button[value=both]').hidden;
  function status() {
    const all = [...cameras.values()];
    const allowed = allowing();
    const heard = (/** @type {Camera} */ c, /** @type {boolean} */ seen) => (mine?.pairs ? hearingSays({ wants, sounds: c.sounds, seen }) : '');
    const off = (/** @type {Camera} */ c) => (c.pair ? `The cameras of ${mine?.pairs ? 'the other headset' : 'that headset'} are off.${heard(c, false)}` : 'The camera has stopped.');
    if (allowed && !wants.picture) return withoutPicture({ wants, sounds: allowed.sounds, pairs: !!mine?.pairs });
    if (current?.picture) {
      if (!current.on) return off(current);
      if (current.deep && !current.placed) return 'The camera is finding its place.\nIt should be moved slowly about.';
      return feed.ready && (!current.deep || relief.seen) ? `${current.pair ? `Seeing through ${current.name}` : `Watching ${current.name}`}${current.deep ? ', in 3D' : ''}.${heard(current, true)}` : 'The picture is on its way…';
    }
    if (allowed) return allowed.pair && !allowed.on ? off(allowed) : 'The picture is on its way…';
    if (all.some((c) => c.state === 'asking')) return `Tap Allow on ${other}.`;
    const no = all.find((c) => c.state === 'refused');
    if (no) return no.pair && looksOn ? 'The other headset turned this one down.\nTo see through each other, go back and choose “Two headsets”.' : `${Other} turned this device down.`;
    if (all.length) return `Found ${other}. Asking it for the picture…`;
    if (seconds > RELAY_WAIT_S && !link.session.relays.open) return 'Can’t reach the servers that introduce the devices.\nCheck the internet connection.';
    return `Looking for ${mine?.pairs ? 'another headset' : 'a camera'} with the code ${code}…`;
  }
  function draw() {
    const text = status();
    if ($('viewer-status').textContent !== text) $('viewer-status').textContent = text;
    const { width, height } = sizeOf();
    const angles = toShow() && width ? viewAngles(current.mm, width, height) : null;
    $('sees').textContent = angles ? `${current.pair ? 'Each of its cameras' : 'The camera'} sees ${Math.round(angles.across)}° across and ${Math.round(angles.down)}° up and down.` : '';
    $('viewer-numbers').textContent = numbers;
    $('turn-says').textContent =
      follow.lock || !toShow() || current.deep ? ''
      : current.turns.any ? `To line them up, point the camera the way you face and pull the trigger. ${learned ? `The screen’s timing is matched to this camera (${Math.round(lag)} ms).` : 'Turn the camera about for some seconds in VR, and the headset learns its timing.'}`
      : current.pair ? 'It says which way it looks once its wearer is in VR.'
      : seconds - current.since > SENSOR_WAIT_S ? 'This camera doesn’t say which way it points, so the screen stays level.'
      : '';
  }
  feed.video.addEventListener('resize', draw);

  setInterval(async () => {
    seconds++;
    for (const c of cameras.values()) if (!c.state && seconds % ASK_AGAIN_S === 0) ask(c);
    const from = current ?? allowing();
    const pc = from && link.connection(from.id);
    if (pc) {
      const reports = [...(await pc.getStats()).values()];
      const all = traffic(reports);
      const read = meter(reports);
      const seen = !!toShow();
      const deep = seen && current.deep;
      numbers = [seen ? describeReceiving(read, deep ? relief.delay : feed.delay) : describePath(all), describeTraffic(all), deep && relief.describe(), pace.describe()].filter(Boolean).join('\n');
    } else numbers = '';
    if (renderer.xr.isPresenting) drawSettings();
    draw();
    showMenu();
  }, 1000);
  if (mine)
    mine.changed = () => {
      showMenu();
      if (current?.sound && speaker.paused) playSound(); // it may have been a touch, which the sound was waiting for
    };
  addEventListener('pagehide', () => link.leave());
  addEventListener('pageshow', (e) => e.persisted && location.reload()); // Back: the session was left
  draw();

  // For tools/e2e.mjs.
  if (globalThis.telepTest) {
    Object.assign(globalThis.telepTest, { renderer, scene, camera, screen, relief, stage, words, readout, feed, speaker, cameras, link, menu, hands, pointing, marks });
    Object.defineProperties(globalThis.telepTest, { numbers: { get: () => numbers }, lag: { get: () => (learned ? lag : null) } });
  }
}
