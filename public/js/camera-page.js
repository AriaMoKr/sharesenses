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
import { createAllowed, isKey } from './allowed.js';
import { cameraName, DEFAULT_RATE, PICTURES, pictureFor, RATES, videoConstraints, VOICE, whyNoCamera } from './cameras.js';
import { openDepthCamera, seesDepth, whyNoDepth } from './depth-camera.js';
import { pack } from './depth.js';
import { deviceModel, keepLens, lensFor } from './lens.js';
import { connect, showLog, store } from './link.js';
import { createMeter, describeSending } from './numbers.js';
import { DEFAULT_MM, lensOf, readLens } from './optics.js';
import { openPairCamera, whyNoPair } from './pair-camera.js';
import { createTheirView } from './their-view.js';
import { LOOKS_DOWN } from './pair.js';
import { lookingOut, packTurn, pointing } from './turns.js';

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
const FLAT_AGAIN = 'It’s flat again: 3D ends when you leave it, or this page leaves the screen. Tap to start it again.';
/** A camera let go is free after a moment. */
const FREED_MS = 400;
/** More depths than this on their way to a device, and it gets none until some have arrived. */
const OWED = 4;
/** For a pair, unless someone chose: a headset's chip codes these, and its processor would have to do the browser's own choice. */
const PAIR_CODECS = ['H265', 'H264'];
/** How often a headset shows its wearer what it sends, on the page. */
const SMALL_MS = 200;
/** So long it's told in VR that the camera didn't start. */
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
 * @property {MediaStream[]} sent  what it is being sent; another array each time it's allowed or sent away
 * @property {HTMLAudioElement|null} voice
 * @property {number} owed  messages with depth on their way to it
 * @property {boolean} eyes  whether it is a headset with a camera of its own, to see through
 */

