// The camera's side: a tablet or phone standing where you want to be. It sends its picture and sound
// to each device the person here has allowed, and plays the headset's voice.
//
// The picture and the sound go as two streams. In one, the browser would hold the picture back to
// keep it in step with the sound, and here the delay matters more.
//
// Or it sends its picture in 3D (depth-camera.js): then AR has the camera, and the ordinary one is off.
//
// Of two headsets that see through each other, each has this and the headset's page at once (both.js). Then both
// go by one link, which stays as the cameras come and go, and those are its two front ones (pair-camera.js). A
// headset that watches a tablet has both sides, too: whoever holds the tablet can ask to see what the headset sees
// (their-view.js). Then it is only its left camera, off until its wearer allows it, each time.
//
// A device says which of the two streams it wants. What it doesn't, and what is off here, `flow` holds back: the
// browser then neither codes nor sends it, and it can go on within a fraction of a second.
import { createAllowed, isKey } from './allowed.js';
import { cameraName, DEFAULT_RATE, PICTURES, pictureFor, RATES, videoConstraints, VOICE, whyNoCamera } from './cameras.js';
import { choice, keepChoice } from './choices.js';
import { openDepthCamera, seesDepth, whyNoDepth } from './depth-camera.js';
import { pack } from './depth.js';
import { deviceModel, keepLens, lensFor } from './lens.js';
import { connect, showLog, store } from './link.js';
import { createMeter, describeSending } from './numbers.js';
import { DEFAULT_MM, lensOf, readLens } from './optics.js';
import { openPairCamera, whyNoPair } from './pair-camera.js';
import { createTheirView } from './their-view.js';
import { USUAL_POSE } from './pair.js';
import { readPoint } from './point.js';
import { packTurn, pointing, times } from './turns.js';
import { KINDS, sendingSays, startSays, turnedOff, wanted as wantedBy } from './ways.js';

const $ = (id) => /** @type {any} */ (document.getElementById(id));
const option = (value, text) => new Option(text, value);
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
/** Until this page is on the screen. A browser gives no camera to one that isn't. */
const onScreen = () =>
  new Promise((/** @type {(_?: unknown) => void} */ done) => {
    const look = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', look);
      done();
    };
    document.addEventListener('visibilitychange', look);
    look();
  });

const SILENT = ' The microphone didn’t start, so there is no sound.';
const NO_MICROPHONE = 'The microphone didn’t start. Check that this page may use it.';
const FLAT_AGAIN = 'It’s flat again: 3D ends when you leave it, or this page leaves the screen. Tap to start it again.';
/** A camera let go is free after a moment. */
const FREED_MS = 400;
/** More depths than this on their way to a device, and it gets none until some have arrived. */
const OWED = 4;
/** For a pair, unless someone chose: a headset's chip codes these, and its processor would have to do the browser's own choice. */
const PAIR_CODECS = ['H265', 'H264'];
/** How often a headset shows its wearer what it sends, on the page. */
const SMALL_MS = 200;
/** So long it's told in VR that a camera or the microphone didn't start. */
const TROUBLE_MS = 10_000;

/**
 * A device that asked to watch.
 * @typedef {object} Viewer
 * @property {string} id  its peer id
 * @property {string} name
 * @property {string} key  allowed.js
 * @property {'asking'|'allowed'|'refused'} state
 * @property {(reports: Iterable<any>) => import('./numbers.js').Numbers|null} meter
 * @property {import('./numbers.js').Numbers|null} numbers
 * @property {import('./ways.js').Both} wants  which of the two it wants
 * @property {Map<'picture'|'sound', MediaStream>} sent  what it has been sent, though it may be held back now; another map each time it's allowed or sent away
 * @property {HTMLAudioElement|null} voice
 * @property {number} owed  messages with depth on their way to it
 * @property {boolean} eyes  whether it is a headset with a camera of its own, to see through
 */

/**
 * What the headset's page needs of its own cameras, for the menu in VR.
 * @typedef {object} Mine
 * @property {boolean} pairs  it's one of two headsets that see and hear each other, and not one that watches a tablet
 * @property {boolean} wanted  there is someone who may see through them
 * @property {string} trouble  what has just failed to start: 'cameras' or 'microphone', else ''
 * @property {boolean} on  they are on, and sent to whoever is allowed and wants that
 * @property {boolean} busy  starting
 * @property {() => void} flip  starts or stops them, and nothing else
 * @property {boolean} microphone  of one of two: its wearer's voice is on
 * @property {() => void} flipMicrophone
 * @property {{ id: string, name: string }|null} asking  who waits for an answer
 * @property {(id: string, yes: boolean) => void} decide
 * @property {(facing: number[]|null, t?: number) => void} faces  which way the wearer faces, and when (ms, by this page); null once that isn't known
 * @property {import('./pair.js').Pose} pose  how its cameras sit
 * @property {boolean} ownRoom  set by the headset's page: its wearer sees their own room, and so what is marked there
 * @property {(id: string, mark: ReturnType<typeof readPoint>) => void} marked  set by it, too: someone points at something in their room, or no longer does (null)
 * @property {() => void} changed  set by the headset's page: something of this is different now
 */

/**
 * @param {string} code
 * @param {ReturnType<typeof connect>|null} [shared]  for a device that watches too: the link of both, which stays
 * @param {boolean} [one]  a headset that watches a tablet: only its left camera, and only while someone there sees through it
 * @returns {Mine}
 */