/**
 * What the headset's page needs of its own cameras, for the menu in VR.
 * @typedef {object} Mine
 * @property {boolean} pairs  it's one of two headsets that see and hear each other, and not one that watches a tablet
 * @property {boolean} wanted  there is someone who may see through them
 * @property {boolean} trouble  they have just failed to start
 * @property {boolean} on  they are sent to whoever is allowed
 * @property {boolean} busy  starting
 * @property {() => void} flip  starts or stops them
 * @property {boolean} microphone
 * @property {() => void} flipMicrophone
 * @property {{ id: string, name: string }|null} asking  who waits for an answer
 * @property {(id: string, yes: boolean) => void} decide
 * @property {(facing: number[]|null, t?: number) => void} faces  which way the wearer faces, and when (ms, by this page); null once that isn't known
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

  // The choices.
  $('camera-code').textContent = code;
  $('picture').append(...PICTURES.map((p) => option(p.id, p.name)));
  $('rate').append(...RATES.map((r) => option(r, `up to ${r} Mbit/s`)));
  $('rate').value = DEFAULT_RATE;
  const codecs = new Set((RTCRtpSender.getCapabilities('video')?.codecs ?? []).map((c) => c.mimeType.replace(/^video\//i, '')));
  for (const extra of ['rtx', 'red', 'ulpfec', 'flexfec-03']) codecs.delete(extra);
  $('codec').append(option('', 'the browser’s choice'), ...[...codecs].map((c) => option(c, c)));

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
  function tellTurn(to = watching()) {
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
    pointed = facing && lookingOut(facing, LOOKS_DOWN);
    if (known !== !!pointed) answerAll();
    if (!pointed || !pair || one) return; // on a tablet its picture hangs nowhere
    const reading = packTurn(t, pointed);
    for (const v of watching()) shared.turn.send(reading, v.id);
  }

  /** A headset's two front cameras, and its microphone; or only the left one. */
  async function startPair() {
    drawStart(true);
    say(`Starting your ${CAMERAS}…`);
    /** @type {MediaStream|null} */
    let heard = null;
    let silent = '';
    if ($('microphone').checked && !one) {
      try {
        heard = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
      } catch {
        $('microphone').checked = false;
        silent = SILENT;
      }
    }
    try {
      pair = await openPairCamera({ one, onEnd: (err) => pair && stop(whyNoPair(err)) });
    } catch (err) {
      console.warn('telep: the headset’s cameras did not start', err);
      for (const track of heard?.getTracks() ?? []) track.stop();
      trouble = true;
      setTimeout(() => (trouble = false), TROUBLE_MS);
      say(whyNoPair(err));
      drawStart();
      return;
    }
    if (one && !watching().length) { // they have thought better of it meanwhile
      pair.close();
      pair = null;
      drawStart();
      return draw();
    }
    mm = pair.mm;
    usePicture(pair.track);
    sound = heard;
    join();
    small = window.setInterval(() => pair && document.visibilityState === 'visible' && pointed === null && pair.show($('small').getContext('2d')), SMALL_MS);
    drawStart();
    draw(silent);
    keepAwake();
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
    clearInterval(small);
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
    pair?.close();
    pair = null;
    $('camera').classList.remove('deep');
    drawDeep();
    for (const s of [picture, sound]) for (const track of s?.getTracks() ?? []) track.stop();
    picture = sound = null;
    $('preview').srcObject = null;
    $('gave').textContent = '';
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
      for (const stream of v.sent) {
        if (!stream.getTracks().includes(old)) continue;
        stream.removeTrack(old);
        stream.addTrack(track);
      }
    }
    await link.replace(old, track, watching().map((v) => v.id));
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
    if (!watching().length) return;
    // A device with a slow network gets fewer depths, and always the place.
    const late = watching().some((v) => v.owed >= OWED);
    const message = await pack(late ? { ...taken, grid: null } : taken);
    for (const v of watching()) {
      v.owed++;
      link.depth.send(message, v.id).finally(() => v.owed--);
    }
  }

  /** What can be tapped to start and stop. @param {boolean} [busy] */
  function drawStart(busy = false) {
    for (const id of ['camera-toggle', 'depth-start']) $(id).disabled = busy;
    $('camera-toggle').textContent = shared ? `${link ? 'Stop' : 'Start'} my ${CAMERAS}` : link ? 'Stop camera' : 'Start camera';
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

  async function changeMicrophone() {
    const on = $('microphone').checked;
    if (!link) return;
    if (sound) {
      for (const track of sound.getAudioTracks()) track.enabled = on;
    } else if (on) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE });
        if (!link) return stream.getTracks().forEach((t) => t.stop());
        sound = stream;
        for (const v of watching()) send(v, 'sound');
      } catch {
        $('microphone').checked = false;
        say('The microphone didn’t start. Check that this page may use it.');
      }
    }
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
      const { key, eyes, done, state } = /** @type {any} */ (data ?? {});
      if (over()) return;
      if (state) theirs?.told(peer.peerId, data);
      if (!isKey(key)) return;
      let v = viewers.get(peer.peerId);
      if (done) {
        if (!v) return;
        takeBack(v);
        return leaves(v);
      }
      if (!v) {
        // Of a headset that watches a tablet, the wearer is asked every time: until then the camera is off.
        v = { id: peer.peerId, name: peer.name ?? 'A device', key, state: !one && allowed.has(key) ? 'allowed' : 'asking', meter: createMeter('sending'), numbers: null, sent: [], voice: null, owed: 0, eyes: !!eyes };
        viewers.set(v.id, v);
        if (v.state === 'allowed') give(v);
        draw();
      }
      answer(v);
    });
    by.session.on('leave', (peer) => {
      const v = viewers.get(peer.peerId);
      if (over() || !v) return;
      v.sent = [];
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
      v.voice.muted = !$('hear').checked;
      v.voice.play().catch(() => say('Tap the page to hear the headset.'));
    });
  }

  /** @param {Viewer} v */
  function leaves(v) {
    hush(v);
    viewers.delete(v.id);
    enough();
    draw();
  }
  /** The camera of a headset that watches is on only while someone sees through it. */
  function enough() {
    if (one && link && !watching().length) stop(OFF);
  }

  /** The picture and the sound, to a device allowed. @param {Viewer} v */
  async function give(v) {
    const sent = (v.sent = []);
    if (v.eyes) theirs?.watches(v.id);
    tellTurn([v]);
    await send(v, 'picture', sent);
    await send(v, 'sound', sent);
  }

  /**
   * Sends one of them. Each time as a stream of its own, since Trystero takes one it has carried
   * before for the one already there: stopped and allowed again at once, a device would get nothing.
   * @param {Viewer} v @param {'picture'|'sound'} kind @param {MediaStream[]} [sent]
   */
  async function send(v, kind, sent = v.sent) {
    const from = kind === 'picture' ? picture : sound;
    if (!from || !link || v.sent !== sent) return;
    const stream = new MediaStream(from.getTracks());
    sent.push(stream);
    try {
      await link.send(stream, v.id, kind);
    } catch (err) {
      console.warn('telep: the device left while this was being sent', err);
    }
    if (v.sent !== sent) link?.unsend(stream, v.id); // sent away while it was on its way
  }

  /** Stops sending to a device. @param {Viewer} v */
  function takeBack(v) {
    for (const stream of v.sent) link?.unsend(stream, v.id);
    v.sent = [];
  }

  /** `pair`: the picture is one for each eye, side by side. `points`: false while a headset doesn't know which way it does. @param {Viewer} v */
  const answer = (v) =>
    (link ?? shared)?.watch.send({ state: v.state, mm, front, on: picture?.getVideoTracks()[0]?.readyState === 'live', deep: !!deep, placed: knows.placed, ...(shared && { pair: !one, points: pointed !== null }) }, v.id);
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
      if (asks) say(`${asks.name} wants to see what you see.` + more);
      else if (one) !starting && !trouble && say(link ? `Your camera is on, and ${watching().map((v) => v.name).join(' and ')} can see what you see.` : OFF);
      else if (link) say((n ? 'Your cameras are on, and the other one sees what you see.' : 'Your cameras are on. On the other headset, open this page, enter the code and choose “Two headsets”.') + more);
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

  const STATES = shared ? { asking: 'wants to see what you see', allowed: 'may see what you see', refused: 'was turned down' } : { asking: 'wants to watch', allowed: 'is watching', refused: 'was turned down' };
  const asking = () => [...viewers.values()].find((v) => v.state === 'asking') ?? null;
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
        const numbers = document.createElement('pre');
        numbers.dataset.id = v.id;
        numbers.textContent = describeSending(v.numbers);
        row.append(words, buttons, numbers);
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
      try {
        const track = picture?.getVideoTracks()[0];
        const sender = pc.getSenders().find((s) => s.track && s.track === track);
        if (sender) await tune(sender, Number($('rate').value), $('codec').value ? [$('codec').value] : pair ? PAIR_CODECS : []);
        v.numbers = v.meter((await pc.getStats()).values());
      } catch (err) {
        console.warn('telep: the numbers could not be read', err);
      }
      for (const pre of $('viewers').querySelectorAll('pre')) if (pre.dataset.id === v.id) pre.textContent = describeSending(v.numbers);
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
  $('microphone').onchange = changeMicrophone;
  $('hear').onchange = () => viewers.forEach((v) => v.voice && (v.voice.muted = !$('hear').checked));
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
  const OFF = one ? 'Your camera is off.' : shared ? 'Your cameras are off.' : 'The camera is off.';
  let starting = false;
  let trouble = false;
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
      return !!link;
    },
    get busy() {
      return starting;
    },
    flip: () => $('camera-toggle').click(),
    get microphone() {
      return $('microphone').checked;
    },
    flipMicrophone: () => $('microphone').click(),
    get asking() {
      return asking();
    },
    decide: (id, yes) => viewers.has(id) && decide(viewers.get(id), yes),
    faces,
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