export function open(code, shared = null, one = false) {
  const allowed = createAllowed(store('localStorage'));
  /** @type {Map<string, Viewer>} */
  const viewers = new Map();
  /** @type {ReturnType<typeof connect>|null} */
  let link = null;
  /** @type {MediaStream|null} */
  let picture = null;
  /** @type {MediaStream|null} */
  let sound = null;
  let timer = 0;
  let wakeLock = null;

  const say = (text) => ($('camera-status').textContent = text);
  const watching = () => [...viewers.values()].filter((v) => v.state === 'allowed');
  /** Those that want the picture, and so what goes with it. */
  const seeing = () => watching().filter((v) => v.wants.picture);
  /** The lens of the camera in use, in mm equivalent. */
  let mm = DEFAULT_MM;
  const model = deviceModel();
  /** Whether it's the camera on the screen's side, which looks the other way. */
  let front = false;
  /** The camera in 3D, while it runs. @type {Awaited<ReturnType<typeof openDepthCamera>>|null} */
  let deep = null;
  /** Whether this device has one. */
  let hasDepth = false;
  /** A headset's two front cameras, while they run. @type {Awaited<ReturnType<typeof openPairCamera>>|null} */
  let pair = null;
  let small = 0; // the timer that shows them here
  /** @type {import('./depth-camera.js').Knows} */
  let knows = { placed: false, deep: false, measures: true };
  /** What the headset sees, for whoever is here. */
  const theirs = shared ? null : createTheirView((message, id) => link?.watch.send(message, id));
  /** One of two headsets that see through each other: it sends its cameras' picture and its wearer's voice, each by itself. */
  const pairs = !!shared && !one;
  const eyes = $('my-picture');
  const microphone = pairs ? $('my-voice') : $('microphone');
  /** Whether its wearer wants to hear anyone; whether the headset is to be heard here. */
  const hear = pairs ? $('their-voice') : $('hear');

  // The choices.
  $('camera-code').textContent = code;
  $('picture').append(...PICTURES.map((p) => option(p.id, p.name)));
  $('rate').append(...RATES.map((r) => option(r, `up to ${r} Mbit/s`)));
  $('rate').value = DEFAULT_RATE;
  const codecs = new Set((RTCRtpSender.getCapabilities('video')?.codecs ?? []).map((c) => c.mimeType.replace(/^video\//i, '')));
  for (const extra of ['rtx', 'red', 'ulpfec', 'flexfec-03']) codecs.delete(extra);
  $('codec').append(option('', 'the browser’s choice'), ...[...codecs].map((c) => option(c, c)));
  if (pairs) for (const tick of [eyes, microphone]) tick.checked = choice(store('localStorage'), tick.id, true);

  // --- the camera and the microphone

  const wanted = () => videoConstraints({ deviceId: $('camera-list').value, picture: pictureFor($('picture').value) });

  /** Shows the picture here, and says what the camera gave. @param {MediaStreamTrack} track */
  function usePicture(track) {
    if (!picture) picture = new MediaStream();
    for (const old of picture.getVideoTracks()) picture.removeTrack(old);
    picture.addTrack(track);
    $('camera').classList.toggle('deep', !!deep);
    $('preview').srcObject = deep || pair ? null : picture; // in 3D the browser shows it, behind the page
    if (deep || pair) {
      $('gave').textContent = '';
      front = false;
      return;
    }
    const { width, height, frameRate, deviceId, facingMode } = track.getSettings();
    $('gave').textContent = `The camera gives ${width} × ${height}${frameRate ? `, ${Math.round(frameRate)} a second` : ''}.`;
    front = facingMode === 'user';
    $('preview').classList.toggle('mirror', front);
    if (deviceId) $('camera-list').value = deviceId;
    track.addEventListener('ended', () => {
      if (picture?.getVideoTracks()[0] === track) stop('The camera was taken away by the browser or another app.');
    });
  }

  const FROM = {
    you: 'As you set it for this camera.',
    known: 'Known for this camera.',
    guess: 'A guess for this camera. If things don’t look life-size, enter the focal length its spec sheet calls “equivalent”.',
  };
  /** @param {{ mm: number, from: 'you'|'known'|'guess' }} lens */
  function useLens(lens) {
    mm = lens.mm;
    $('lens-from').textContent = FROM[lens.from];
    $('lens-auto').hidden = lens.from !== 'you';
    answerAll();
  }
  /** Sets the lens of the camera now in use (lens.js). */
  async function findLens() {
    const track = picture?.getVideoTracks()[0];
    if (!track || deep) return;
    const focusModes = /** @type {any} */ (track.getCapabilities?.())?.focusMode;
    const devices = await navigator.mediaDevices.enumerateDevices();
    const lens = lensFor(
      {
        label: track.label,
        model: await model,
        backs: devices.filter((d) => /facing back/.test(d.label)).length,
        focuses: Array.isArray(focusModes) ? focusModes.includes('continuous') : null,
      },
      store('localStorage'),
    );
    if (picture?.getVideoTracks()[0] !== track) return; // another camera by now, which has its own
    $('lens-mm').value = lens.mm;
    $('lens').hidden = false;
    useLens(lens);
  }

  /** Fills the list of cameras, whose names the browser tells only once one is allowed. */
  async function listCameras() {
    const list = $('camera-list');
    const chosen = picture?.getVideoTracks()[0]?.getSettings().deviceId ?? list.value;
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    list.replaceChildren(...cameras.map((d, i) => option(d.deviceId, cameraName(d.label, i))));
    if (chosen) list.value = chosen;
  }

  // --- which way it points

  /** @type {number[]|null} */
  let pointed = null;
  /** Tells everyone watching, or only some. @param {Viewer[]} [to] */
  function tellTurn(to = seeing()) {
    if (!pointed || deep || shared) return; // in 3D each picture comes with its own, and a headset tells all the time
    const reading = packTurn(performance.now(), pointed);
    for (const v of to) link?.turn.send(reading, v.id);
  }
  /** @param {DeviceOrientationEvent} e */
  function onTurn(e) {
    pointed = pointing(e, screen.orientation?.angle ?? 0, front);
    tellTurn();
  }

  /** Which way a headset's wearer faces. @type {Mine['faces']} */
  function faces(facing, t = performance.now()) {
    const known = pointed !== null;
    pointed = facing && times(facing, mine.pose.looks);
    if (known !== !!pointed) answerAll();
    if (!pointed || !pair || one) return; // on a tablet its picture hangs nowhere
    const reading = packTurn(t, pointed);
    for (const v of seeing()) shared.turn.send(reading, v.id);
  }

  // --- a headset's own cameras, and its wearer's voice

  /** What is to be sent, once started. @returns {import('./ways.js').Both} */
  const ticked = () => (one ? { picture: true, sound: false } : { picture: eyes.checked, sound: microphone.checked });
  /** Whether the wearer's voice, or this device's sound, is on. */
  const speaks = () => !!sound?.getAudioTracks().some((track) => track.enabled);
  /** Lets the sound through only while it's ticked. It may have been changed while the browser asked for the microphone. */
  const letSpeak = () => sound?.getAudioTracks().forEach((track) => (track.enabled = microphone.checked));

  /** For whoever is in VR, where this page can't be read. @param {string} what */
  function failed(what) {
    trouble = what;
    clearTimeout(forgets);
    forgets = window.setTimeout(() => (trouble = ''), TROUBLE_MS);
  }

  /** Its two front cameras, or only the left one. Whether they started; if not, the page says why. */
  async function openEyes() {
    say(`Starting your ${CAMERAS}…`);
    try {
      pair = await openPairCamera({ one, onEnd: lostEyes });
    } catch (err) {
      console.warn('telep: the headset’s cameras did not start', err);
      failed(CAMERAS);
      say(whyNoPair(err));
      return false;
    }
    mm = pair.mm;
    usePicture(pair.track);
    small = window.setInterval(() => pair && document.visibilityState === 'visible' && pointed === null && pair.show($('small').getContext('2d')), SMALL_MS);
    return true;
  }
  function closeEyes() {
    clearInterval(small);
    pair?.close();
    pair = null;
    for (const track of picture?.getTracks() ?? []) track.stop();
    picture = null;
    $('gave').textContent = '';
  }
  /** The browser took the cameras away for good. The voice stays. @param {unknown} err */
  function lostEyes(err) {
    if (!pair) return;
    if (!sound) return void stop(whyNoPair(err));
    eyes.checked = false; // for now: ticked again, they are asked for again
    leaveOut('picture');
    closeEyes();
    drawStart();
    draw();
    say(whyNoPair(err));
  }

  /** Starts what is ticked. */
  async function startPair() {
    const { picture: sees, sound: speaking } = ticked();
    if (!sees && !speaking) return;
    drawStart(true);
    let silent = '';
    if (speaking) {
      try {
        sound = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
      } catch {
        microphone.checked = false;
        silent = SILENT;
      }
    }
    if (sees ? !(await openEyes()) : !sound) {
      // The cameras are what it's for, and the page has said what to do about them.
      for (const track of sound?.getTracks() ?? []) track.stop();
      sound = null;
      if (!sees) {
        failed('microphone');
        say(NO_MICROPHONE);
      }
      return drawStart();
    }
    if (one && !watching().length) { // they have thought better of it meanwhile
      closeEyes();
      drawStart();
      return draw();
    }
    letSpeak();
    join();
    drawStart();
    draw(silent);
    keepAwake();
  }

  /** The cameras were ticked, or no longer, while something is being sent. The voice goes on by itself. */
  async function changeEyes() {
    if (!link) return drawStart();
    if (eyes.checked) {
      drawStart(true);
      const opened = await openEyes();
      if (!opened) eyes.checked = false; // as above
      else if (!link || !eyes.checked) closeEyes(); // thought better of it meanwhile
      else for (const v of watching()) send(v, 'picture');
      drawStart();
      answerAll();
      if (!opened) return drawViewers(); // the page says why
    } else {
      leaveOut('picture');
      closeEyes();
      drawStart();
      answerAll();
    }
    draw();
  }

  /** From the menu in VR: one of the two, by itself, also when nothing was started yet. @param {any} tick */
  function press(tick) {
    if (starting) return;
    if (link) return tick.click();
    // The other one shows there as off, and stays so. That was no choice, so it isn't kept.
    for (const it of [eyes, microphone]) it.checked = it === tick;
    keepChoice(store('localStorage'), tick.id, true);
    startPair();
  }

  /** @param {boolean} [inDepth]  straight in 3D, without the ordinary camera */
  async function start(inDepth = false) {
    if (shared) return startPair();
    drawStart(true);
    say(inDepth ? 'Starting 3D…' : 'Starting the camera…');
    // An iPad tells how it's held only when asked at a tap, and this is one.
    /** @type {any} */ (window.DeviceOrientationEvent)?.requestPermission?.().catch(() => {});
    const video = wanted();
    const { mediaDevices } = navigator;
    /** @type {MediaStreamTrack[]} */
    let tracks = [];
    let silent = '';
    if (inDepth) {
      // The microphone first: once AR has the screen, the browser may have nowhere to ask about it.
      if ($('microphone').checked) {
        try {
          tracks = (await mediaDevices.getUserMedia({ audio: VOICE })).getTracks();
        } catch {
          $('microphone').checked = false;
          silent = SILENT;
        }
      }
      const { opened, why } = await openDepth();
      if (!opened) {
        // The ordinary camera is worth having all the same.
        for (const track of tracks) track.stop();
        await start();
        if (link) drawDeep(why);
        return;
      }
      deep = opened;
      drawDeep();
      tracks.push(deep.track);
    } else {
      try {
        try {
          tracks = (await mediaDevices.getUserMedia({ video, audio: $('microphone').checked ? VOICE : false })).getTracks();
        } catch (err) {
          if (!$('microphone').checked) throw err;
          // Perhaps only the microphone is missing or refused: the picture is worth having alone.
          tracks = (await mediaDevices.getUserMedia({ video })).getTracks();
          $('microphone').checked = false;
          silent = SILENT;
        }
      } catch (err) {
        say(whyNoCamera(err));
        drawStart();
        return;
      }
    }
    const of = (kind) => tracks.filter((track) => track.kind === kind);
    usePicture(of('video')[0]);
    sound = of('audio').length ? new MediaStream(of('audio')) : null;
    letSpeak();
    if (!inDepth) {
      await listCameras();
      await findLens();
    }
    join();
    addEventListener('deviceorientation', onTurn);
    drawStart();
    draw(silent);
    keepAwake();
    if (inDepth && !deep) changeCamera(); // left again meanwhile
  }

  /** @param {string} [why] */
  async function stop(why = 'The camera is off.') {
    clearInterval(timer);
    removeEventListener('deviceorientation', onTurn);
    if (!shared) pointed = null;
    for (const v of viewers.values()) {
      takeBack(v);
      hush(v);
    }
    if (!shared) viewers.clear();
    const left = link;
    link = null;
    theirs?.clear();
    deep?.close();
    deep = null;
    $('camera').classList.remove('deep');
    drawDeep();
    closeEyes();
    for (const track of sound?.getTracks() ?? []) track.stop();
    sound = null;
    $('preview').srcObject = null;
    $('lens').hidden = true;
    drawStart();
    drawViewers();
    say(why);
    if (shared) answerAll();
    wakeLock?.release().catch(() => {});
    wakeLock = null;
    if (!shared) await left?.leave();
  }

  /** Puts another track in the place of the one being sent. @param {MediaStreamTrack} track */
  async function exchange(track) {
    const old = picture.getVideoTracks()[0];
    // Here first, so that a device allowed just now gets this track and not the old one.
    usePicture(track);
    for (const v of watching()) {
      for (const stream of v.sent.values()) {
        if (!stream.getTracks().includes(old)) continue;
        stream.removeTrack(old);
        stream.addTrack(track);
      }
    }
    await link.replace(old, track, watching().filter((v) => v.sent.has('picture')).map((v) => v.id));
  }

  /** The ordinary camera, as chosen. AR may still be letting go of it. @returns {Promise<MediaStreamTrack>} */
  async function openCamera(tries = 5) {
    try {
      return (await navigator.mediaDevices.getUserMedia({ video: wanted() })).getVideoTracks()[0];
    } catch (err) {
      if (tries <= 1 || !['NotReadableError', 'AbortError'].includes(err.name)) throw err;
      await wait(FREED_MS);
      return openCamera(tries - 1);
    }
  }

  // One change at a time: a tablet opens one camera at once, so the old one closes first.
  let changing = Promise.resolve();
  let changes = 0; // under way
  const change = (to) => {
    changes++;
    return (changing = changing.then(() => (picture && link ? to() : undefined)).catch((err) => say(whyNoCamera(err))).finally(() => changes--));
  };

  async function toCamera() {
    picture.getVideoTracks()[0].stop();
    if (deep) {
      const closed = deep.close();
      deep = null;
      drawDeep();
      answerAll();
      await closed;
    }
    const mine = link;
    await onScreen(); // another app in front ends AR
    if (link !== mine) return; // stopped meanwhile
    say('Changing the camera…');
    try {
      const track = await openCamera();
      if (link !== mine) return track.stop(); // stopped meanwhile
      await exchange(track);
      if (!$('camera-list').value) await listCameras(); // started in 3D, it knew none
      await findLens();
      draw();
    } catch (err) {
      say(whyNoCamera(err));
    }
    answerAll();
  }
  const changeCamera = () => change(toCamera);

  // --- in 3D

  /** Opens the camera in 3D, or says why not. The browser lets a tap do that, and remembers it for some seconds. */
  async function openDepth() {
    knows = { placed: false, deep: false, measures: true };
    try {
      const opened = await openDepthCamera({
        over: $('camera'),
        onTaken: tellDepth,
        onKnows: (now) => {
          knows = now;
          drawDeep();
          answerAll();
        },
        onEnd: (err) => {
          if (!deep) return; // left before it was in use, as is seen below
          deep = null;
          drawDeep(err ? whyNoDepth(err) : FLAT_AGAIN);
          answerAll();
          changeCamera();
        },
      });
      return opened.track.readyState === 'live' ? { opened, why: '' } : { opened: null, why: FLAT_AGAIN };
    } catch (err) {
      console.warn('telep: 3D did not start', err);
      return { opened: null, why: whyNoDepth(err) };
    }
  }

  async function toDepth() {
    if (deep) return;
    picture.getVideoTracks()[0].stop();
    say('Starting 3D…');
    $('depth-says').textContent = '';
    await wait(FREED_MS);
    const mine = link;
    const { opened, why } = await openDepth();
    if (link !== mine) return opened?.close(); // stopped meanwhile
    if (!opened) {
      await toCamera();
      return drawDeep(why);
    }
    deep = opened;
    drawDeep();
    answerAll(); // before the first picture of it
    await exchange(deep.track);
    draw();
  }

  /** What goes with a picture in 3D, to everyone watching. @param {import('./depth.js').Taken} taken */
  async function tellDepth(taken) {
    if (!deep) return;
    // Its own lens, as AR has measured it. The angle across the longer side is the wider one.
    const its = Math.round(lensOf(Math.min(taken.lens[0], taken.lens[1])) * 10) / 10;
    if (its !== mm) {
      mm = its;
      answerAll();
    }
    if (!seeing().length) return;
    // A device with a slow network gets fewer depths, and always the place.
    const late = seeing().some((v) => v.owed >= OWED);
    const message = await pack(late ? { ...taken, grid: null } : taken);
    for (const v of seeing()) {
      v.owed++;
      link.depth.send(message, v.id).finally(() => v.owed--);
    }
  }

  /** What can be tapped to start and stop. @param {boolean} [busy] */
  function drawStart(busy = false) {
    for (const id of ['camera-toggle', 'depth-start']) $(id).disabled = busy;
    $('camera-toggle').textContent = one ? `${link ? 'Stop' : 'Start'} my ${CAMERAS}` : link ? 'Stop camera' : 'Start camera';
    if (pairs) {
      $('camera-toggle').textContent = startSays(ticked(), !!link);
      $('camera-toggle').disabled = busy || !(eyes.checked || microphone.checked);
      eyes.disabled = microphone.disabled = busy;
    }
    starting = busy;
    $('camera').classList.toggle('live', !!link);
    $('depth-start').hidden = !!link || !hasDepth || !!shared;
    $('depth').hidden = !link || !hasDepth || !!shared;
    $('small').hidden = !pair;
    mine.changed();
  }

  function drawDeep(why = '') {
    $('depth-toggle').textContent = deep ? 'Back to the flat picture' : 'Send it in 3D';
    for (const id of ['camera-list', 'picture']) $(id).disabled = !!deep;
    if (deep) $('lens').hidden = true;
    $('depth-says').textContent =
      why ||
      (!deep ? 'It uses the main camera, which sees less than the ultrawide. Best while this device moves a little: that is how it measures how far things are.'
      : !knows.placed ? 'Move this device slowly about, so that it finds its place.'
      : !knows.measures ? 'This browser doesn’t say how far things are, so the picture stays flat.'
      : !knows.deep ? 'It’s flat just now. Move this device a little from side to side: that is how it measures how far things are.'
      : 'It is sent in 3D.');
  }

  /** The microphone was ticked, or no longer. Off, it stays the page's, but nothing of it is sent, not even silence. */
  async function changeMicrophone() {
    if (link && microphone.checked && !sound && !asksToHear) {
      asksToHear = true; // once: what is ticked by the time it's answered counts
      const its = link;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
        if (link !== its || sound) stream.getTracks().forEach((t) => t.stop()); // stopped meanwhile
        else sound = stream;
      } catch {
        microphone.checked = false;
        failed('microphone');
        if (pairs) drawStart(starting);
        return say(NO_MICROPHONE);
      } finally {
        asksToHear = false;
      }
    }
    letSpeak();
    if (pairs) drawStart(starting);
    if (!link) return;
    flowAll();
    answerAll();
    draw();
  }

  // --- who is watching

  function join() {
    if (shared) {
      link = shared;
      for (const v of watching()) give(v);
      answerAll();
    } else {
      const own = connect({ code, page: 'camera' });
      link = own;
      showLog(own.session, $('camera-log'));
      // Leaving takes a moment, in which a device may still ask. Noted then, it would be taken for
      // served when the camera is started again.
      listen(own, () => link !== own);
    }
    timer = window.setInterval(everySecond, 1000);
  }

  /** Who asks, who has seen enough or leaves, and whose voice comes. @param {ReturnType<typeof connect>} by @param {() => boolean} over */
  function listen(by, over) {
    by.watch.on((data, peer) => {
      const { key, eyes: hasEyes, done, state } = /** @type {any} */ (data ?? {});
      if (over()) return;
      if (state) theirs?.told(peer.peerId, data);
      if (!isKey(key)) return;
      let v = viewers.get(peer.peerId);
      if (done) {
        if (!v) return;
        takeBack(v);
        return leaves(v);
      }
      const wants = wantedBy(data);
      if (!v) {
        // Of a headset that watches a tablet, the wearer is asked every time: until then the camera is off.
        v = { id: peer.peerId, name: peer.name ?? 'A device', key, state: !one && allowed.has(key) ? 'allowed' : 'asking', meter: createMeter('sending'), numbers: null, wants, sent: new Map(), voice: null, owed: 0, eyes: !!hasEyes };
        viewers.set(v.id, v);
        if (v.state === 'allowed') give(v);
        draw();
      } else if (KINDS.some((kind) => wants[kind] !== v.wants[kind])) {
        v.wants = wants;
        if (v.state === 'allowed') {
          if (wants.picture) tellTurn([v]);
          flow(v);
        }
        draw();
      }
      answer(v);
    });
    if (pairs)
      by.point.on((data, peer) => {
        const v = viewers.get(peer.peerId);
        const mark = readPoint(data);
        if (mark && pair && v?.state === 'allowed' && v.wants.picture) mine.marked(v.id, mark);
      });
    by.session.on('leave', (peer) => {
      const v = viewers.get(peer.peerId);
      if (over() || !v) return;
      v.sent = new Map();
      theirs?.gone(v.id, true);
      leaves(v);
    });
    by.onStream((stream, peerId, kind) => {
      const v = viewers.get(peerId);
      if (over() || v?.state !== 'allowed') return;
      if (kind === 'picture') theirs?.came(peerId, stream);
      if (kind !== 'voice') return;
      hush(v);
      v.voice = new Audio();
      v.voice.srcObject = stream;
      v.voice.muted = !hear.checked;
      v.voice.play().catch(() => say('Tap the page to hear the headset.'));
    });
  }

  /** @param {Viewer} v */
  function leaves(v) {
    hush(v);
    mine.marked(v.id, null);
    viewers.delete(v.id);
    enough();
    draw();
  }
  /** The camera of a headset that watches is on only while someone sees through it. */
  function enough() {
    if (one && link && !watching().length) stop(OFF);
  }

  /** The picture and the sound, as far as it wants them, to a device allowed. @param {Viewer} v */
  async function give(v) {
    const sent = (v.sent = new Map());
    if (v.eyes) theirs?.watches(v.id);
    if (v.wants.picture) tellTurn([v]);
    await send(v, 'picture', sent);
    await send(v, 'sound', sent);
  }

  /**
   * Sends one of them, unless it was sent or isn't wanted. Each time as a stream of its own, since Trystero takes one
   * it has carried before for the one already there: stopped and allowed again at once, a device would get nothing.
   * @param {Viewer} v @param {'picture'|'sound'} kind @param {Viewer['sent']} [sent]
   */
  async function send(v, kind, sent = v.sent) {
    const from = kind === 'picture' ? picture : sound;
    if (!from || !link || v.state !== 'allowed' || !v.wants[kind] || v.sent !== sent || sent.has(kind)) return;
    if (kind === 'sound' && !speaks()) return; // it's sent once there is something to hear
    const stream = new MediaStream(from.getTracks());
    sent.set(kind, stream);
    try {
      await link.send(stream, v.id, kind);
    } catch (err) {
      console.warn('telep: the device left while this was being sent', err);
    }
    if (v.sent !== sent || sent.get(kind) !== stream) link?.unsend(stream, v.id); // taken back while it was on its way
  }

  /** Stops sending to a device: one of the two, or all. @param {Viewer} v @param {'picture'|'sound'} [only] */
  function takeBack(v, only) {
    for (const [kind, stream] of v.sent) {
      if (only && kind !== only) continue;
      link?.unsend(stream, v.id);
      v.sent.delete(kind);
    }
    if (!only) v.sent = new Map();
  }
  /** Stops sending one of the two to anyone. @param {'picture'|'sound'} kind */
  const leaveOut = (kind) => viewers.forEach((v) => takeBack(v, kind));

  /**
   * Lets a device have what it wants and what is on here, and holds back the rest. What it hasn't had yet is sent only
   * now. Held back, a stream stays agreed on, but nothing of it is coded or sent.
   * @param {Viewer} v
   */
  async function flow(v) {
    for (const kind of KINDS) send(v, kind);
    const track = picture?.getVideoTracks()[0];
    const codecs = $('codec').value ? [$('codec').value] : pair ? PAIR_CODECS : [];
    try {
      for (const sender of link?.connection(v.id)?.getSenders() ?? []) {
        if (!sender.track) continue;
        if (sender.track === track) await tune(sender, v.wants.picture, Number($('rate').value), codecs);
        else if (sound?.getTracks().includes(sender.track)) await hold(sender, v.wants.sound && speaks());
      }
    } catch (err) {
      console.warn('telep: a stream could not be changed', err); // it's tried again within a second
    }
  }
  const flowAll = () => watching().forEach(flow);

  /** `on`, `sound`: the camera is on, the microphone is. `pair`: the picture is one for each eye, side by side. `points`: false while a headset doesn't know which way it does. `room`: its wearer sees their own. @param {Viewer} v */
  const answer = (v) =>
    (link ?? shared)?.watch.send({ state: v.state, mm, front, on: picture?.getVideoTracks()[0]?.readyState === 'live', sound: speaks(), deep: !!deep, placed: knows.placed, ...(shared && { pair: !one, points: pointed !== null, room: ownRoom }) }, v.id);
  const answerAll = () => viewers.forEach(answer);

  /** Yes is remembered; no takes that back, so a device sent away has to ask again.
   * @param {Viewer} v @param {boolean} yes */
  function decide(v, yes) {
    if (yes && v.state !== 'allowed') {
      if (!one) allowed.add(v.key);
      v.state = 'allowed';
      give(v);
      if (one && !link && !starting) start(); // and it gets the picture then
    } else if (!yes) {
      takeBack(v);
      allowed.remove(v.key);
      hush(v);
      mine.marked(v.id, null);
      v.state = 'refused';
      theirs?.gone(v.id);
      enough();
    }
    answer(v);
    draw();
  }

  /** Stops playing a device's voice. @param {Viewer} v */
  function hush(v) {
    if (!v.voice) return;
    v.voice.pause();
    v.voice.srcObject = null;
    v.voice = null;
  }

  // --- the page

  function draw(more = '') {
    const n = watching().length;
    if (shared) {
      const asks = asking();
      if (one) {
        $('camera').hidden = !viewers.size;
        $('camera-toggle').hidden = !n;
      }
      if (asks) say(`${asks.name} ${STATES.asking}.` + more);
      else if (one) !starting && !trouble && say(link ? `Your camera is on, and ${watching().map((v) => v.name).join(' and ')} can see what you see.` : OFF);
      else if (link) {
        const some = (kind) => watching().some((v) => v.wants[kind]);
        say(sendingSays({ picture: !!pair, sound: speaks() }, n ? { picture: some('picture'), sound: some('sound') } : null) + more);
      } else if (!starting && !trouble) say(OFF);
      drawViewers();
      mine.changed();
      return;
    }
    if (!link) return;
    if ([...viewers.values()].some((v) => v.state === 'asking')) say('A device wants to watch.' + more);
    else if (n) say(`${n === 1 ? '1 device is' : `${n} devices are`} watching.` + more);
    else say('Ready. On the headset, open this page, enter the code and choose “This is the headset”.' + more);
    drawViewers();
  }

  const STATES =
    pairs ? { asking: 'wants to see what you see, and to hear you', allowed: 'may see what you see, and hear you', refused: 'was turned down' }
    : one ? { asking: 'wants to see what you see', allowed: 'may see what you see', refused: 'was turned down' }
    : { asking: 'wants to watch', allowed: 'is watching', refused: 'was turned down' };
  const asking = () => [...viewers.values()].find((v) => v.state === 'asking') ?? null;
  /** Of the picture, while it is sent. @param {Viewer} v */
  const numbersOf = (v) => (picture && v.wants.picture ? describeSending(v.numbers) : '');
  function drawViewers() {
    // Whoever is waiting for an answer comes first.
    const rows = [...viewers.values()].sort((a, b) => Number(b.state === 'asking') - Number(a.state === 'asking'));
    $('viewers').replaceChildren(
      ...rows.map((v) => {
        const row = document.createElement('li');
        const words = document.createElement('p');
        words.textContent = `${v.name} ${STATES[v.state]}`;
        const button = (text, yes) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.textContent = text;
          b.className = yes ? 'main' : '';
          b.onclick = () => decide(v, yes);
          return b;
        };
        const buttons = document.createElement('div');
        buttons.className = 'row';
        if (v.state !== 'allowed') buttons.append(button('Allow', true));
        if (v.state !== 'refused') buttons.append(button(v.state === 'asking' ? 'Turn down' : 'Stop sending', false));
        const off = document.createElement('p');
        off.className = 'muted';
        off.textContent = v.state === 'allowed' ? turnedOff(v.wants, pairs ? 'your' : 'the') : '';
        const numbers = document.createElement('pre');
        numbers.dataset.id = v.id;
        numbers.textContent = numbersOf(v);
        row.append(words, off, buttons, numbers);
        return row;
      }),
    );
    $('allowed').hidden = !allowed.count || one;
    $('allowed-count').textContent = allowed.count === 1 ? '1 device may watch without asking.' : `${allowed.count} devices may watch without asking.`;
  }

  async function everySecond() {
    // Browsers tell only of changes: said again, for the headset to keep the two clocks together.
    tellTurn();
    if (deep || pair) $('gave').textContent = (deep ?? pair).describe();
    for (const v of watching()) {
      const pc = link?.connection(v.id);
      if (!pc) continue;
      await flow(v);
      try {
        v.numbers = v.meter((await pc.getStats()).values());
      } catch (err) {
        console.warn('telep: the numbers could not be read', err);
      }
      for (const pre of $('viewers').querySelectorAll('pre')) if (pre.dataset.id === v.id) pre.textContent = numbersOf(v);
    }
  }

  // Chrome turns the camera off when the screen goes dark, so keep it lit.
  async function keepAwake() {
    if (!link || document.visibilityState !== 'visible') return;
    try {
      wakeLock = await navigator.wakeLock?.request('screen');
    } catch {
      // Low battery, or not allowed: the tablet's own screen time-out applies.
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (!link) return;
    if (document.visibilityState === 'visible') {
      keepAwake();
      draw();
      // Back without a camera: AR ends a moment before the page is off the screen, and the ordinary camera,
      // asked for in between, is refused.
      if (!shared && !changes && picture?.getVideoTracks()[0]?.readyState !== 'live') changeCamera();
    } else if (!shared) say('The camera pauses while this page isn’t on the screen.');
  });

  $('camera-toggle').onclick = () => (link ? stop(OFF) : start());
  $('depth-start').onclick = () => start(true);
  $('camera-list').onchange = changeCamera;
  $('picture').onchange = changeCamera;
  $('depth-toggle').onclick = () => change(deep ? toCamera : toDepth);
  if (pairs)
    for (const [tick, change] of [[eyes, changeEyes], [microphone, changeMicrophone]])
      tick.onchange = () => {
        keepChoice(store('localStorage'), tick.id, tick.checked);
        change();
      };
  else if (!one) $('microphone').onchange = changeMicrophone;
  hear.addEventListener('change', () => viewers.forEach((v) => v.voice && (v.voice.muted = !hear.checked)));
  // Changed by hand, it's kept for this camera. The field is left as it is: someone is typing in it.
  $('lens-mm').oninput = () => {
    const entered = readLens($('lens-mm').value);
    const label = picture?.getVideoTracks()[0]?.label;
    if (!entered || label === undefined) return;
    keepLens(store('localStorage'), label, entered);
    useLens({ mm: entered, from: 'you' });
  };
  $('lens-auto').onclick = () => {
    keepLens(store('localStorage'), picture?.getVideoTracks()[0]?.label ?? '', null);
    findLens();
  };
  $('forget').onclick = () => {
    allowed.forget();
    drawViewers();
  };
  addEventListener('pagehide', () => link && stop());
  const CAMERAS = one ? 'camera' : 'cameras';
  const OFF = one ? 'Your camera is off.' : shared ? 'Your cameras and your microphone are off.' : 'The camera is off.';
  let starting = false;
  let trouble = '';
  let forgets = 0; // the timer for that
  let asksToHear = false;
  let ownRoom = false;
  /** @type {Mine} */
  const mine = {
    pairs: !one,
    get wanted() {
      return !one || watching().length > 0;
    },
    get trouble() {
      return trouble;
    },
    get on() {
      return !!link && !!pair;
    },
    get busy() {
      return starting && ticked().picture;
    },
    flip: () => (one ? $('camera-toggle').click() : press(eyes)),
    get microphone() {
      return !!link && speaks();
    },
    flipMicrophone: () => press(microphone),
    get asking() {
      return asking();
    },
    decide: (id, yes) => viewers.has(id) && decide(viewers.get(id), yes),
    faces,
    get pose() {
      return pair?.pose ?? USUAL_POSE;
    },
    get ownRoom() {
      return ownRoom;
    },
    set ownRoom(yes) {
      if (yes === ownRoom) return;
      ownRoom = yes;
      answerAll();
    },
    marked: () => {},
    changed: () => {},
  };
  say(OFF);
  drawViewers();
  drawDeep();
  if (shared) {
    // Someone may ask before the cameras are on, and be answered.
    listen(shared, () => false);
    drawStart();
  } else
    seesDepth().then((can) => {
      hasDepth = can;
      drawStart($('camera-toggle').disabled);
    });

  // For tools/e2e.mjs.
  if (globalThis.telepTest) {
    if (shared) Object.assign(globalThis.telepTest, { mine });
    Object.defineProperties(globalThis.telepTest, { viewers: { value: viewers }, sound: { get: () => sound }, ...(shared ? { pair: { get: () => pair } } : { link: { get: () => link }, deep: { get: () => deep } }) });
  }
  return mine;
}

/** The codecs each sender was refused. @type {WeakMap<RTCRtpSender, string[]>} */
const refused = new WeakMap();

/**
 * Sets the most a sender may use and its codec, where they aren't already what's wanted. The codec
 * must be one both browsers agreed on, so this waits (is called again) until they have.
 *
 * When the network is short, the picture keeps its size and comes less often. Chrome's own way is a
 * smaller picture, which had not grown back 9 s after the network had; kept, it was back in 2 s.
 *
 * A browser may refuse a codec it had agreed on, as its chip can't code it, or not once more just now. With it the rest
 * would be refused as well, and a picture turned off would go on being sent. So that sender does without this codec.
 * @param {RTCRtpSender} sender
 * @param {boolean} on  whether anything is sent at all
 * @param {number} mbps
 * @param {string[]} codecNames  the first of them that both have; none for the browser's choice
 * @returns {Promise<void>}
 */
async function tune(sender, on, mbps, codecNames) {
  const parameters = sender.getParameters();
  const encoding = /** @type {any} */ (parameters.encodings?.[0]);
  if (!encoding || !parameters.codecs?.length) return;
  const mime = (c) => c?.mimeType.toLowerCase() ?? '';
  const without = refused.get(sender) ?? [];
  const codec = codecNames.map((name) => parameters.codecs.find((c) => mime(c) === `video/${name}`.toLowerCase())).find((c) => c && !without.includes(mime(c)));
  if (encoding.maxBitrate === mbps * 1e6 && mime(encoding.codec) === mime(codec) && (encoding.active ?? true) === on) return;
  encoding.maxBitrate = mbps * 1e6;
  encoding.active = on;
  /** @type {any} */ (parameters).degradationPreference = 'maintain-resolution';
  if (codec) encoding.codec = codec;
  else delete encoding.codec;
  try {
    await sender.setParameters(parameters);
  } catch (err) {
    if (!codec || /** @type {any} */ (err).name !== 'InvalidModificationError') throw err;
    console.warn(`telep: the browser won't send ${codec.mimeType} here`, err);
    refused.set(sender, [...without, mime(codec)]);
    await tune(sender, on, mbps, codecNames);
  }
}

/** Lets a sound go on, or holds it back. @param {RTCRtpSender} sender @param {boolean} on */
async function hold(sender, on) {
  const parameters = sender.getParameters();
  const encoding = parameters.encodings?.[0];
  if (!encoding || (encoding.active ?? true) === on) return;
  encoding.active = on;
  await sender.setParameters(parameters);
}