/**
 * Sets the most a sender may use and its codec, where they aren't already what's wanted. The codec
 * must be one both browsers agreed on, so this waits (is called again) until they have.
 *
 * When the network is short, the picture keeps its size and comes less often. Chrome's own way is a
 * smaller picture, which had not grown back 9 s after the network had; kept, it was back in 2 s.
 * @param {RTCRtpSender} sender
 * @param {number} mbps
 * @param {string[]} codecNames  the first of them that both have; none for the browser's choice
 */
async function tune(sender, mbps, codecNames) {
  const parameters = sender.getParameters();
  const encoding = /** @type {any} */ (parameters.encodings?.[0]);
  if (!encoding || !parameters.codecs?.length) return;
  const mime = (c) => c?.mimeType.toLowerCase() ?? '';
  const codec = codecNames.map((name) => parameters.codecs.find((c) => mime(c) === `video/${name}`.toLowerCase())).find((c) => c);
  if (encoding.maxBitrate === mbps * 1e6 && mime(encoding.codec) === mime(codec)) return;
  encoding.maxBitrate = mbps * 1e6;
  /** @type {any} */ (parameters).degradationPreference = 'maintain-resolution';
  if (codec) encoding.codec = codec;
  else delete encoding.codec;
  await sender.setParameters(parameters);
}
