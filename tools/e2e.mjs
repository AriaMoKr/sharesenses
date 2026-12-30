// Both devices in headless Chrome: a camera page and a headset page meet over a relay on this machine,
// the camera allows the headset, and the picture and sound go through. Chrome's made-up camera stands
// in for the tablet's, and iwer for the headset.
//   node tools/e2e.mjs [part…] [--shots <folder>]     (npm run e2e, or npm run e2e -- pin)
// Its parts run at the same time: devices (they meet, and what is allowed), vr (the screen), pin (the
// menu, pinning and bare hands), swing (the timing), deep (the scene in 3D, from made-up-ar.js's tablet),
// tablet (starting and stopping that), pair (two headsets that see through each other, with
// made-up-quest.js's cameras), ways (what goes each way between those, as each wants it), point (one points at things
// in the other's room), back (the tablet sees through the headset) and echo (a headset that sees through its own eyes,
// by partner.mjs's way). Each has a Chrome of its own, since pages in one share its made-up
// camera, and then get it in the size the first of them asked for. No more than four at once, or the
// computer can't keep up and the pictures come late.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launchChrome, Page, sleep } from 'common/tools/chrome.mjs';
import { serve } from 'common/tools/serve.mjs';
import { startRelay } from './relay.mjs';

const args = process.argv.slice(2);
const shotsAt = args.indexOf('--shots');
const shots = shotsAt >= 0 ? args.splice(shotsAt, 2)[1] : null;
if (shots) mkdirSync(shots, { recursive: true });

/** A part that takes longer than this hangs: it fails, and says after which check. */
const LIMIT_MS = 90_000;

const started = Date.now();
let failed = 0;
let passed = 0;

const [relay, server] = await Promise.all([startRelay(), serve('public')]);
const port = /** @type {any} */ (server.address()).port;
const SWITCHES = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--mute-audio',
  '--window-size=1280,800',
  // Two pages on one machine meet by its own addresses, not by names a network would have to answer.
  '--disable-features=WebRtcHideLocalIpsWithMdns',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
];

const iwer = readFileSync('node_modules/iwer/build/iwer.min.js', 'utf8');
/** What makes a page's browser a headset's, and a tablet's: a Tab S7, whose ultrawide (camera 2) Chrome starts with. */
const HEADSET = `;${iwer};if (location.protocol.startsWith('http')) { window.xr = new IWER.XRDevice(IWER.metaQuest3); window.xr.installRuntime({ forceInstall: true }); }`;
const TABLET = `window.lens = 2;
  Object.defineProperty(NavigatorUAData.prototype, 'getHighEntropyValues', { value: async () => ({ model: 'SM-T870' }) });
  Object.defineProperty(MediaStreamTrack.prototype, 'label', { get() { return this.kind === 'video' ? 'camera ' + window.lens + ', facing back' : 'microphone'; } });`;

/** And one whose browser has AR, in a room we know. */
const MADE_UP_AR = readFileSync('tools/made-up-ar.js', 'utf8');
/** And a headset whose browser has its cameras too. */
const MADE_UP_QUEST = readFileSync('tools/made-up-quest.js', 'utf8');
/** And a browser that agrees on a codec and then won't use it, as Chrome does now and then with H265: the first it's asked for. */
const REFUSES = `(() => {
  const set = RTCRtpSender.prototype.setParameters;
  let refused;
  RTCRtpSender.prototype.setParameters = function (it) {
    const wanted = it.encodings?.[0]?.codec?.mimeType;
    return wanted && wanted === (refused ??= wanted) ? Promise.reject(new DOMException('not in ' + wanted, 'InvalidModificationError')) : set.call(this, it);
  };
})();`;
/** And one that sends back what it gets, as partner.mjs does. */
const ECHO = readFileSync('tools/echo.js', 'utf8');

const says = (id, words) => `document.getElementById('${id}').textContent.includes(${JSON.stringify(words)})`;

/** What a part works with: its checks, and devices in a Chrome of its own. @param {string} part */
async function bench(part) {
  const chrome = await launchChrome({ args: SWITCHES });
  const browser = await Page.connect((await (await fetch(`${chrome.endpoint}/json/version`)).json()).webSocketDebuggerUrl);
  const problems = [];

  /** @param {string} what @param {boolean} ok @param {unknown} [got] */
  let last = 'the start';
  function check(what, ok, got) {
    last = what;
    if (ok) passed++;
    else failed++;
    const detail = ok || got === undefined ? '' : `  (${typeof got === 'string' ? got : JSON.stringify(got)})`;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${((Date.now() - started) / 1000).toFixed(1).padStart(5)} s  ${part.padEnd(8)}${what}${detail}`);
    return ok;
  }

  /**
   * A device: a page in a window of its own (a tab behind another stops drawing), whose Trystero uses
   * the relay here and no STUN server.
   * @param {string} name
   * @param {{ host?: string, before?: string, size?: { width: number, height: number } }} [o]  host:
   *   localhost and 127.0.0.1 keep separate storage, so a page on the other is a device the camera
   *   hasn't met
   */
  async function device(name, { host = '127.0.0.1', before = '', size } = {}) {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', newWindow: true, ...size });
    const page = await Page.connect(`${chrome.endpoint.replace('http', 'ws')}/devtools/page/${targetId}`);
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    page.on('Runtime.exceptionThrown', ({ exceptionDetails: d }) => problems.push(`${name}: ${d.exception?.description ?? d.text}`));
    page.on('Runtime.consoleAPICalled', ({ type, args: said }) => type === 'error' && problems.push(`${name}: ${said.map((a) => a.value ?? a.description).join(' ')}`));
    const config = { relayConfig: { urls: [relay.url], redundancy: 1 }, rtcConfig: { iceServers: [] } };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.telepTest = { config: ${JSON.stringify(config)} };${before}` });
    const $ = (expression) => page.evaluate(expression);
    return {
      name,
      page,
      $,
      text: (id) => $(`document.getElementById('${id}').textContent.trim()`),
      /** @param {string} query */
      open: (query) => page.goto(`http://${host}:${port}/${query}`, 300),
      /** A real click, which the browser counts as the user's. Where the page has just moved from under it, another. @param {string} selector */
      async click(selector) {
        for (let i = 0; i < 4; i++) {
          const at = await $(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; window.clicked = false; e.addEventListener('click', () => (window.clicked = true), { once: true, capture: true }); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
          if (!at) throw new Error(`${name}: nothing at ${selector}`);
          for (const type of ['mousePressed', 'mouseReleased']) await page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
          if ((await $('window.clicked').catch(() => undefined)) !== false) return; // it arrived, or led to another page
        }
      },
      /** @param {string} id @param {string|number} value */
      choose: (id, value) => $(`(() => { const e = document.getElementById('${id}'); e.value = ${JSON.stringify(String(value))}; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); return e.value; })()`),
      /** Waits until `expression` is true, or `ms` have gone. @param {string} expression @param {number} [ms] */
      async until(expression, ms = 12000) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          if (await $(`!!(${expression})`).catch(() => false)) return true;
          await sleep(100);
        }
        return false;
      },
      /** Waits for so many of its frames. */
      frames: (n = 4) => $(`new Promise((done) => { let n = ${n}; const next = () => (n-- ? requestAnimationFrame(next) : done()); next(); })`),
      /** @param {string} shot */
      async shoot(shot) {
        if (!shots) return;
        const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(shots, `${shot}.png`), Buffer.from(data, 'base64'));
      },
    };
  }

  /** A camera, and a headset that watches it, in VR. @param {string} room @param {{ before?: string, beforeViewer?: string, size?: { width: number, height: number } }} [o]  before: of the camera */
  async function inVR(room, { before = '', beforeViewer = '', size } = {}) {
    const [camera, viewer] = await Promise.all([device('camera', { before: TABLET + before, size }), device('headset', { before: `${HEADSET};${beforeViewer}`, size })]);
    await camera.open(`?as=camera&room=${room}`);
    await camera.until(says('camera-status', 'off'));
    await camera.$(`document.getElementById('camera-toggle').click()`);
    await viewer.open(`?as=viewer&room=${room}`);
    await camera.until(`document.querySelector('#viewers button.main')`);
    await camera.$(`document.querySelector('#viewers button.main').click()`);
    await viewer.until(`window.telepTest?.feed?.ready && !document.getElementById('enter-vr').disabled`);
    await viewer.$(`document.getElementById('enter-vr').click()`);
    check('a headset watches in VR', await viewer.until(`telepTest.renderer.xr.isPresenting`), await viewer.text('viewer-status'));
    return { camera, viewer, ...wearer(viewer) };
  }

  return { check, last: () => last, device, inVR, problems, browser, close: () => chrome.close() };
}

/**
 * A tablet with AR, and a headset that watches it. The tablet notes what its page asks the browser for, and
 * can be put away or refused the camera. What goes with the pictures can be held up on its way.
 */
const withAR = (inVR, room) =>
  inVR(room, {
    size: { width: 900, height: 640 },
    before: `${MADE_UP_AR};if (location.protocol.startsWith('http')) {
      window.away = window.refused = false;
      window.asked = [];
      Object.defineProperty(Document.prototype, 'visibilityState', { get: () => (away ? 'hidden' : 'visible') });
      const getCamera = MediaDevices.prototype.getUserMedia;
      MediaDevices.prototype.getUserMedia = function (what) {
        asked.push(Object.keys(what).filter((k) => what[k]).join('+'));
        return (away || refused) && what.video ? Promise.reject(new DOMException('not on the screen', 'NotAllowedError')) : getCamera.call(this, what);
      };
    }`,
    beforeViewer: `window.lateBy = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (...it) { if (lateBy) setTimeout(() => post.apply(this, it), lateBy); else post.apply(this, it); };`,
  });
const IN_3D = 'telepTest.relief.mesh.visible && telepTest.relief.seen?.deep';

/** What someone does who wears the headset. @param {Awaited<ReturnType<Awaited<ReturnType<typeof bench>>['device']>>} viewer */
function wearer(viewer) {
  /** @param {string} id  a button of the right controller @param {number} value */
  const set = async (id, value) => {
    await viewer.$(`xr.controllers.right.updateButtonValue('${id}', ${value})`);
    await viewer.frames();
  };
  return {
    set,
    /** Presses a button and lets it go, all in the page: held for longer, on a busy computer, the trigger would point. @param {string} id */
    async button(id) {
      await viewer.$(`new Promise((done) => { const press = (value) => xr.controllers.right.updateButtonValue('${id}', value); press(1); let n = 3; const next = () => (n-- ? requestAnimationFrame(next) : (press(0), done())); next(); })`);
      await viewer.frames();
    },
    /** @param {number} x @param {number} y */
    stick: (x, y) => viewer.$(`xr.controllers.right.updateAxes('thumbstick', ${x}, ${y})`),
    /** Turns the head, and puts it somewhere: radians to the left and up, and m. @param {number} yaw @param {number} [pitch] @param {number[]} [at] */
    async look(yaw, pitch = 0, at) {
      await viewer.$(`(() => { const e = telepTest.camera.clone(); e.rotation.set(${pitch}, ${yaw}, 0, 'YXZ'); xr.quaternion.set(...e.quaternion.toArray()); ${at ? `xr.position.set(${at});` : ''} })()`);
      await viewer.frames();
    },
    /** Holds a controller, or a hand, right of the head and lower, pointing at a place in the room. @param {string} place  an expression @param {string} [what] */
    async pointAt(place, what = 'xr.controllers.right') {
      await viewer.$(`(() => { const to = ${place}, held = ${what}, e = telepTest.camera.clone(); e.position.set(xr.position.x + 0.2, xr.position.y - 0.35, xr.position.z); e.up.set(0, 1, 0); e.lookAt(to.x, to.y, to.z); held.position.set(...e.position.toArray()); held.quaternion.set(...e.quaternion.toArray()); })()`);
      await viewer.frames();
    },
  };
}

/**
 * Where a colour's middle is for each eye of a headset, in degrees to the right and up in its room, or null where
 * an eye doesn't see it.
 */
const COLOURS = { red: 'r > 130 && g < 100 && b < 100', blue: 'b > 130 && r < 100 && g < 100', magenta: 'b > 130 && r > 130 && g < 100', yellow: 'r > 140 && g > 140 && b < 120' };
const sees = (who, colour, times = 1) => who.$(`new Promise((done) => {
  const T = telepTest, { renderer } = T, gl = renderer.getContext(), draw = (renderer.plain ??= renderer.render.bind(renderer)), all = [];
  renderer.render = (scene, camera) => {
    draw(scene, camera);
    if (camera !== T.camera) return;
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight], p = new Uint8Array(w * h * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, was);
    all.push(renderer.xr.getCamera().cameras.map(({ viewport: v, projectionMatrix: { elements: m }, matrixWorld }) => {
      let n = 0, sx = 0, sy = 0;
      for (let y = v.y; y < v.y + v.w; y += 2) for (let x = v.x; x < v.x + v.z; x += 2) { const i = 4 * (y * w + x), r = p[i], g = p[i + 1], b = p[i + 2]; if (${COLOURS[colour]}) { n++; sx += x; sy += y; } }
      if (n < 12) return null;
      const d = T.camera.position.clone().set(((2 * (sx / n - v.x)) / v.z - 1 + m[8]) / m[0], ((2 * (sy / n - v.y)) / v.w - 1 + m[9]) / m[5], -1).transformDirection(matrixWorld);
      return [Math.atan2(d.x, -d.z), Math.asin(d.y)].map((a) => (a * 180) / Math.PI);
    }));
    if (all.length >= ${times}) { renderer.render = draw; done(all); }
  };
})`);
/** Where made-up-quest.js's post is for each of its cameras, with the head turned so far to the left: degrees to the right. */
const post = (left = 0) => [-0.0637 / 2, 0.0637 / 2].map((x) => (Math.atan2(0.14 - x * Math.cos(left), 0.8 - x * Math.sin(left)) * 180) / Math.PI);
const near = (seen, want, by) => seen.every((e, i) => e && Math.abs(e[0] - want[i]) < by);
/** The part of what a headset draws that isn't clear, 0 to 1: in your own room, that covers it. */
const drawn = (who) => who.$(`new Promise((done) => {
  const T = telepTest, { renderer } = T, gl = renderer.getContext(), draw = (renderer.plain ??= renderer.render.bind(renderer));
  renderer.render = (scene, camera) => {
    draw(scene, camera);
    if (camera !== T.camera) return;
    renderer.render = draw;
    const p = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, was);
    let n = 0;
    for (let i = 3; i < p.length; i += 4) if (p[i]) n++;
    done((4 * n) / p.length);
  };
})`);
/** What a device sends to the first that watches it, in Mbit/s: all, and of it the picture and the sound; and how many pictures. */
const sending = (who, ms = 900) => who.$(`(async () => {
  const pc = telepTest.link.connection([...telepTest.viewers.keys()][0]);
  const read = async () => {
    const all = [...(await pc.getStats()).values()], of = (kind) => all.filter((r) => r.type === 'outbound-rtp' && r.kind === kind).reduce((n, r) => n + r.bytesSent + r.headerBytesSent, 0);
    return { t: performance.now(), all: all.find((r) => r.type === 'transport').bytesSent, picture: of('video'), sound: of('audio'), frames: all.reduce((n, r) => n + (r.framesSent ?? 0), 0) };
  };
  const a = await read();
  await new Promise((done) => setTimeout(done, ${ms}));
  const b = await read();
  return { frames: b.frames - a.frames, ...Object.fromEntries(['all', 'picture', 'sound'].map((k) => [k, ((b[k] - a[k]) * 8) / 1000 / (b.t - a.t)])) };
})()`);
/** Whether none was sent of the picture: the browser may still try the network with an odd packet. */
const noPicture = ({ frames, picture }) => frames === 0 && picture < 0.02;
const inWords = ({ all, picture, sound }) => `${all.toFixed(3)} Mbit/s, of it ${picture.toFixed(3)} the picture and ${sound.toFixed(3)} the voice`;

/**
 * Points with the right hand at a place in the furnished room of made-up-quest.js, as it's seen in another headset's picture, and holds on.
 * `whose`: the headset in that room, its head where it began, facing ahead. Gives where the ray ends there, from where the head began.
 * @param {any} who @param {ReturnType<typeof wearer>} worn @param {any} whose @param {number[]} place
 */
async function pointsAt(who, worn, whose, place) {
  const { sits, down } = await whose.$('({ sits: madeUpQuest.sits, down: madeUpQuest.down })');
  const [c, s] = [Math.cos((down * Math.PI) / 180), Math.sin((down * Math.PI) / 180)];
  const seen = ([x, y, z]) => [x - sits[0], (y - sits[1]) * c - (z - sits[2]) * s, (y - sits[1]) * s + (z - sits[2]) * c];
  const room = ([x, y, z]) => [x + sits[0], y * c + z * s + sits[1], -y * s + z * c + sits[2]];
  await worn.pointAt(`telepTest.screen.group.localToWorld(telepTest.camera.position.clone().set(${seen(place)}))`);
  const hand = room(await who.$('telepTest.screen.group.worldToLocal(telepTest.camera.position.clone().copy(xr.controllers.right.position)).toArray()'));
  const far = Math.hypot(...place.map((n, i) => n - hand[i])), way = place.map((n, i) => (n - hand[i]) / far);
  await worn.set('trigger', 1);
  const [what, ends] = await whose.$(`madeUpQuest.hit(${JSON.stringify(hand)}, ${JSON.stringify(way)})`);
  return { what, at: hand.map((n, i) => n + way[i] * ends) };
}
/** Where the mark is in a headset's room, from where its head began; null without one. */
const markOf = (who) => who.$('(() => { const m = telepTest.marks.at([...telepTest.viewers.keys()][0]); return m && [m.x - madeUpQuest.began[0], m.y - madeUpQuest.began[1], m.z - madeUpQuest.began[2]]; })()');
const apart = (a, b) => (a && b ? Math.hypot(...a.map((n, i) => n - b[i])) : Infinity);

const parts = {
  /** Two headsets that see through each other: each is allowed by the other, and each eye gets its own camera, where the other looks. */
  async pair({ check, device }) {
    const CODE = 'both-eyes';
    const headset = (name, host) => device(name, { host, size: { width: 900, height: 700 }, before: `${HEADSET};if (window.xr) xr.stereoEnabled = true;${MADE_UP_QUEST}` });
    const [ann, ben] = await Promise.all([headset('Ann', '127.0.0.1'), headset('Ben', 'localhost')]);
    const both = [ann, ben];
    const status = (who, words) => who.until(says('viewer-status', words));
    const sends = (who, kind = '') => who.$(`[...telepTest.viewers.keys()].some((id) => telepTest.link.connection(id)?.getSenders().some((s) => s.track?.kind.startsWith('${kind}')))`);

    await ann.open('');
    check('a headset is offered to see through another', await ann.$(`!document.querySelector('button[value=both]').hidden && document.querySelector('button[value=camera]').hidden`));
    await ann.choose('code', CODE);
    await ann.click('button[value=both]');
    check('it shows its code, and looks for the other', (await ann.until(says('camera-code', CODE))) && (await status(ann, 'Looking for another headset')), await ann.text('viewer-status'));
    await ben.open(`?as=both&room=${CODE}`);
    check('both ask each other', (await Promise.all(both.map((who) => who.until(`telepTest.mine?.asking && ${says('viewer-status', 'Tap Allow on the other headset')}`)))).every(Boolean), await Promise.all(both.map((who) => who.text('viewer-status'))));
    await ann.$('madeUpQuest.refuses = true');
    await ann.click('#camera-toggle');
    check('without its cameras, the page says how to allow them', await ann.until(says('camera-status', 'allow “Headset cameras”')), await ann.text('camera-status'));
    await ann.$('madeUpQuest.refuses = false');
    await ann.click('#camera-toggle');
    check('its cameras start', await ann.until(`telepTest.mine.on && /Stop my cameras/.test(document.getElementById('camera-toggle').textContent)`), await ann.text('camera-status'));
    await sleep(700);
    check('nothing is sent before Allow', !(await sends(ann)) && (await ben.$('!telepTest.feed.ready')));
    await ann.shoot('17-two-headsets');
    await ann.click('#viewers button.main');
    check('allowed, Ben sees through Ann', await ben.until('telepTest.feed.ready && telepTest.screen.picture.visible'), await ben.text('viewer-status'));
    check('both eyes’ pictures in one', await ben.until('telepTest.feed.video.videoWidth === 2560 && telepTest.feed.video.videoHeight === 960', 5000), await ben.$('[telepTest.feed.video.videoWidth, telepTest.feed.video.videoHeight]'));
    check('while Ann sees nothing yet, and nothing is sent to her', !(await sends(ben)) && (await status(ann, 'Tap Allow on the other headset')), await ann.text('viewer-status'));
    await ben.click('#viewers button.main');
    check('allowed by one whose cameras are off, she is told so', await status(ann, 'cameras of the other headset are off'), await ann.text('viewer-status'));
    await ben.click('#camera-toggle');
    check('once they are on, Ann sees through Ben', await ann.until('telepTest.feed.ready && telepTest.screen.picture.visible'), await ann.text('viewer-status'));
    check('and each hears the other', (await Promise.all(both.map((who) => who.until('telepTest.speaker.srcObject?.getAudioTracks().length === 1 && telepTest.speaker.currentTime > 0')))).every(Boolean));
    check('coded as a headset’s chip can', await ben.until('/H26[45]/.test(telepTest.numbers)', 8000), await ben.$('telepTest.numbers'));

    // In VR, each eye has its own camera.
    for (const who of both) await who.$(`document.getElementById('enter-vr').click()`);
    check('both go into VR', (await Promise.all(both.map((who) => who.until('telepTest.renderer.xr.isPresenting')))).every(Boolean));
    await sleep(900);
    const worn = wearer(ben);
    await worn.button('trigger');
    await sleep(300);
    const marks = async (who) => [(await sees(who, 'blue'))[0].map(Boolean), (await sees(who, 'magenta'))[0].map(Boolean)];
    const [blue, magenta] = await marks(ben);
    check('the left eye has the left camera, the right eye the right one', blue[0] && !blue[1] && !magenta[0] && magenta[1], { blue, magenta });
    const [ahead] = await sees(ben, 'red');
    check('what is 80 cm from Ann is as far from Ben', near(ahead, post(), 0.7), { seen: ahead, is: post() });
    const [line] = await sees(ben, 'yellow');
    check('and what is at her eyes’ height at his', line.every((e) => e && Math.abs(e[1]) < 0.7), line);
    await ben.shoot('18-through-anns-eyes');

    // The picture hangs where the other looks, so that what is in it stays put.
    const turn = (left, up = 0, side = 0) => ann.$(`madeUpQuest.turns = () => [${left}, ${up}, ${side}]`);
    const across = '(() => { const d = telepTest.camera.position.clone().set(0, 0, -1).applyQuaternion(telepTest.screen.group.quaternion); return [Math.atan2(d.x, -d.z), Math.asin(d.y)].map((a) => a * 180 / Math.PI); })()';
    await turn(-0.26, 0.1);
    await sleep(700);
    const [right, up] = await ben.$(across);
    check('she looks aside, and the picture is there', Math.abs(right - 14.9) < 1 && Math.abs(up - (5.7 - 11)) < 1, [right, up]);
    const [aside] = await sees(ben, 'red');
    check('and the post where it was', near(aside, post(-0.26), 0.9), { seen: aside, is: post(-0.26) });
    await turn(0, 0, 0.5);
    await sleep(700);
    const tipped = await marks(ben);
    check('her head tipped sideways, both eyes get the same picture', tipped[0].every(Boolean) && !tipped[1].some(Boolean), tipped);
    const [level] = await sees(ben, 'yellow');
    check('still level', level.every((e) => e && Math.abs(e[1]) < 1.5), level);
    await turn(0);
    await sleep(700);
    check('and upright again, each its own', (await marks(ben)).flat().join() === 'true,false,false,true');
    // Turning about: not quite evenly, so that there is only one timing that fits.
    await ann.$('madeUpQuest.turns = (t) => [0.3 * Math.sin(t / 640) + 0.06 * Math.sin(t / 230), 0.08 * Math.sin(t / 410), 0]');
    check('while she looks about, the timing is learned', await ben.until('telepTest.lag !== null', 15000));
    await sleep(3000);
    const seen = (await sees(ben, 'red', 90)).map(([left]) => left).filter(Boolean);
    const off = seen.map(([x]) => Math.abs(x - post()[0])).sort((x, y) => x - y);
    check('and the post stays put meanwhile, to within two degrees', off.length > 40 && off[Math.floor(off.length * 0.95)] < 2, { frames: off.length, usual: off[off.length >> 1], most: off[Math.floor(off.length * 0.95)] });
    console.log(`          while she looks about, the post is off by ${off[off.length >> 1]?.toFixed(2)}° as a rule, 95% by at most ${off[Math.floor(off.length * 0.95)]?.toFixed(2)}°; lag ${Math.round(await ben.$('telepTest.lag'))} ms`);
    console.log((await ben.$('telepTest.numbers')).replace(/^/gm, '          Ben  '));
    console.log(`          Ann  ${await ann.text('gave')}`);
    await turn(0);

    // The menu: flat, her own cameras, and who may see through them.
    const hers = wearer(ann);
    const on = (panel, x, y) => `(() => { const p = telepTest.menu.${panel}; return p.mesh.localToWorld(p.mesh.position.clone().set((${x} / p.w - 0.5) * p.width, (0.5 - ${y} / p.h) * p.height, 0)); })()`;
    const press = async (who, hand, id) => {
      const { x, y } = await who.$(`(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 }))(telepTest.menu.panel.get('${id}'))`);
      await hand.pointAt(on('panel', x, y));
      await hand.button('trigger');
    };
    const label = (who, id) => who.$(`telepTest.menu.panel.get('${id}').label`);
    await worn.button('b-button');
    await press(ben, worn, 'deep');
    check('told so, both of Ben’s eyes get the same one', (await marks(ben)).flat().join() === 'true,true,false,false' && (await label(ben, 'deep')) === '3D: off', await label(ben, 'deep'));
    await press(ben, worn, 'deep');
    // Locked, his view goes with hers.
    await turn(-0.26);
    await sleep(400); // until that is in the picture he has
    await press(ben, worn, 'lock');
    const settled = () => ben.until(`Math.hypot(...${across}) < 0.5`, 5000);
    check('locked, the picture comes before him, though she looks aside', (await settled()) && (await label(ben, 'lock')) === 'Locked view: on', [await ben.$(across), await label(ben, 'lock')]);
    await ben.shoot('23-locked');
    const [lockedOn] = await sees(ben, 'red');
    check('and what she sees left of her middle is left of his', near(lockedOn, post(-0.26).map((x) => x - 14.9), 1.2), { seen: lockedOn, is: post(-0.26).map((x) => x - 14.9) });
    await turn(0.2);
    await sleep(400);
    await settled();
    const [goneBy] = await sees(ben, 'red');
    check('she turns, and his view goes along', near(goneBy, post(0.2).map((x) => x + 11.5), 1.2), { seen: goneBy, is: post(0.2).map((x) => x + 11.5) });
    await worn.button('b-button'); // the menu hangs before the marks
    // Nobody holds their head still: that is to move his picture a little, and not what is in it.
    await ann.$('madeUpQuest.turns = (t) => [0.2 + 0.025 * Math.sin(t / 90) + 0.01 * Math.sin(t / 37), 0.02 * Math.sin(t / 110), 0]');
    await sleep(1500);
    const spread = (all) => { const a = all.toSorted((x, y) => x - y); return a[Math.floor(a.length * 0.95)] - a[Math.floor(a.length * 0.05)]; };
    const its = spread((await sees(ben, 'red', 90)).map(([left]) => left?.[0]).filter((x) => x !== undefined));
    const frames = await ben.$(`new Promise((done) => { const all = [], end = performance.now() + 1200, look = () => (all.push(${across}[0]), performance.now() < end ? requestAnimationFrame(look) : done(all)); look(); })`);
    check('her head trembles: his picture does too, and what is in it much less', spread(frames) > 2.5 && its < 0.6 * spread(frames), { post: its, picture: spread(frames) });
    console.log(`          locked, while her head trembles, the post stays within ${its.toFixed(2)}°, and the picture within ${spread(frames).toFixed(1)}°`);
    await turn(0.2);
    await sleep(300);
    const halves = await marks(ben);
    check('still each eye with its own', halves.flat().join() === 'true,false,false,true', halves);
    await worn.button('b-button');
    await press(ben, worn, 'lock');
    await turn(0);
    await sleep(300);
    await worn.button('b-button');
    await ben.$('telepTest.hands.pin()');
    await ben.frames(8);
    check('pinned, both eyes’ planes are where the picture is, and near things stand out of it', await ben.$('(() => { const on = telepTest.screen.picture.children.filter((m) => m.visible); return on.length === 2 && on.every((m) => m.position.length() === 0); })()'));
    await ben.$('telepTest.hands.around()');
    await ann.$('madeUpQuest.turns = null');
    await hers.button('b-button');
    check('the menu has her own cameras and her voice', (await label(ann, 'mine')) === 'My cameras: on' && (await label(ann, 'talk')) === 'My voice: on', [await label(ann, 'mine'), await label(ann, 'talk')]);
    await ann.shoot('19-menu-of-two');
    await press(ann, hers, 'mine');
    check('switched off in there, they are off', await ann.until('!telepTest.mine.on && !telepTest.pair', 3000));
    check('no picture is sent any more, and Ben is told', (await status(ben, 'cameras of the other headset are off')) && !(await sends(ann, 'video')), await ben.text('viewer-status'));
    check('but her voice goes on', await sends(ann, 'audio'));
    check('while Ann still sees through him', await ann.$('telepTest.screen.picture.visible'));
    await press(ann, hers, 'mine');
    check('and on again, he sees through her again', await ben.until('telepTest.screen.picture.visible && telepTest.feed.ready && [...telepTest.cameras.values()][0].on', 10000), await ben.text('viewer-status'));
    await hers.button('b-button');
    await ann.$('madeUpQuest.takeAway()');
    await sleep(400);
    const before = await ben.$('telepTest.feed.frame');
    check('taken away by the browser, they are asked for again', await ben.until(`telepTest.feed.frame > ${before} + 40`, 9000), { before, now: await ben.$('telepTest.feed.frame') });

    // Someone else comes while Ann is in VR: she is asked there. A tablet can look on, too.
    const tablet = await device('tablet', { host: 'app.localhost' });
    await tablet.open(`?as=viewer&room=${CODE}`);
    check('someone new is asked about in VR', await ann.until('telepTest.menu.asks.visible', 15000));
    check('and gets nothing meanwhile', !(await tablet.$('telepTest.feed.ready')));
    await ann.shoot('20-asked-in-vr');
    await hers.pointAt(on('asks', 'p.w * 0.25', 'p.h * 0.72'));
    await hers.button('trigger');
    check('allowed there, it sees the left eye’s picture', await tablet.until(`telepTest.feed.ready && telepTest.screen.picture.visible && /Each of its cameras sees 72° across/.test(document.getElementById('sees').textContent)`), await tablet.text('sees'));
    check('and the question is gone', await ann.until('!telepTest.menu.asks.visible', 2000));
    await tablet.shoot('21-tablet-looks-on');
    await tablet.page.send('Page.close');

    // Out of VR it doesn't know any more which way she looks.
    await ann.$('telepTest.renderer.xr.getSession().end()');
    check('out of VR, she no longer says which way she looks', await ben.until('![...telepTest.cameras.values()][0].turns.any', 4000));
    check('and her cameras go on', await ann.$('telepTest.mine.on'));
    await ann.shoot('22-both-on');
  },

  /** What goes each way between two headsets: each picture and each voice by itself, and nothing that isn't wanted. */
  async ways({ check, device }) {
    const CODE = 'each-way1';
    const o = { size: { width: 900, height: 700 }, before: `${HEADSET};if (window.xr) xr.stereoEnabled = true;${MADE_UP_QUEST}` };
    const [ann, ben] = await Promise.all([device('Ann', { ...o, before: `${o.before};${REFUSES}` }), device('Ben', { ...o, host: 'localhost' })]);
    const TICKS = ['their-picture', 'their-voice', 'my-picture', 'my-voice'];
    const ticked = (who) => who.$(`${JSON.stringify(TICKS)}.map((id) => (document.getElementById(id).checked ? 'on' : 'off')).join()`);
    const sees = 'telepTest.feed.ready && telepTest.screen.picture.visible';
    /** Whether a voice comes in, and is played: by what has arrived of it. */
    const hears = async (who) => {
      const heard = `(async () => { const pc = telepTest.link.connection([...telepTest.cameras.keys()][0]), all = [...(await pc.getStats()).values()]; return telepTest.speaker.muted ? 0 : all.filter((r) => r.type === 'inbound-rtp' && r.kind === 'audio').reduce((n, r) => n + r.packetsReceived, 0); })()`;
      const before = await who.$(heard);
      await sleep(400);
      return (await who.$(heard)) > before + 5;
    };
    const status = (who, words) => who.until(says('viewer-status', words), 4000);
    await Promise.all([ann, ben].map(async (who) => {
      await who.open(`?as=both&room=${CODE}`);
      await who.until('window.telepTest?.mine');
    }));
    // Ann looks about, or her picture would take next to no data.
    await ann.$('madeUpQuest.turns = (t) => [0.3 * Math.sin(t / 640), 0.08 * Math.sin(t / 410), 0]');
    check('at first, all four are on', (await ticked(ann)) === 'on,on,on,on', await ticked(ann));

    // Ann wants to send her voice only.
    await ann.click('#my-picture');
    await ann.click('#my-voice');
    check('with nothing ticked, there is nothing to start', await ann.$(`document.getElementById('camera-toggle').disabled && document.getElementById('camera-toggle').textContent === 'Nothing to start'`), await ann.text('camera-toggle'));
    await ann.click('#my-voice');
    check('or the microphone alone', (await ann.text('camera-toggle')) === 'Start my microphone', await ann.text('camera-toggle'));
    await ann.click('#camera-toggle');
    check('then the cameras stay off', (await ann.until(`telepTest.sound && ${says('camera-toggle', 'Stop my microphone')}`)) && (await ann.$('madeUpQuest.asked === 0 && !telepTest.mine.on && telepTest.mine.microphone')), await ann.text('camera-status'));
    await ben.click('#camera-toggle');
    await Promise.all([ann, ben].map((who) => who.until(`document.querySelector('#viewers button.main')`)));
    check('the question is about both', await ben.$(says('viewers', 'wants to see what you see, and to hear you')), await ben.text('viewers'));
    check('no voice is sent before Allow', await ann.$(`[...telepTest.viewers.keys()].every((id) => telepTest.link.connection(id).getSenders().every((s) => !s.track))`));
    await ann.click('#viewers button.main');
    await ben.click('#viewers button.main');
    check('Ben is told that he only hears her', await status(ben, 'The cameras of the other headset are off. You hear them.'), await ben.text('viewer-status'));
    check('and he does', await hears(ben));
    check('while she sees and hears him', (await ann.until(sees)) && (await hears(ann)), await ann.text('viewer-status'));
    const voice = await sending(ann);
    check('she sends her voice, and no picture', noPicture(voice) && voice.sound > 0.005 && voice.all < 0.12, voice);
    check('and her page says so', (await ann.text('camera-status')) === 'The other one hears you, but doesn’t see what you see.', await ann.text('camera-status'));

    // Her cameras too, and Ben turns off what he doesn't want.
    await ann.click('#my-picture');
    check('ticked, her cameras start, and Ben sees through her', await ben.until(sees), await ben.text('viewer-status'));
    await sleep(500);
    const all = await sending(ann);
    check('then the picture is most of it', all.picture > 5 * all.sound && all.sound > 0.005, all);
    await ben.click('#their-picture');
    await ben.frames(2);
    check('turned off by Ben, her picture is gone at once', !(await ben.$('telepTest.feed.ready || telepTest.screen.picture.visible')) && (await status(ben, 'Their picture is off. You hear them.')), await ben.text('viewer-status'));
    await ann.until(says('viewers', 'turned your picture off'), 3000);
    await sleep(300);
    const without = await sending(ann);
    check('and isn’t sent any more, but her voice is', noPicture(without) && without.sound > 0.005 && (await hears(ben)), without);
    check('which she can read', (await ann.$(says('viewers', 'They’ve turned your picture off, so it isn’t sent.'))) && (await ann.text('camera-status')) === 'The other one hears you, but doesn’t see what you see.', await ann.text('viewers'));
    check('with only his own room to go to', await ben.$(`document.getElementById('enter-vr').hidden && document.getElementById('enter-ar').textContent === 'Show my own room'`));
    check('the numbers tell what it takes', await ben.until(`/^network .+\\nall data: 0\\.0\\d Mbit\\/s in, /.test(telepTest.numbers)`, 4000), await ben.$('telepTest.numbers'));
    const frame = await ann.$('telepTest.feed.frame');
    check('Ann goes on seeing through him', await ann.until(`telepTest.feed.frame > ${frame} + 20`, 4000));
    await ben.shoot('28-their-picture-off');
    await ann.shoot('29-turned-off-by-the-other');
    // Another one that looks on isn't bound by that.
    const tablet = await device('tablet', { host: 'app.localhost' });
    await tablet.open(`?as=viewer&room=${CODE}`);
    await ann.until(`telepTest.mine.asking`);
    await ann.click('#viewers button.main');
    check('a tablet that looks on gets the picture all the same', await tablet.until(sees), await tablet.text('viewer-status'));
    check('and still nothing of it goes to Ben', noPicture(await sending(ann, 500)));
    await tablet.page.send('Page.close');

    // In his own room, nothing covers it.
    await ben.click('#enter-ar');
    await ben.until('telepTest.renderer.xr.isPresenting');
    await sleep(500);
    check('in his own room, nothing is before it', (await drawn(ben)) === 0, await drawn(ben));
    const worn = wearer(ben);
    const label = (id) => ben.$(`telepTest.menu.panel.get('${id}').label`);
    const press = async (id) => {
      const { x, y } = await ben.$(`(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 }))(telepTest.menu.panel.get('${id}'))`);
      await worn.pointAt(`(() => { const p = telepTest.menu.panel; return p.mesh.localToWorld(p.mesh.position.clone().set((${x} / p.w - 0.5) * p.width, (0.5 - ${y} / p.h) * p.height, 0)); })()`);
      await worn.button('trigger');
    };
    await worn.button('b-button');
    const labels = async () => (await Promise.all(['picture', 'sound', 'mine', 'talk'].map(label))).join(', ');
    check('the menu has all four', (await labels()) === 'Their picture: off, Their voice: on, My cameras: on, My voice: on', await labels());
    check('and nothing to place while there is no picture', await ben.$(`['move', 'lock', 'deep', 'pin', 'front', 'stay', 'usual'].every((id) => telepTest.menu.panel.get(id).disabled) && telepTest.menu.panel.get('size').hidden && /nothing to place/.test(telepTest.menu.panel.get('sizeSays').text)`));
    await ben.shoot('30-menu-their-picture-off');
    await ben.$(`window.shown = (async () => { const from = performance.now(), stale = () => telepTest.screen.picture.visible; await new Promise((done) => document.getElementById('their-picture').addEventListener('change', done, { once: true })); const at = performance.now(), old = stale(); while (!stale() && performance.now() - at < 8000) await new Promise(requestAnimationFrame); return { old, ms: performance.now() - at }; })(); 0`);
    await press('picture');
    const back = await ben.$('window.shown');
    check('switched on there, he sees through her again, and never an old picture', !back.old && back.ms < 3000 && (await ticked(ben)) === 'on,on,on,on', back);
    check('over his room', (await drawn(ben)) > 0.1);
    await press('sound');
    await sleep(300);
    const mute = await sending(ann);
    check('her voice turned off, that isn’t sent, and the picture is', mute.sound === 0 && mute.picture > 0 && (await label('sound')) === 'Their voice: off', mute);
    await press('picture');
    await sleep(400);
    const none = await sending(ann);
    // Her browser still tells his what it gets of his picture and voice, 0.01 to 0.02 as it happens. A voice alone would take 0.036.
    check('both off, next to nothing comes', noPicture(none) && none.sound === 0 && none.all < 0.03, none);
    await press('sound');
    check('on again, he hears her', await ben.until('!telepTest.speaker.muted', 1000) && (await hears(ben)));
    console.log(`          Ann sends Ben, in all: ${inWords(all)}`);
    console.log(`          with her picture off:  ${inWords(without)}`);
    console.log(`          with both off:         ${inWords(none)}`);
    console.log(`          her picture is back after ${Math.round(back.ms)} ms`);

    // His own two, from in there: the one goes on without the other.
    await press('mine');
    check('his cameras off, his voice goes on', (await ben.until('!telepTest.mine.on && madeUpQuest.on === 0 && telepTest.mine.microphone', 3000)) && (await status(ann, 'cameras of the other headset are off. You hear them.')) && (await hears(ann)), await ann.text('viewer-status'));
    check('and Ann isn’t left with his last picture', await ann.$('!telepTest.feed.ready && !telepTest.screen.picture.visible'));
    await press('talk');
    await sleep(300);
    const quiet = await sending(ben);
    check('his voice off too, not even silence is sent', quiet.sound === 0 && noPicture(quiet) && (await ben.$('telepTest.sound.getAudioTracks().every((t) => !t.enabled)')), quiet);
    check('and Ann reads why', await status(ann, 'are off. Their microphone is off.'), await ann.text('viewer-status'));
    check('the page agrees', (await ticked(ben)) === 'off,on,off,off', await ticked(ben));
    await ben.$(`telepTest.renderer.xr.getSession().end()`);

    // It is remembered; and in VR, each starts by itself, whatever was ticked.
    await ben.open(`?as=both&room=${CODE}`);
    await ben.until(`window.telepTest?.mine`);
    check('all of it is remembered', (await ticked(ben)) === 'off,on,off,off', await ticked(ben));
    await ben.click('#their-picture');
    await ben.click('#my-picture');
    await ben.click('#my-voice');
    check('his picture comes from her again', await ben.until(sees, 15000), await ben.text('viewer-status'));
    check('and nothing of his is on by itself', await ben.$('!telepTest.mine.on && !telepTest.mine.microphone && madeUpQuest.asked === 0'));
    await ben.click('#enter-vr');
    await ben.until('telepTest.renderer.xr.isPresenting');
    await sleep(500);
    await worn.button('b-button');
    check('which the menu shows', (await label('mine')) === 'My cameras: off' && (await label('talk')) === 'My voice: off', await labels());
    await press('talk');
    check('his voice alone is started from there', (await ben.until('telepTest.mine.microphone', 3000)) && (await ben.$('madeUpQuest.asked === 0')) && (await ticked(ben)) === 'on,on,off,on' && (await hears(ann)), await ticked(ben));
    await press('mine');
    check('and then his cameras', (await ann.until(sees, 8000)) && (await label('mine')) === 'My cameras: on', await ann.text('viewer-status'));
    // Off and on again, that's another picture for Chrome. Told anew at what rate to begin, it would forget what the connection carries.
    await press('mine');
    await ann.until('!telepTest.feed.ready', 3000);
    await press('mine');
    await ann.until(sees, 8000);
    const began = await ben.$(`(() => { const { sdp } = telepTest.link.connection([...telepTest.viewers.keys()][0]).remoteDescription, mids = telepTest.link.connection([...telepTest.viewers.keys()][0]).getTransceivers().filter((t) => t.sender.track?.kind === 'video').map((t) => t.mid); return sdp.split(/(?=^m=)/m).filter((part) => part.startsWith('m=video')).map((part) => (mids.includes(/^a=mid:(\\S+)/m.exec(part)[1]) ? 'now ' : '') + (part.includes('x-google-start-bitrate') ? 'told' : 'not told')); })()`);
    // Two that begin at the same moment, one with a voice and one with a picture: the one that gives way can take the other's.
    const agreed = await ben.$(`(async () => {
      const its = telepTest.link.connection([...telepTest.viewers.keys()][0]).constructor;
      const [a, b] = [new its(), new its()];
      a.createDataChannel('first');
      const tell = async (from, to) => { await to.setRemoteDescription(from.localDescription); await to.setLocalDescription(); await from.setRemoteDescription(to.localDescription); };
      await a.setLocalDescription();
      await tell(a, b);
      a.addTrack(new AudioContext().createMediaStreamDestination().stream.getTracks()[0]);
      b.addTrack(document.createElement('canvas').captureStream(0).getTracks()[0]);
      await Promise.all([a.setLocalDescription(), b.setLocalDescription()]);
      await a.setLocalDescription({ type: 'rollback' });
      try { await tell(b, a); await a.setLocalDescription(); await tell(a, b); } catch (err) { return String(err); }
      const all = [a, b].map((one) => one.getTransceivers().filter((t) => t.sender.track).map((t) => t.sender.track.kind + ' ' + t.currentDirection).join()).join(' / ');
      a.close(); b.close();
      return all;
    })()`);
    check('two that begin at the same moment, a voice here and a picture there, still agree', /^audio send\w+ \/ video send\w+$/.test(agreed), agreed);
    check('on again, they go on at the rate they had come to', began.includes('told') && began.includes('now not told') && !began.includes('now told'), began);
    await press('picture');
    check('in VR there is no room to see: it says how to', await ben.until(`telepTest.words.mesh.visible && !telepTest.screen.picture.visible && /leave, and then choose “Show my own room”/.test(telepTest.menu.panel.get('sizeSays').text)`, 1000), await ben.$(`telepTest.menu.panel.get('sizeSays').text`));
    await ben.shoot('31-off-in-vr');
    await ben.$(`telepTest.renderer.xr.getSession().end()`);

    // Stop is for all of it.
    await ann.click('#camera-toggle');
    check('stopped, she sends nothing, and nothing is on', (await ann.until(`madeUpQuest.on === 0 && !telepTest.sound && [...telepTest.viewers.keys()].every((id) => telepTest.link.connection(id).getSenders().every((s) => !s.track))`, 3000)) && (await ann.text('camera-toggle')) === 'Start my cameras and microphone', await ann.text('camera-toggle'));
  },

  /** One headset's wearer points at things in the other's room, and they are marked there. */
  async point({ check, device }) {
    const CODE = 'point-at1';
    const quest = (is) => ({ size: { width: 900, height: 700 }, before: `${HEADSET};if (window.xr) xr.stereoEnabled = true;${MADE_UP_QUEST};if (window.madeUpQuest) Object.assign(madeUpQuest, { furnished: true }, ${is});` });
    // Ann's cameras sit as pair.js takes a Quest 3's to, and her browser doesn't say.
    const [ann, ben] = await Promise.all([device('Ann', quest('{ sits: [0, -0.017, -0.063] }')), device('Ben', { ...quest('{}'), host: 'localhost' })]);
    for (const who of [ann, ben]) await who.open(`?as=both&room=${CODE}`);
    for (const who of [ann, ben]) {
      await who.until('window.telepTest?.mine');
      await who.click('#camera-toggle');
    }
    for (const who of [ann, ben]) {
      await who.until(`document.querySelector('#viewers button.main')`);
      await who.click('#viewers button.main');
    }
    for (const who of [ann, ben]) await who.until('telepTest.feed.ready && telepTest.mine.on');
    const [hers, his] = [wearer(ann), wearer(ben)];
    await ben.click('#enter-vr');
    await ben.until('telepTest.renderer.xr.isPresenting');
    await sleep(700);
    const hint = (who, words) => who.until(`telepTest.readout.mesh.visible && telepTest.readout.text.includes(${JSON.stringify(words)})`, 1500);
    await his.look(0.6);
    await his.button('trigger');
    await ben.frames(20);
    check('pulled and let go at once, the trigger still puts the picture before him', Math.abs((await ben.$('(() => { const d = telepTest.camera.position.clone().set(0, 0, -1).applyQuaternion(telepTest.screen.group.quaternion); return Math.atan2(-d.x, -d.z); })()')) - 0.6) < 0.03);
    await his.look(0);
    await his.button('trigger');
    await his.set('trigger', 1);
    check('with her not in VR, he is told that he can’t point', await hint(ben, 'They aren’t in VR'), await ben.$('telepTest.readout.text'));
    await his.set('trigger', 0);
    await ann.click('#enter-ar');
    await ben.until('[...telepTest.cameras.values()][0].turns.any && [...telepTest.cameras.values()][0].room', 5000);
    await sleep(600);
    check('and there is no mark yet', !(await markOf(ann)) && !(await ben.$('telepTest.pointing.cursor.visible')));

    // Things in her room.
    const spread = [];
    for (const [name, place, by] of [['the ball on her table', [-0.15, -0.36, -0.75], 0.03], ['the post', [0.14, -0.1, -0.8], 0.04], ['the wall, 3 m off', [-0.5, 0.05, -2.95], 0.2]]) {
      const { what, at } = await pointsAt(ben, his, ann, place);
      const marked = await ann.until(`telepTest.marks.count === 1`, 3000);
      await sleep(700);
      const mark = await markOf(ann);
      check(`he points at ${name}, and that is where the mark is`, marked && apart(mark, at) < by, { what, at, mark, off: apart(mark, at) });
      spread.push(`${name} by ${(apart(mark, at) * 100).toFixed(1)} cm`);
      if (name.includes('ball')) {
        check('where he sees his own ring, at its depth', await ben.$(`(() => { const T = telepTest, c = T.pointing.cursor, d = T.screen.group.worldToLocal(c.position.clone()); return c.visible && T.pointing.known && Math.abs(d.length() - ${Math.hypot(at[0], at[1] + 0.017, at[2] + 0.063)}) < 0.04; })()`), await ben.$('telepTest.screen.group.worldToLocal(telepTest.pointing.cursor.position.clone()).toArray()'));
        check('his picture is before her, and her room shows through it meanwhile', await ann.$('telepTest.screen.picture.visible && telepTest.screen.clear > 0.6'), await ann.$('telepTest.screen.clear'));
        await Promise.all([ben.shoot('32-points-at-the-ball'), ann.shoot('33-marked-in-her-room')]);
      }
      if (name.includes('post')) {
        // Her head sways: the post stays where it is for him, and so must the mark for her.
        await ann.$('madeUpQuest.turns = (t) => [0.16 * Math.sin(t / 640), 0.05 * Math.sin(t / 410), 0]');
        await sleep(900);
        const offs = [];
        for (let i = 0; i < 25; i++) {
          offs.push(apart(await markOf(ann), at));
          await sleep(40);
        }
        offs.sort((a, b) => a - b);
        check('while her head sways, the mark stays at the post', offs[12] < 0.06 && offs[22] < 0.12, offs.map((n) => +n.toFixed(3)));
        spread.push(`while she sways, the post by ${(offs[12] * 100).toFixed(1)} cm as a rule, and nine times of ten at most ${(offs[22] * 100).toFixed(1)}`);
        await ann.$('madeUpQuest.turns = null; xr.quaternion.set(0, 0, 0, 1)');
        await sleep(400);
      }
      await his.set('trigger', 0);
      await sleep(150);
    }
    // With bare hands, a pinch that is held.
    await ben.$(`xr.primaryInputMode = 'hand'`);
    await sleep(300);
    const byHand = await pointsAt(ben, his, ann, [-0.15, -0.36, -0.75]); // where the controller is, and points, the hand is to be
    await ben.$(`(() => { const { hands, controllers } = xr; hands.right.position.copy(controllers.right.position); hands.right.quaternion.copy(controllers.right.quaternion); })()`);
    await ben.frames();
    await his.set('trigger', 0);
    await ann.$('telepTest.marks.clear()');
    await ben.$('xr.hands.right.updatePinchValue(1)');
    await ann.until('telepTest.marks.count === 1', 3000);
    await sleep(800);
    const pinched = await markOf(ann);
    check('a bare hand points as well, with a pinch that is held', apart(pinched, byHand.at) < 0.05, { at: byHand.at, mark: pinched });
    await ben.$('xr.hands.right.updatePinchValue(0)');
    await ben.$(`xr.primaryInputMode = 'controller'`);
    await sleep(300);
    // Without depth, his ray ends on the picture, and how far off the thing is comes from her two pictures all the same.
    await ben.$(`document.getElementById('deep').click()`);
    const post = [0.14, -0.1, -0.8], left = [-0.0637 / 2, -0.017, -0.063], [c, s] = [Math.cos((11 * Math.PI) / 180), Math.sin((11 * Math.PI) / 180)];
    const from = post.map((n, i) => n - left[i]), [sx, sy, sz] = [from[0], from[1] * c - from[2] * s, from[1] * s + from[2] * c];
    await his.pointAt(`telepTest.screen.group.localToWorld(telepTest.camera.position.clone().set(${sx / -sz}, ${sy / -sz}, -1).multiplyScalar(telepTest.screen.distance))`);
    await his.set('trigger', 1);
    await sleep(1000);
    const flat = await markOf(ann);
    check('with 3D off, he points at the flat picture, and the mark is at the post', apart(flat, post) < 0.06, flat);
    await his.set('trigger', 0);
    await ben.$(`document.getElementById('deep').click()`);
    await sleep(200);
    console.log(`          marks are off: ${spread.join('; ')}`);
    check('let go, his ring is gone, and her mark stays', !(await ben.$('telepTest.pointing.cursor.visible')) && !!(await markOf(ann)));
    const stays = await markOf(ann);
    await hers.look(-0.9);
    check('looking elsewhere, an arrow tells her the way', await ann.until('telepTest.marks.tells', 1000));
    await ann.shoot('34-the-way-to-the-mark');
    check('and the mark hasn’t moved', apart(await markOf(ann), stays) < 0.001);
    await hers.look(0);
    check('looking at it, there is none', await ann.until('!telepTest.marks.tells', 1000));
    const gone = Date.now();

    // Not everything held is pointing, and not everyone can see it.
    await his.button('b-button');
    await his.pointAt('(() => { const p = telepTest.menu.panel; return p.mesh.localToWorld(p.mesh.position.clone().set(0, 0.24, 0)); })()');
    await his.set('trigger', 1);
    await sleep(500);
    check('on the menu, holding does nothing of the kind', !(await ben.$('telepTest.hands.pointer')));
    await his.set('trigger', 0);
    await his.button('b-button');
    check('ten seconds after, the mark is gone', await ann.until('telepTest.marks.count === 0', 12_000 - (Date.now() - gone) + 2000));
    check('and his picture is whole again', await ann.until('telepTest.screen.clear < 0.03', 5000), await ann.$('telepTest.screen.clear'));
    await ann.$('telepTest.renderer.xr.getSession().end()');
    await ann.until(`document.getElementById('enter-vr').textContent === 'Enter VR'`);
    await ann.click('#enter-vr');
    await ben.until('[...telepTest.cameras.values()][0].turns.any && ![...telepTest.cameras.values()][0].room', 5000);
    await sleep(500);
    await pointsAt(ben, his, ann, [0.14, -0.1, -0.8]);
    check('while she doesn’t see her room, he is told', await hint(ben, 'They don’t see their own room'), await ben.$('telepTest.readout.text'));
    check('and she, how to see what he means', await hint(ann, 'They point at something in your room'), await ann.$('telepTest.readout.text'));
    await his.set('trigger', 0);

    // A headset whose browser says how its cameras sit: here as a Quest 3S's do.
    await ann.$('telepTest.renderer.xr.getSession().end()');
    await ann.$('Object.assign(madeUpQuest, { sits: [0, -0.013, -0.075], down: 6, tells: true })');
    await ann.$(`document.getElementById('my-picture').click()`);
    await ann.until('!telepTest.mine.on');
    await ann.$(`document.getElementById('my-picture').click()`);
    check('where the browser says how the cameras sit, that counts', await ann.until(says('gave', 'They look 6.0° down, and sit 63.7 mm apart')), await ann.text('gave'));
    await ann.click('#enter-ar');
    await ben.until('telepTest.feed.ready && telepTest.screen.picture.visible && [...telepTest.cameras.values()][0].turns.any && [...telepTest.cameras.values()][0].room', 8000);
    await sleep(900);
    const { at } = await pointsAt(ben, his, ann, [0.14, -0.1, -0.8]);
    await ann.until('telepTest.marks.count === 1', 3000);
    await sleep(700);
    check('and the mark is at the post again', apart(await markOf(ann), at) < 0.04, { at, mark: await markOf(ann) });
    // Whom she sends away can't mark anything any more.
    await ann.$(`[...document.querySelectorAll('#viewers button')].find((b) => b.textContent === 'Stop sending').click()`);
    check('sent away, his mark is gone at once', await ann.until('telepTest.marks.count === 0', 1000));
    await ben.$('telepTest.link.point.send(Float64Array.of(1e6, 0, 0, -1, 1), [...telepTest.cameras.keys()][0])');
    await sleep(400);
    check('and he can’t put another one there', (await ann.$('telepTest.marks.count')) === 0);
  },

  /** One headset that sees through its own eyes, by another page that sends back what it gets. */
  async echo({ check, device }) {
    const size = { width: 900, height: 700 };
    const [ben, mirror] = await Promise.all([device('Ben', { host: 'localhost', size, before: `${HEADSET};if (window.xr) xr.stereoEnabled = true;${MADE_UP_QUEST}` }), device('mirror', { size, before: `${HEADSET};${ECHO}` })]);
    await Promise.all([ben.open('?as=viewer&room=echo-own1'), mirror.open('?as=both&room=echo-own1')]);
    await mirror.$(`document.getElementById('my-voice').checked = false`);
    // As it went on a Quest: Enter after the code presses the first button, which is for looking on.
    await mirror.until('telepTest.mine?.asking');
    await mirror.$('telepTest.mine.decide(telepTest.mine.asking.id, false)');
    check('a headset that came to look on, and was turned down, is told of the other button', await ben.until(says('viewer-status', 'choose “Two headsets”')), await ben.text('viewer-status'));
    await ben.shoot('19-the-other-button');
    await ben.click('#viewer a.back');
    check('back there, its code is still in', await ben.until(`!document.getElementById('start').hidden && document.getElementById('code').value === 'echo-own1'`));
    await ben.click('button[value=both]');
    for (const who of [ben, mirror]) {
      await who.until('telepTest.mine?.asking');
      await who.click('#camera-toggle');
      await who.until('telepTest.mine.on');
      await who.click('#viewers button.main');
    }
    check('what Ben sends comes back to him', await ben.until('telepTest.feed.ready && telepTest.screen.picture.visible'), await ben.text('viewer-status'));
    await ben.$(`document.getElementById('enter-vr').click()`);
    await ben.until('telepTest.renderer.xr.isPresenting');
    await sleep(1500);
    await wearer(ben).button('trigger');
    await sleep(400);
    const [still] = await sees(ben, 'red');
    check('he sees his own room where it is, for each eye', near(still, post(), 1), { seen: still, is: post() });
    // Looking about, not quite evenly.
    await ben.$('madeUpQuest.turns = (t) => [0.25 * Math.sin(t / 700) + 0.05 * Math.sin(t / 260), 0.06 * Math.sin(t / 430), 0]');
    check('the timing of the whole way is learned', await ben.until('telepTest.lag !== null', 15000));
    await sleep(3500);
    const off = (await sees(ben, 'red', 90)).map(([left]) => left).filter(Boolean).map(([x]) => Math.abs(x - post()[0])).sort((x, y) => x - y);
    check('and it stays put while he looks about, to within two degrees', off.length > 30 && off[Math.floor(off.length * 0.95)] < 2, { frames: off.length, usual: off[off.length >> 1], most: off[Math.floor(off.length * 0.95)] });
    console.log(`          his own post is off by ${off[off.length >> 1]?.toFixed(2)}° as a rule, 95% by at most ${off[Math.floor(off.length * 0.95)]?.toFixed(2)}°, after the way there and back`);

    // What he points at in there is in his own room, and so is the mark: with one headset, someone can try that alone.
    await ben.$('Object.assign(madeUpQuest, { turns: null, furnished: true, sits: [0, -0.017, -0.063] }); xr.quaternion.set(0, 0, 0, 1)');
    await sleep(800);
    check('he isn’t warned that nobody sees what he points at', await ben.$('[...telepTest.cameras.values()][0].room'));
    for (const [name, place] of [['post', [0.14, -0.1, -0.8]], ['ball', [-0.15, -0.36, -0.75]]]) {
      const { what, at } = await pointsAt(ben, wearer(ben), ben, place);
      const marked = await ben.until('telepTest.marks.count === 1', 4000);
      await sleep(900);
      const mark = await markOf(ben);
      check(`he points at his own ${name} in it, and is shown that in his room`, marked && apart(mark, at) < 0.05, { what, at, mark, off: apart(mark, at) });
      await wearer(ben).set('trigger', 0);
      await sleep(150);
    }
  },

  /** Whoever holds the tablet sees what the headset does, once its wearer says so, and only as long. */
  async back({ check, device }) {
    const [tablet, quest] = await Promise.all([
      device('tablet', { size: { width: 1280, height: 800 }, before: TABLET }),
      device('Quest', { host: 'localhost', size: { width: 900, height: 700 }, before: `${HEADSET};if (window.xr) xr.stereoEnabled = true;${MADE_UP_QUEST}` }),
    ]);
    const worn = wearer(quest);
    const label = (id) => quest.$(`(({ label, text }) => label ?? text)(telepTest.menu.panel.get('${id}'))`);
    const on = (panel, x, y) => `(() => { const p = telepTest.menu.${panel}; return p.mesh.localToWorld(p.mesh.position.clone().set((${x} / p.w - 0.5) * p.width, (0.5 - ${y} / p.h) * p.height, 0)); })()`;
    const press = async (id) => {
      const { x, y } = await quest.$(`(({ x, y, w, h }) => ({ x: x + w / 2, y: y + h / 2 }))(telepTest.menu.panel.get('${id}'))`);
      await worn.pointAt(on('panel', x, y));
      await worn.button('trigger');
    };
    /** In VR, the question is answered: at so much of the panel's width. */
    const answer = async (along) => {
      const asked = await quest.until('telepTest.menu.asks.visible', 6000);
      await worn.pointAt(on('asks', `p.w * ${along}`, 'p.h * 0.72'));
      await worn.button('trigger');
      return asked;
    };
    const seen = `(() => { const v = document.querySelector('#theirs video'); return !document.getElementById('theirs').hidden && v.videoWidth === 640 && v.videoHeight === 480 && v.currentTime > 0; })()`; // as made-up-quest.js gives them
    const box = (what) => tablet.$(`(({ left, top, right, bottom }) => [left, top, right, bottom].map(Math.round))(document.querySelector('${what}').getBoundingClientRect())`);

    await tablet.open('?as=camera&room=see-back1');
    await tablet.until(says('camera-status', 'off'));
    await tablet.click('#camera-toggle');
    await quest.open('?as=viewer&room=see-back1');
    await tablet.until(`document.querySelector('#viewers button.main')`);
    await tablet.click('#viewers button.main');
    check('a headset watches a tablet', await quest.until('telepTest.feed.ready && telepTest.screen.picture.visible'), await quest.text('viewer-status'));
    check('which doesn’t ask to see back until told to', !(await tablet.$(`document.getElementById('see').checked`)) && (await quest.$(`document.getElementById('camera').hidden && telepTest.viewers.size === 0`)));
    await tablet.click('#see');
    check('then the wearer is asked, on the page', await quest.until(`!document.getElementById('camera').hidden && ${says('camera-status', 'wants to see what you see')}`), await quest.text('camera-status'));
    check('and the tablet says so', await tablet.until(says('see-says', 'being asked')), await tablet.text('see-says'));
    await sleep(500);
    check('the headset’s camera is off meanwhile', await quest.$('madeUpQuest.asked === 0 && madeUpQuest.on === 0'));
    await quest.shoot('25-asked-to-show');
    await quest.click('#viewers button:not(.main)');
    check('turned down, the tablet is told', await tablet.until(says('see-says', 'turned that down')), await tablet.text('see-says'));
    await tablet.click('#see');
    check('it takes the question back', await quest.until(`document.getElementById('camera').hidden && telepTest.viewers.size === 0`, 3000));

    await quest.$(`document.getElementById('enter-vr').click()`);
    await quest.until('telepTest.renderer.xr.isPresenting');
    await sleep(500);
    await tablet.click('#see');
    check('in VR, the wearer is asked there', await answer(0.25));
    check('allowed, the tablet sees through the headset', await tablet.until(seen), await tablet.text('see-says'));
    const colours = await tablet.$(`(() => { const g = new OffscreenCanvas(320, 240).getContext('2d'); g.drawImage(document.querySelector('#theirs video'), 0, 0, 320, 240); const p = g.getImageData(0, 0, 320, 240).data, n = { red: 0, blue: 0, magenta: 0 }; for (let i = 0; i < p.length; i += 4) { const [r, g, b] = [p[i], p[i + 1], p[i + 2]]; if (${COLOURS.red}) n.red++; if (${COLOURS.blue}) n.blue++; if (${COLOURS.magenta}) n.magenta++; } return n; })()`);
    check('through its left camera, and only that is on', colours.red > 100 && colours.blue > 10 && !colours.magenta && (await quest.$('madeUpQuest.on')) === 1, colours);
    const [theirs, own] = [await box('#theirs video'), await box('#preview')];
    check('beside the panel, with its own picture small in the corner', theirs[0] >= 400 && theirs[2] <= 1280 && theirs[3] <= 800 && theirs[2] - theirs[0] > 700 && own[2] - own[0] < 320 && own[3] <= 800, { theirs, own });
    await tablet.shoot('26-tablet-sees-back');
    await tablet.$(`document.getElementById('camera').classList.add('deep')`);
    const inset = await box('#theirs video');
    check('or small itself, where the browser shows the tablet’s own in 3D', inset[2] - inset[0] < 470 && inset[2] <= 1280 && inset[3] <= 800, inset);
    await tablet.$(`document.getElementById('camera').classList.remove('deep')`);
    await tablet.page.send('Emulation.setDeviceMetricsOverride', { width: 800, height: 1280, deviceScaleFactor: 1, mobile: false });
    const [below, panel] = [await box('#theirs video'), await box('#camera .panel')];
    check('held upright, it’s below the panel', below[2] - below[0] > 700 && below[3] <= 1280 && panel[3] <= below[1], { below, panel });
    await tablet.shoot('27-tablet-upright');
    await tablet.page.send('Emulation.clearDeviceMetricsOverride');
    check('coded as a headset’s chip can', await quest.until(`/H26[45]/.test(document.querySelector('#viewers pre').textContent)`, 8000), await quest.text('viewers'));
    const frame = await quest.$('telepTest.feed.frame');
    check('while the headset goes on watching', await quest.until(`telepTest.feed.frame > ${frame} + 20`, 4000));

    await worn.button('b-button');
    await press('picture');
    check('its wearer can do without the tablet’s picture', (await quest.until(`!telepTest.screen.picture.visible && ${says('viewer-status', 'The picture is off, and the sound is on.')}`, 1000)) && (await label('picture')) === 'Picture: off' && !(await quest.$(`document.getElementById('show').checked`)), [await label('picture'), await quest.text('viewer-status')]);
    await sleep(300);
    const less = await sending(tablet);
    check('which isn’t sent then, while the tablet goes on seeing through the headset', noPicture(less) && less.sound > 0.005 && (await tablet.$(seen)), less);
    await press('picture');
    check('and is there again when it’s wanted', (await quest.until('telepTest.feed.ready && telepTest.screen.picture.visible', 3000)) && (await label('picture')) === 'Picture: on');
    check('the menu says so, and has a switch for it', (await label('mine')) === 'My camera: on' && /They see what you see/.test(await label('status')) && (await label('talk')).startsWith('Talk back'), [await label('mine'), await label('status'), await label('talk')]);
    await press('mine');
    check('switched off there, it is off, and the tablet is told', (await quest.until('madeUpQuest.on === 0 && !telepTest.mine.on', 3000)) && (await tablet.until(`document.getElementById('theirs').hidden && ${says('see-says', 'camera is off')}`, 3000)), await tablet.text('see-says'));
    await press('mine');
    check('and on again', await tablet.until(seen));
    await worn.button('b-button');
    await tablet.click('#see');
    check('the tablet has seen enough, and the headset’s camera goes off', (await quest.until('madeUpQuest.on === 0 && !telepTest.mine.on && telepTest.viewers.size === 0', 3000)) && (await tablet.$(`document.getElementById('theirs').hidden`)));
    await worn.button('b-button');
    check('then the menu is as before', await quest.$(`telepTest.menu.panel.get('mine').hidden`));
    await worn.button('b-button');

    // It is remembered on the tablet, but the headset's wearer is asked every time.
    await tablet.click('#see');
    const before = await quest.$('madeUpQuest.asked');
    check('it is asked anew each time', await quest.until('telepTest.menu.asks.visible', 6000) && (await quest.$('madeUpQuest.asked')) === before);
    await quest.$('madeUpQuest.refuses = true');
    await answer(0.25);
    check('without its cameras, the wearer is told where to look', await quest.until(`telepTest.mine.trouble && telepTest.readout.mesh.visible`, 3000));
    check('and the tablet that it’s off', await tablet.until(says('see-says', 'camera is off'), 3000), await tablet.text('see-says'));
    await quest.$('madeUpQuest.refuses = false');
    await worn.button('b-button');
    await press('mine');
    await worn.button('b-button');
    check('allowed on the page, the switch starts it', await tablet.until(seen));
    await tablet.page.send('Page.close');
    check('the tablet gone, the headset’s camera goes off', await quest.until('madeUpQuest.on === 0 && !telepTest.mine.on', 15000));
  },

  /** The two devices: they meet, one allows the other, what is sent, and to whom. */
  async devices({ check, device }) {
    const CODE = 'test-k3vd';
    const [camera, viewer] = await Promise.all([device('camera', { before: TABLET }), device('viewer', { before: HEADSET })]);

    // The first page.
    await Promise.all([camera.open(''), viewer.open('')]);
    check('a new code is offered', /^[a-z0-9]{4}-[a-z0-9]{4}$/.test(await viewer.$(`document.getElementById('code').value`)));
    await viewer.shoot('1-start');
    await viewer.choose('code', 'abc');
    await viewer.click('button[value=viewer]');
    check('a short code is refused', await viewer.until(says('start-error', '8 to 32')));
    await camera.choose('code', CODE);
    await viewer.choose('code', 'TEST K3VD');
    await Promise.all([camera.click('button[value=camera]'), viewer.click('button[value=viewer]')]);
    check('the camera shows its code', await camera.until(says('camera-code', CODE)));
    check('the camera waits to be started', (await camera.text('camera-status')) === 'The camera is off.' && (await camera.$(`document.getElementById('preview').srcObject === null`)));
    check('the headset looks for it', await viewer.until(says('viewer-status', 'Looking for a camera')));

    // The camera is started, and asked.
    await camera.click('#camera-toggle');
    check('the camera starts', await camera.until(`document.getElementById('preview').videoWidth > 0`), await camera.text('camera-status'));
    check('its cameras are listed', await camera.until(`document.getElementById('camera-list').options.length >= 1 && document.getElementById('camera-list').value`));
    check('the headset asks', await camera.until(says('viewers', 'wants to watch')));
    check('and is told to wait for Allow', await viewer.until(says('viewer-status', 'Tap Allow')));
    await sleep(700);
    check('nothing is sent before that', await camera.$(`Object.values([...telepTest.viewers.keys()].map((id) => telepTest.link.connection(id))).every((pc) => pc.getSenders().every((s) => !s.track))`));
    await camera.shoot('2-asked');
    await camera.click('#viewers button.main');
    check('allowed, the picture arrives', await viewer.until(`telepTest.feed.ready && telepTest.screen.picture.visible`), await viewer.text('viewer-status'));
    check('and the sound', await viewer.until(`telepTest.speaker.srcObject?.getAudioTracks().length === 1 && !telepTest.speaker.paused && telepTest.speaker.currentTime > 0`));
    check('picture and sound are separate streams', await viewer.$(`telepTest.feed.video.srcObject !== telepTest.speaker.srcObject && telepTest.feed.video.srcObject.getTracks().length === 1`));
    check('in full size within 3 s', await viewer.until(`telepTest.feed.video.videoWidth === 1920 && telepTest.feed.video.videoHeight === 1080`, 3000), await viewer.$(`[telepTest.feed.video.videoWidth, telepTest.feed.video.videoHeight]`));
    check('the numbers come', await viewer.until(`/Mbit/.test(telepTest.numbers) && /straight between/.test(telepTest.numbers)`), await viewer.$('telepTest.numbers'));
    check('with the delay', await viewer.until(`telepTest.feed.delay !== null`), await viewer.$('telepTest.feed.delay'));
    check('a device without AR isn’t offered 3D', await camera.$(`document.getElementById('depth').hidden && document.getElementById('depth-start').hidden`));
    check('the camera shows its numbers', await camera.until(`/Mbit/.test(document.querySelector('#viewers pre').textContent)`));
    console.log((await viewer.$('telepTest.numbers')).replace(/^/gm, '          headset  '));
    console.log((await camera.$(`document.querySelector('#viewers pre').textContent`)).replace(/^/gm, '          camera   '));
    await Promise.all([viewer.shoot('3-watching'), camera.shoot('4-sending')]);

    // The screen's angles are the lens's.
    const across = `(() => { const s = telepTest.screen; return 2 * Math.atan(s.picture.scale.x / 2 / s.distance) * 180 / Math.PI; })()`;
    check('life-size for the camera’s own lens, the ultrawide', await viewer.until(`Math.abs(${across} - 103.7) < 0.2`, 3000), await viewer.$(across));
    check('which the camera page knows', (await camera.$(`document.getElementById('lens-mm').value`)) === '13.6' && (await camera.$(says('lens-from', 'Known for this camera'))), await camera.text('lens-from'));
    await camera.choose('lens-mm', 12);
    check('a lens entered by hand is used', await viewer.until(`Math.abs(${across} - 110.5) < 0.2`, 3000), await viewer.$(across));
    await camera.click('#lens-auto');
    check('and given back', await viewer.until(`Math.abs(${across} - 103.7) < 0.2`, 3000), await viewer.$(across));
    await camera.choose('lens-mm', 14);
    await camera.$('window.lens = 0');
    await camera.choose('picture', '1080-60');
    check('another camera brings its own lens', await viewer.until(`Math.abs(${across} - 67.3) < 0.2`, 8000), await viewer.$(across));

    // Changes while it runs.
    await camera.choose('picture', '720');
    check('another picture size arrives without a break', await viewer.until(`telepTest.feed.video.videoWidth === 1280 && telepTest.feed.video.videoHeight === 720`), await viewer.$(`[telepTest.feed.video.videoWidth, telepTest.feed.video.videoHeight]`));
    const codecs = await camera.$(`[...document.getElementById('codec').options].map((o) => o.value).filter(Boolean)`);
    for (const codec of ['H264', 'VP9'].filter((c) => codecs.includes(c))) {
      await camera.choose('codec', codec);
      check(`${codec} is used when chosen`, await viewer.until(`telepTest.numbers.includes(${JSON.stringify(codec)})`, 8000), await viewer.$('telepTest.numbers'));
    }
    await camera.click('#microphone');
    check('the microphone turns off', await camera.until(`telepTest.sound.getAudioTracks().every((t) => !t.enabled)`));
    await sleep(200);
    const muted = await sending(camera, 500);
    check('and not even silence is sent, while the picture is', muted.sound === 0 && muted.picture > 0, muted);
    await camera.click('#microphone');
    check('and on again', await camera.until(`telepTest.sound.getAudioTracks().every((t) => t.enabled)`) && (await sending(camera, 500)).sound > 0);
    await viewer.click('#talk');
    check('the headset’s voice reaches the camera', await camera.until(`[...telepTest.viewers.values()].some((v) => v.voice?.srcObject && v.voice.currentTime > 0)`));
    await viewer.click('#talk');

    // A headset allowed once comes back by itself; one never met is asked about.
    check('the screen moves with you until someone says no, and the view isn’t locked', await viewer.$(`document.getElementById('move').checked && !document.getElementById('lock').checked`));
    await viewer.$(`document.getElementById('move').click()`);
    await viewer.open(`?as=viewer&room=${CODE}`);
    await viewer.until(`window.telepTest?.feed`);
    check('and that is remembered', await viewer.$(`!document.getElementById('move').checked && !document.getElementById('lock').checked`));
    await viewer.$(`document.getElementById('move').click()`);
    check('allowed once, a reloaded headset is let in', await viewer.until(`telepTest.feed?.ready`, 15000), await viewer.text('viewer-status'));
    // Nobody has touched the page since it loaded, so the browser keeps it silent until they do.
    check('its sound waits for a touch', await viewer.until(`!document.getElementById('unmute').hidden && telepTest.speaker.paused`, 4000));
    await viewer.click('#unmute');
    check('and plays after it', await viewer.until(`document.getElementById('unmute').hidden && !telepTest.speaker.paused && telepTest.speaker.currentTime > 0`, 4000));
    const stranger = await device('stranger', { host: 'localhost' });
    await stranger.open(`?as=viewer&room=${CODE}`);
    check('a stranger with the code is only asked about', await camera.until(says('viewers', 'wants to watch')) && (await stranger.until(says('viewer-status', 'Tap Allow'))));
    await camera.$(`[...document.querySelectorAll('#viewers button')].find((b) => b.textContent === 'Turn down').click()`);
    check('and can be turned down', await stranger.until(says('viewer-status', 'turned this device down')));
    check('without a picture', await stranger.$(`!telepTest.feed.ready && !telepTest.screen.picture.visible`));
    check('while the first still watches', await viewer.$(`telepTest.feed.ready && telepTest.screen.picture.visible`));
    await stranger.page.send('Page.close');

    // Sent away, the first has to ask again, and can be allowed again.
    const tap = (words) => camera.$(`[...document.querySelectorAll('#viewers button')].find((b) => b.textContent === '${words}').click()`);
    await tap('Stop sending');
    check('stopped, the headset loses the picture', await viewer.until(`!telepTest.screen.picture.visible && ${says('viewer-status', 'turned this device down')}`), await viewer.text('viewer-status'));
    check('and nothing is sent to it', await camera.until(`[...telepTest.viewers.keys()].every((id) => telepTest.link.connection(id).getSenders().every((s) => !s.track))`, 3000));
    await tap('Allow');
    check('allowed again at once, it comes back', await viewer.until(`telepTest.feed.ready && telepTest.screen.picture.visible`), await viewer.text('viewer-status'));
    await camera.$(`(() => { const tap = (words) => [...document.querySelectorAll('#viewers button')].find((b) => b.textContent === words).click(); tap('Stop sending'); tap('Allow'); tap('Stop sending'); })()`);
    await sleep(1500);
    check('three quick taps, ending in Stop: nothing is sent', await camera.$(`[...telepTest.viewers.keys()].every((id) => telepTest.link.connection(id).getSenders().every((s) => !s.track))`));
    check('and the headset shows nothing', await viewer.$(`!telepTest.screen.picture.visible && ${says('viewer-status', 'turned this device down')}`), await viewer.text('viewer-status'));
    await tap('Allow');
    check('one more Allow, and it is back', await viewer.until(`telepTest.feed.ready && telepTest.screen.picture.visible`), await viewer.text('viewer-status'));
    await tap('Stop sending');
    await viewer.open(`?as=viewer&room=${CODE}`);
    check('sent away, a reload has to ask again', await viewer.until(says('viewer-status', 'Tap Allow')), await viewer.text('viewer-status'));
    check('and is asked about first in the list', await camera.until(`document.querySelector('#viewers li').textContent.includes('wants to watch')`), await camera.text('viewers'));
    await tap('Allow');
    check('and is let in when allowed', await viewer.until(`telepTest.feed.ready && telepTest.screen.picture.visible`), await viewer.text('viewer-status'));
    check('silent once more', await viewer.until(`!document.getElementById('unmute').hidden && telepTest.speaker.paused`, 4000));
    await viewer.click('#enter-vr');
    check('until VR is entered, which is a touch too', await viewer.until(`telepTest.renderer.xr.isPresenting && !telepTest.speaker.paused && telepTest.speaker.currentTime > 0`, 4000));
    await viewer.$(`telepTest.renderer.xr.getSession().end()`);

    // Off means off, at the relay too. A page that left used to look for the others once more as they hung up. With a relay as far
    // off as real ones are, it agreed on a connection just before it was gone. They waited for that one, and didn't see it come back.
    for (const who of [camera, viewer]) await who.$(`(() => { window.said = 0; const { send } = WebSocket.prototype; WebSocket.prototype.send = function (data) { said += data.startsWith('["EVENT"'); setTimeout(() => send.call(this, data), 25); }; })()`);
    await camera.$(`said = 0; document.getElementById('camera-toggle').click()`);
    check('the camera stops', await camera.until(`document.getElementById('preview').srcObject === null && document.getElementById('camera-status').textContent === 'The camera is off.'`));
    check('and the headset says so', await viewer.until(`!telepTest.screen.picture.visible && ${says('viewer-status', 'Looking for a camera')}`), await viewer.text('viewer-status'));
    check('having left, it says nothing more at the relay', (await camera.$('said')) === 0, await camera.$('said'));
    await camera.click('#camera-toggle');
    check('started again, it is found again at once', await viewer.until(`telepTest.feed.ready && telepTest.screen.picture.visible`, 8000), await viewer.text('viewer-status'));
    await camera.$('window.lens = 2');
    await camera.choose('picture', '1080');
    check('the lens entered for the ultrawide was remembered', await camera.until(`document.getElementById('lens-mm').value === '14' && ${says('lens-from', 'As you set it')}`, 8000), await camera.$(`document.getElementById('lens-mm').value`));
  },

  /** The screen in VR: it moves with you, turns with the camera, and the controller's buttons. */
  async vr({ check, inVR }) {
    const { camera, viewer, button, stick, look } = await inVR('head-set1');
    await sleep(500);
    const where = `(() => { const g = telepTest.screen.group; return [g.position.x, g.position.y, g.position.z, g.rotation.y].map((n) => Math.round(n * 1000) / 1000); })()`;
    const before = await viewer.$(where);
    const head = await viewer.$(`[xr.position.x, xr.position.y, xr.position.z]`);
    check('the screen is placed at the head', head.every((n, i) => Math.abs(n - before[i]) < 0.005), { head, before });
    await viewer.shoot('5-vr');
    await look(0.6, 0, [0.2, 1.5, 0.1]);
    const at = (x, y, z, yaw) => `(() => { const w = ${where}; return [${[x, y, z, yaw]}].every((n, i) => Math.abs(n - w[i]) < 0.01); })()`;
    check('it moves with the head, and doesn’t turn with it', await viewer.until(at(0.2, 1.5, 0.1, before[3]), 3000), await viewer.$(where));
    await viewer.$(`document.getElementById('move').click()`);
    await viewer.$('xr.position.set(0.9, 1.7, 0.4)');
    await sleep(400);
    check('told not to move, it stays', await viewer.$(at(0.2, 1.5, 0.1, before[3])), await viewer.$(where));
    await viewer.$(`document.getElementById('move').click()`);
    check('and comes along again when told to', await viewer.until(at(0.9, 1.7, 0.4, before[3]), 3000), await viewer.$(where));
    await viewer.$('xr.position.set(0.2, 1.5, 0.1)');
    await button('trigger');
    check('the trigger brings it in front', await viewer.until(`Math.abs(telepTest.screen.group.rotation.y - 0.6) < 0.02 && Math.abs(telepTest.screen.group.position.x - 0.2) < 0.02`, 3000), await viewer.$(where));

    // The camera's device is turned: held upright, then 40° to the left, then tipped to look 20° down.
    const hold = (alpha, beta) => camera.$(`dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: ${alpha}, beta: ${beta}, gamma: 0 }))`);
    const points = `(() => { const d = telepTest.camera.position.clone().set(0, 0, -1).applyQuaternion(telepTest.screen.group.quaternion); return [Math.atan2(-d.x, -d.z), Math.asin(d.y)].map((n) => Math.round(n * 1800 / Math.PI) / 10); })()`;
    const pointsTo = (left, up) => `(() => { const [l, u] = ${points}; return Math.abs(l - ${left}) < 1 && Math.abs(u - ${up}) < 1; })()`;
    const faced = 34.4; // 0.6 radians
    await hold(100, 90);
    await sleep(500);
    check('lined up with the camera, the screen doesn’t jump', await viewer.$(pointsTo(faced, 0)), await viewer.$(points));
    const words = `Math.round(telepTest.readout.mesh.parent.rotation.y * 1800 / Math.PI) / 10`;
    await hold(110, 90);
    check('it turns a little as the camera does, while the words stay', (await viewer.until(pointsTo(faced + 10, 0), 3000)) && Math.abs((await viewer.$(words)) - faced) < 0.1, await viewer.$(words));
    await hold(140, 90);
    check('and farther, and the words come after', (await viewer.until(pointsTo(faced + 40, 0), 3000)) && Math.abs((await viewer.$(words)) - faced - 20) < 0.5, await viewer.$(words));
    await hold(140, 70);
    check('and looks down as it does', await viewer.until(pointsTo(faced + 40, -20), 3000), await viewer.$(points));
    await viewer.shoot('6-vr-turned');
    await viewer.$(`document.getElementById('lock').click()`);
    check('locked, it comes before you, level', await viewer.until(pointsTo(faced, 0), 1000), await viewer.$(points));
    const strays = viewer.$(`new Promise((done) => { const q = telepTest.screen.group.quaternion, front = q.clone().set(0, Math.sin(0.3), 0, Math.cos(0.3)), end = performance.now() + 1500; let most = 0; const look = () => { most = Math.max(most, (q.angleTo(front) * 180) / Math.PI); performance.now() < end ? requestAnimationFrame(look) : done(most); }; look(); })`);
    await hold(60, 100);
    await sleep(300);
    await hold(100, 90);
    const strayed = await strays;
    check('and stays there, but for a few degrees, whatever the camera does', strayed > 1 && strayed < 4.7, strayed);
    check('and comes back', await viewer.until(pointsTo(faced, 0), 4000), await viewer.$(points));
    // Kept in front of you as you turn, too: once you look past it, not while you look at it.
    await viewer.$(`document.getElementById('lock').click()`);
    await viewer.$(`document.getElementById('stay').click()`);
    check('to stay before you it is locked, too', await viewer.$(`document.getElementById('lock').checked && document.getElementById('stay').checked`));
    check('and is where it was', await viewer.until(pointsTo(faced, 0), 2000), await viewer.$(points));
    await look(0.6 + 0.3, -0.4);
    await sleep(900);
    check('you look at its edge, and it stays', await viewer.$(pointsTo(faced, 0)), await viewer.$(points));
    await look(0.6 + 1.4, 0);
    check('you turn away, and it comes after you', await viewer.until(`(() => { const [l, u] = ${points}; return Math.abs(l - ${faced + 80.2}) < 2.5 && Math.abs(u) < 2.5; })()`, 2500), await viewer.$(points));
    const its = `(() => { const q = telepTest.readout.mesh.parent.quaternion; return Math.round((q.angleTo(telepTest.screen.group.quaternion) * 1800) / Math.PI) / 10; })()`;
    check('and so do the words', (await viewer.$(its)) < 1, await viewer.$(its));
    await hold(60, 100);
    await sleep(300);
    check('wherever the camera is turned', await viewer.$(`(() => { const [l, u] = ${points}; return Math.hypot(l - ${faced + 80.2}, u) < 7; })()`), await viewer.$(points));
    await look(0.6 + 1.4, 0.5);
    check('you look up, and it comes before its top edge is below you', await viewer.until(`Math.abs(${points}[1] - 28.6) < 2.5`, 2500), await viewer.$(points));
    await look(0.6 + 1.4, -0.5);
    check('and down again, only until it’s level for a glance at your hands', await viewer.until(`Math.abs(${points}[1]) < 2.5`, 2500), await viewer.$(points));
    await look(0.6 + 1.4, 1);
    check('leaning back, you have it above you', await viewer.until(`Math.abs(${points}[1] - 57.3) < 2.5`, 2500), await viewer.$(points));
    await look(0.6 + 1.4, 0.3);
    await button('trigger');
    check('the trigger puts it just where you look', await viewer.until(`Math.abs(${points}[1] - 17.2) < 1`, 1500), await viewer.$(points));
    await hold(100, 90);
    await look(0.6);
    await sleep(500);
    await viewer.$(`document.getElementById('lock').click()`);
    check('let go of, it doesn’t stay before you either', await viewer.$(`!document.getElementById('lock').checked && !document.getElementById('stay').checked`));
    await button('trigger');
    check('the trigger lines them up again', await viewer.until(pointsTo(faced, 0), 3000), await viewer.$(points));

    await viewer.$(`(() => { const a = -0.8; xr.quaternion.set(0, Math.sin(a / 2), 0, Math.cos(a / 2)); xr.recenter(); })()`);
    const aligned = `(() => { const s = telepTest.screen.group.rotation.y, d = telepTest.camera.getWorldDirection(telepTest.camera.position.clone()); return Math.abs(Math.sin((Math.atan2(-d.x, -d.z) - s) / 2)); })()`;
    await sleep(400);
    check('the headset’s own recentring brings it along', await viewer.until(`${aligned} < 0.02`, 3000), await viewer.$(aligned));
    await stick(0, -1);
    check('the stick makes it larger', await viewer.until(`telepTest.screen.size > 1.2`, 3000));
    await stick(1, 0);
    check('and farther', await viewer.until(`telepTest.screen.distance > 4.5`, 3000));
    await stick(0, 0);
    await button('a-button');
    check('A puts it back to life-size, where it was', await viewer.$(`telepTest.screen.size === 1 && telepTest.screen.distance === 4`), await viewer.$('[telepTest.screen.size, telepTest.screen.distance]'));
    await button('squeeze');
    check('the grip shows the numbers', await viewer.until(`telepTest.readout.mesh.visible`, 3000));
    await viewer.shoot('7-vr-numbers');
    await button('squeeze');
    check('and hides them', await viewer.until(`!telepTest.readout.mesh.visible`, 3000));
  },

  /** The menu in VR, the picture pinned to a table, and bare hands. */
  async pin({ check, inVR, browser }) {
    // The microphone was allowed before, as the menu can't ask for it.
    await browser.send('Browser.grantPermissions', { origin: `http://127.0.0.1:${port}`, permissions: ['audioCapture', 'videoCapture'] });
    const { camera, viewer, set, button, stick, look, pointAt } = await inVR('pinn-ed11');
    await sleep(500);
    /** Where something on the menu is, a part of the way along it. */
    const onMenu = (id, along = 0.5) => `(() => { const p = telepTest.menu.panel, e = p.get('${id}'); return p.mesh.localToWorld(p.mesh.position.clone().set(((e.x + e.w * ${along}) / p.w - 0.5) * p.width, (0.5 - (e.y + e.h / 2) / p.h) * p.height, 0)); })()`;
    const press = async (id, along) => {
      await pointAt(onMenu(id, along));
      await button('trigger');
    };
    const label = (id) => viewer.$(`(({ label, text }) => label ?? text)(telepTest.menu.panel.get('${id}'))`);
    const ticked = (id) => viewer.$(`document.getElementById('${id}').checked`);
    /** Which way a place is from the head: degrees to the left and up, and how far. */
    const from = (place) => viewer.$(`(() => { const p = ${place}, d = p.clone().set(p.x - xr.position.x, p.y - xr.position.y, p.z - xr.position.z); return [Math.atan2(-d.x, -d.z) * 180 / Math.PI, Math.asin(d.y / d.length()) * 180 / Math.PI, d.length()]; })()`);
    const middle = `telepTest.menu.panel.mesh.getWorldPosition(telepTest.camera.position.clone())`;

    await look(0.5);
    await button('b-button');
    const [left, up, off] = await from(middle);
    check('B opens the menu before you', (await viewer.$('telepTest.menu.open')) && Math.abs(left - 28.6) < 1 && Math.abs(up + 11.3) < 1 && Math.abs(off - 0.816) < 0.01, [left, up, off]);
    check('which knows the camera’s state', /^Watching /.test(await label('status')), await label('status'));
    await pointAt(onMenu('move'));
    await viewer.shoot('8-vr-menu');
    await press('move');
    check('a switch pressed there is off on the page too', (await label('move')) === 'Moves with me: off' && !(await ticked('move')), await label('move'));
    await press('move');
    await press('stay');
    check('kept in front of you, it’s locked as well', (await label('stay')) === 'Stay in front: on' && (await label('lock')) === 'Locked view: on', [await label('stay'), await label('lock')]);
    await press('lock');
    check('and not without', (await label('stay')) === 'Stay in front: off' && (await label('lock')) === 'Locked view: off', [await label('stay'), await label('lock')]);
    await press('lock');
    check('and on again, and the other one too', (await ticked('move')) && (await ticked('lock')) && (await label('lock')) === 'Locked view: on', await label('lock'));
    await press('lock');

    await pointAt(onMenu('size', 0.8));
    await set('trigger', 1);
    const large = await viewer.$('telepTest.screen.size');
    await pointAt(onMenu('size', 0.3));
    const small = await viewer.$('telepTest.screen.size');
    await set('trigger', 0);
    await pointAt(onMenu('size', 0.6));
    check('a slider goes with the pointer while held', Math.abs(large - 0.25 * 8 ** 0.8) < 0.02 && Math.abs(small - 0.25 * 8 ** 0.3) < 0.02, [large, small]);
    check('and not once let go', (await viewer.$('telepTest.screen.size')) === small);
    check('the page’s own slider agrees', await viewer.until(`document.getElementById('size').value === '${Math.round(small * 100)}'`, 2000), await viewer.$(`document.getElementById('size').value`));
    await press('distance', 0.75);
    check('the distance slides', Math.abs((await viewer.$('telepTest.screen.distance')) - 20 ** 0.75) < 0.2, await label('distanceSays'));
    await press('usual');
    check('and both go back to life-size', (await viewer.$('telepTest.screen.size === 1 && telepTest.screen.distance === 4')) && (await label('sizeSays')) === 'Size: life-size', await label('sizeSays'));
    await press('sound');
    check('the sound turns off', (await viewer.$('telepTest.speaker.muted')) && !(await ticked('sound')));
    await press('sound');
    await press('volume', 0.5);
    check('and on, at half its volume', await viewer.$('!telepTest.speaker.muted && Math.abs(telepTest.speaker.volume - 0.5) < 0.03'), await viewer.$('telepTest.speaker.volume'));
    await press('talk');
    check('you can talk back', await camera.until(`[...telepTest.viewers.values()].some((v) => v.voice?.srcObject && v.voice.currentTime > 0)`, 5000), await label('talk'));
    await press('talk');
    await press('numbers');
    check('the numbers show', await viewer.until('telepTest.readout.mesh.visible', 2000));
    await press('numbers');

    // It stays where it opened as you look about, and a miss does nothing.
    const faces = await viewer.$('telepTest.screen.group.rotation.y');
    await look(0.1);
    check('the menu doesn’t turn with your head', Math.abs((await from(middle))[0] - 28.6) < 1, await from(middle));
    await pointAt('({ x: 5, y: 2, z: 5 })');
    await button('trigger');
    check('beside it, a press does nothing', (await viewer.$('telepTest.menu.open')) && (await viewer.$('telepTest.screen.group.rotation.y')) === faces);
    await press('front');
    check('it puts the screen in front of you', await viewer.until('Math.abs(telepTest.screen.group.rotation.y - 0.1) < 0.02', 2000), await viewer.$('telepTest.screen.group.rotation.y'));
    await press('close');
    check('and closes', !(await viewer.$('telepTest.menu.open')));
    await look(0, -0.9);
    await button('b-button');
    check('opened looking down, it is lower, but clear of your hands', Math.abs((await from(middle))[1] + 26.2) < 1, await from(middle));

    // Pinned to a table, 45° down from the hand.
    const spot = `telepTest.screen.group.position.toArray()`;
    const table = '({ x: xr.position.x + 0.2, y: xr.position.y - 1.35, z: xr.position.z - 1 })';
    await press('size', 0.5);
    const sized = await viewer.$('telepTest.screen.size');
    await press('pin');
    check('to pin, the menu makes way, and says how', await viewer.$('!telepTest.menu.open && telepTest.hands.pinned && telepTest.readout.mesh.visible && /trigger/.test(telepTest.hands.hint)'), await viewer.$('telepTest.hands.hint'));
    await pointAt(table);
    const hangs = await viewer.$(spot);
    check('the picture hangs on the pointer, at the height of a table', Math.abs(hangs[1] - 0.72) < 0.005, hangs);
    await viewer.shoot('9-vr-pinning');
    await stick(1, 0);
    await sleep(400);
    await stick(0, 0);
    await viewer.frames();
    const lower = await viewer.$(spot);
    check('the stick moves it along the ray', lower[1] < 0.65 && Math.abs(lower[0] - hangs[0]) < 0.005, lower);
    await button('b-button');
    check('B is never mind: it is around you as before, and the menu is back', await viewer.$(`!telepTest.hands.pinned && telepTest.menu.open && telepTest.screen.size === ${sized} && telepTest.screen.group.position.distanceTo(xr.position) < 0.005`), await viewer.$(spot));
    await press('pin');
    await pointAt(table);
    await button('trigger');
    const pinned = await viewer.$(spot);
    check('the trigger leaves it there', (await viewer.$('telepTest.hands.pinned && !telepTest.hands.hint')) && Math.abs(pinned[1] - 0.72) < 0.005, pinned);
    const towardsYou = `(() => { const g = telepTest.screen.group, n = g.position.clone().set(0, 0, 1).applyQuaternion(g.quaternion); return n.dot(g.position.clone().set(xr.position.x, xr.position.y, xr.position.z).sub(g.position).normalize()); })()`;
    check('facing you', (await viewer.$(towardsYou)) > 0.9999, await viewer.$(towardsYou));
    await look(0, -0.8);
    await viewer.shoot('10-vr-pinned');
    await viewer.$('xr.position.set(xr.position.x + 0.5, xr.position.y, xr.position.z)');
    await camera.$(`dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 150, beta: 80, gamma: 0 }))`);
    await sleep(300);
    check('it stays, wherever you go and the camera turns', JSON.stringify(await viewer.$(spot)) === JSON.stringify(pinned), await viewer.$(spot));

    // Dragged by its upper right corner.
    const part = (u, v) => `telepTest.screen.picture.localToWorld(telepTest.camera.position.clone().set(${u} - 0.5, ${v} - 0.5, 0))`;
    /** How far that part is off the controller's ray, m. */
    const offRay = (u, v) => viewer.$(`(() => { telepTest.screen.group.updateMatrixWorld(true); const c = xr.controllers.right, p = ${part(u, v)}.sub(c.position), way = p.clone().set(0, 0, -1).applyQuaternion(c.quaternion); return p.sub(way.multiplyScalar(p.dot(way))).length(); })()`);
    await pointAt(part(0.9, 0.85));
    await set('trigger', 1);
    await pointAt(`(() => { const p = ${part(0.9, 0.85)}; p.x += 0.4; p.y += 0.1; return p; })()`);
    const dragged = await viewer.$(spot);
    check('held, it goes with the pointer', dragged[0] - pinned[0] > 0.15 && (await offRay(0.9, 0.85)) < 0.001, { dragged, off: await offRay(0.9, 0.85) });
    check('and turns to face you', (await viewer.$(towardsYou)) > 0.9999, await viewer.$(towardsYou));
    await stick(0, -1);
    check('the stick makes it larger', await viewer.until('telepTest.screen.across > 0.75', 3000), await viewer.$('telepTest.screen.across'));
    await stick(0, 0);
    await viewer.frames();
    check('and it is still held by the same corner', (await offRay(0.9, 0.85)) < 0.001, await offRay(0.9, 0.85));
    await set('trigger', 0);
    const left2 = await viewer.$(spot);
    await pointAt('({ x: 5, y: 2, z: 5 })');
    await button('trigger');
    check('let go, it stays, whatever is pressed elsewhere', JSON.stringify(await viewer.$(spot)) === JSON.stringify(left2), await viewer.$(spot));

    // The headset recentres: other numbers for the same place in the room.
    await look(0.7);
    const seen = `(() => { const { group } = telepTest.screen, h = group.clone(false); h.position.set(xr.position.x, xr.position.y, xr.position.z); h.quaternion.set(xr.quaternion.x, xr.quaternion.y, xr.quaternion.z, xr.quaternion.w); h.updateMatrixWorld(true); group.updateMatrixWorld(); return h.matrixWorld.invert().multiply(group.matrixWorld).toArray(); })()`;
    const seenBefore = await viewer.$(seen);
    await viewer.$('xr.recenter()');
    await sleep(500);
    const seenAfter = await viewer.$(seen);
    check('recentring leaves it where it is in the room', (await viewer.$('telepTest.hands.pinned')) && seenAfter.every((n, i) => Math.abs(n - seenBefore[i]) < 0.002) && JSON.stringify(await viewer.$(spot)) !== JSON.stringify(left2), { seenBefore, seenAfter });

    await button('b-button');
    await viewer.shoot('11-vr-pinned-menu');
    check('pinned, the menu offers what goes with that', (await label('pin')) === 'Back around me' && /^Size: \d+ cm$/.test(await label('sizeSays')) && (await viewer.$(`['move', 'lock', 'stay', 'front'].every((id) => telepTest.menu.panel.get(id).disabled) && telepTest.menu.panel.get('distance').hidden`)), await label('sizeSays'));
    await press('usual');
    check('its usual size too', (await viewer.$('telepTest.screen.across')) === 0.6, await viewer.$('telepTest.screen.across'));
    const around = `!telepTest.hands.pinned && telepTest.screen.group.position.distanceTo(xr.position) < 0.005 && telepTest.screen.size === ${sized}`;
    await press('pin');
    check('and brings it back around you, as large as it was', await viewer.$(around), await viewer.$(spot));
    await press('pin');
    await pointAt(table);
    await button('trigger');
    await button('a-button');
    check('A brings it back as well', await viewer.$(around), await viewer.$(spot));

    // Bare hands have a button in the room for the menu.
    await look(0);
    await viewer.$(`xr.primaryInputMode = 'hand'`);
    check('with bare hands, a Menu button shows', await viewer.until('telepTest.menu.opener.visible', 3000));
    const opener = 'telepTest.menu.opener.mesh.getWorldPosition(telepTest.camera.position.clone())';
    const hand = async (id, value, side = 'right') => {
      await viewer.$(id === 'pinch' ? `xr.hands.${side}.updatePinchValue(${value})` : `xr.hands.${side}.updateGestureButton('${id}', ${value})`);
      await viewer.frames();
    };
    const pinch = async () => {
      await hand('pinch', 1);
      await hand('pinch', 0);
    };
    await pointAt(opener, 'xr.hands.right');
    await viewer.shoot('12-vr-bare');
    await pinch();
    check('and a pinch on it opens the menu', await viewer.$('telepTest.menu.open && !telepTest.menu.opener.visible'));
    await hand('menu', 1, 'left');
    await hand('menu', 0, 'left');
    check('the left hand’s own menu gesture closes it', !(await viewer.$('telepTest.menu.open')));
    for (const id of ['menu', 'swipe-left', 'swipe-right']) {
      await hand(id, 1);
      await hand(id, 0);
    }
    check('the right hand’s gestures do nothing', !(await viewer.$('telepTest.menu.open')));
    await pointAt(opener, 'xr.hands.right');
    await pinch();
    await pointAt(onMenu('pin'), 'xr.hands.right');
    await pinch();
    check('a hand is told to pinch', /pinch/.test(await viewer.$('telepTest.hands.hint')), await viewer.$('telepTest.hands.hint'));
    await pointAt(table, 'xr.hands.right');
    await pinch();
    check('and pins it too', (await viewer.$('telepTest.hands.pinned && !telepTest.hands.hint')) && Math.abs((await viewer.$(spot))[1] - 0.72) < 0.005, await viewer.$(spot));
    await look(0, -0.7);
    await viewer.shoot('13-vr-bare-pinned');
    check('then the Menu button is below the picture', await viewer.$(`telepTest.menu.opener.visible && telepTest.menu.opener.mesh.parent === telepTest.screen.group && telepTest.menu.opener.mesh.position.y < 0`));
    await pointAt(opener, 'xr.hands.right');
    await pinch();
    check('where a pinch opens the menu', await viewer.$('telepTest.menu.open'));
    await viewer.$(`xr.primaryInputMode = 'controller'`);
    check('with controllers it is gone', await viewer.until('!telepTest.menu.opener.visible', 2000));

    await press('leave');
    check('VR ends from the menu, and the page is itself again', await viewer.until(`!telepTest.renderer.xr.isPresenting && document.getElementById('enter-vr').textContent === 'Enter VR' && !telepTest.menu.open && !telepTest.hands.pinned`));
    await sleep(300);
    await viewer.shoot('14-after-vr');
    await viewer.click('#enter-ar');
    check('it shows in your own room', await viewer.until(`telepTest.renderer.xr.isPresenting && telepTest.scene.background === null`), await viewer.text('viewer-note'));
    await viewer.$(`telepTest.renderer.xr.getSession().end()`);
    check('and leaves it', await viewer.until(`!telepTest.renderer.xr.isPresenting`));
  },

  /**
   * The hardest thing to get right: while the camera is turned about, what it sees must stay where it
   * is. A made-up camera swings from side to side in a room of grey patches with one white disc straight
   * ahead, its motion sensor saying so, and hands over each frame 60 ms late, as a real one would. Then
   * the disc's direction in the headset's room is measured with each frame.
   */
  async swing({ check, inVR }) {
    const LATE = 60;
    const tan = (Math.hypot(36, 24) * 0.8) / 2 / 13.6; // of half the angle across, for the Tab S7's ultrawide
    const swinging = `if (location.protocol.startsWith('http')) {
      const W = 1280, H = 720, f = W / 2 / ${tan}, R = Math.PI / 180;
      const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H }), g = canvas.getContext('2d');
      const pose = (ms) => [30 * Math.sin(ms / 640) , 8 * Math.sin(ms / 400)]; // left and up, degrees
      const some = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
      const patches = Array.from({ length: 70 }, (_, i) => [(some(i, 1) - 0.5) * 3.4, (some(i, 2) - 0.5) * 1.6, 20 + some(i, 3) * 60, 'rgb(' + Array(3).fill(40 + Math.floor(some(i, 4) * 100)).join() + ')']);
      const draw = () => {
        const [yaw, pitch] = pose(performance.now() - ${LATE}).map((a) => a * R);
        const see = (left, up) => { const x = -Math.sin(left - yaw) * Math.cos(up), z = -Math.cos(left - yaw) * Math.cos(up), y = Math.sin(up); return [x, y * Math.cos(pitch) + z * Math.sin(pitch), z * Math.cos(pitch) - y * Math.sin(pitch)]; };
        const at = ([x, y, z]) => [W / 2 - (f * x) / z, H / 2 + (f * y) / z];
        g.fillStyle = '#223'; g.fillRect(0, 0, W, H);
        for (const [left, up, size, colour] of patches) { const p = see(left, up); if (p[2] > -0.15) continue; const [x, y] = at(p); g.fillStyle = colour; g.fillRect(x - size / 2, y - size / 2, size, size); }
        g.fillStyle = '#fff'; g.beginPath(); g.arc(...at(see(0, 0)), 16, 0, 7); g.fill();
      };
      navigator.mediaDevices.getUserMedia = async () => { draw(); setInterval(draw, 1000 / 30); return canvas.captureStream(30); };
      setInterval(() => { const [left, up] = pose(performance.now()); dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: (left + 483) % 360, beta: 90 + up, gamma: 0 })); }, 16);
    }`;
    const { viewer } = await inVR('swin-ging', { before: swinging, size: { width: 480, height: 360 } });
    check('turned about, the camera’s timing is learned', await viewer.until(`telepTest.lag !== null`, 15000));
    await sleep(4000); // and settles
    await viewer.$(`(() => {
      const T = telepTest, draw = T.renderer.render.bind(T.renderer), g = Object.assign(document.createElement('canvas'), { width: 320, height: 180 }).getContext('2d', { willReadFrequently: true });
      const where = (q, x, y) => { const d = T.camera.position.clone().set(x, y, -1).normalize().applyQuaternion(q); return [Math.atan2(-d.x, -d.z), Math.asin(d.y)].map((a) => (a * 180) / Math.PI); };
      window.timed = []; window.untimed = [];
      let seen = -1;
      T.renderer.render = (...a) => {
        draw(...a);
        if (T.feed.frame === seen || a[1] !== T.camera) return;
        seen = T.feed.frame;
        g.drawImage(T.feed.video, 0, 0, 320, 180);
        const p = g.getImageData(0, 0, 320, 180).data;
        let n = 0, sx = 0, sy = 0;
        for (let i = 0; i < p.length; i += 4) if (p[i] > 200) { n++; sx += (i / 4) % 320; sy += Math.floor(i / 1280); }
        if (n < 8) return;
        const at = [((sx / n + 0.5) / 160 - 1) * ${tan}, ((1 - (sy / n + 0.5) / 90) * ${tan} * 9) / 16];
        const q = T.screen.group.quaternion;
        timed.push(where(q, ...at));
        untimed.push(where(q.clone().fromArray([...T.cameras.values()][0].turns.at(1e12)), ...at));
      };
    })()`);
    await sleep(6000);
    // How far it was off its own middle place, in degrees, left or right: 19 frames in 20, and the worst.
    const [timed, untimed] = await viewer.$(`[timed, untimed].map((all) => { const a = all.map((r) => r[0]).sort((x, y) => x - y); const off = a.map((x) => Math.abs(x - a[a.length >> 1])).sort((x, y) => x - y); return { most: off[Math.floor(off.length * 0.95)], worst: off.at(-1), frames: off.length }; })`);
    check('what it sees stays put meanwhile, to within a degree', timed.most < 1 && timed.frames > 100, timed);
    check('which it wouldn’t without the timing', untimed.most > 2, untimed);
    const shown = ({ most, worst }) => `${most.toFixed(2)}° (worst ${worst.toFixed(2)}°)`;
    console.log(`          off by ${shown(timed)}; without the timing by ${shown(untimed)}; lag ${Math.round(await viewer.$('telepTest.lag'))} ms`);
  },

  /**
   * In 3D: the picture, the depth and the camera's place are sent together, and each thing in the room
   * is seen where it is, from wherever the head is and while the camera is carried about.
   */
  async deep({ check, inVR }) {
    const { camera, viewer, button, stick, look } = await withAR(inVR, 'deep-room');
    const label = (id) => viewer.$(`(({ label, text }) => label ?? text)(telepTest.menu.panel.get('${id}'))`);
    await camera.until(`!document.getElementById('depth').hidden`);
    await camera.click('#depth-toggle');
    if (!check('a tablet sends in 3D', await viewer.until(IN_3D), await viewer.text('viewer-status'))) return;

    /**
     * For so many of the headset's pictures, how far each mark is seen from where it is, in degrees: from
     * the eye, through the pixels it's drawn on. And how far the camera was off the head, m.
     */
    const marks = await camera.$('madeUp.MARKS');
    const measure = (count = 40) => viewer.$(`new Promise((done) => {
      const T = telepTest, { renderer } = T, gl = renderer.getContext(), V = T.camera.position.constructor;
      const draw = Object.hasOwn(renderer, 'plain') ? renderer.plain : (renderer.plain = renderer.render.bind(renderer));
      const off = ${JSON.stringify(marks)}.map(({ name, at, colour }) => ({ name, at, colour, all: [] })), away = [];
      let n = ${count};
      renderer.render = (scene, camera) => {
        draw(scene, camera);
        if (camera !== T.camera) return;
        const eye = renderer.xr.getCamera().cameras[0], [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
        const was = gl.getParameter(gl.FRAMEBUFFER_BINDING), p = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
        gl.bindFramebuffer(gl.FRAMEBUFFER, was);
        const { spot, q } = T.stage.standing, turn = T.camera.quaternion.clone().fromArray(q), begins = new V(...spot);
        const inRoom = (at) => new V(...at).applyQuaternion(turn).add(begins);
        away.push(inRoom(T.relief.seen.at).distanceTo(new V(xr.position.x, xr.position.y, xr.position.z)));
        for (const { at, colour, all } of off) {
          let m = 0, x = 0, y = 0;
          for (let i = 0; i < p.length; i += 4) if (colour.every((c, k) => (c ? p[i + k] > 165 : p[i + k] < 95))) { m++; x += (i / 4) % w; y += Math.floor(i / 4 / w); }
          if (m < 12) continue;
          const seen = new V(((x / m + 0.5) / w) * 2 - 1, ((y / m + 0.5) / h) * 2 - 1, 0.5).unproject(eye), from = new V().setFromMatrixPosition(eye.matrixWorld);
          all.push((seen.sub(from).angleTo(inRoom(at).sub(from)) * 180) / Math.PI);
        }
        if (--n > 0) return;
        finish();
      };
      const late = setTimeout(() => finish(), 6000);
      const finish = () => {
        clearTimeout(late);
        renderer.render = draw;
        const of = (all) => { const a = all.toSorted((x, y) => x - y); return { most: a[Math.floor(a.length * 0.95)], worst: a.at(-1), seen: a.length }; };
        done({ marks: Object.fromEntries(off.map(({ name, all }) => [name, of(all)])), away: Math.max(...away) });
      };
    })`);
    /** With the camera and the head at rest: how much of the scene is another colour with the next picture, in percent. */
    const flicker = (count = 40) => viewer.$(`new Promise((done) => {
      const T = telepTest, { renderer } = T, gl = renderer.getContext(), draw = (renderer.plain ??= renderer.render.bind(renderer));
      const shares = [];
      let was = null, last = null;
      const finish = () => { clearTimeout(late); renderer.render = draw; shares.sort((a, b) => a - b); done({ usual: shares[shares.length >> 1], pictures: shares.length }); };
      const late = setTimeout(finish, 6000);
      renderer.render = (scene, camera) => {
        draw(scene, camera);
        if (camera !== T.camera || T.relief.seen === last) return;
        last = T.relief.seen;
        const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight], p = new Uint8Array(w * h * 4), bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
        gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
        if (was) {
          let changed = 0, scene = 0;
          for (let i = 0; i < p.length; i += 4) { if (p[i] + p[i + 1] + p[i + 2] > 90 || was[i] + was[i + 1] + was[i + 2] > 90) scene++; if (Math.abs(p[i] - was[i]) + Math.abs(p[i + 1] - was[i + 1]) + Math.abs(p[i + 2] - was[i + 2]) > 60) changed++; }
          shares.push((100 * changed) / scene);
        }
        was = p;
        if (shares.length >= ${count}) finish();
      };
    })`);
    /**
     * For so many pictures, how far the post's right side is from where it is, in degrees: in each row, where its
     * colour ends, against its corners. (Of the left face the tablet sees a sliver, a cell or two of its depth.)
     * And how many points beside the post have its colour too, %.
     */
    const outline = (count = 20) => viewer.$(`new Promise((done) => {
      const T = telepTest, { renderer } = T, gl = renderer.getContext(), V = T.camera.position.constructor, draw = (renderer.plain ??= renderer.render.bind(renderer));
      const off = [];
      let n = 0, last = null, beyond = 0, looked = 0;
      const finish = () => { clearTimeout(late); renderer.render = draw; off.sort((a, b) => a - b); done({ usual: off[off.length >> 1], most: off[Math.floor(off.length * 0.95)], far: (100 * off.filter((d) => d > 0.3).length) / off.length, rows: off.length, smeared: (100 * beyond) / looked }); };
      const late = setTimeout(finish, 6000);
      renderer.render = (scene, camera) => {
        draw(scene, camera);
        if (camera !== T.camera || T.relief.seen === last) return;
        last = T.relief.seen;
        const eye = renderer.xr.getCamera().cameras[0], [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight], p = new Uint8Array(w * h * 4), was = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
        gl.bindFramebuffer(gl.FRAMEBUFFER, was);
        const { spot, q } = T.stage.standing, turn = T.camera.quaternion.clone().fromArray(q), begins = new V(...spot);
        const on = (at) => { const a = new V(...at).applyQuaternion(turn).add(begins).project(eye); return [((a.x + 1) / 2) * w, ((a.y + 1) / 2) * h]; };
        const sides = [[0.1, -1.7], [0.1, -1.4], [0.4, -1.7], [0.4, -1.4]].map(([x, z]) => [on([x, -0.45, z]), on([x, 0.27, z])]);
        const degrees = (points) => (Math.atan(Math.abs(points) / (eye.projectionMatrix.elements[0] * w / 2)) * 180) / Math.PI;
        for (let y = Math.ceil(Math.max(...sides.map(([low]) => low[1]))); y + 1 < Math.min(...sides.map(([, high]) => high[1])); y++) {
          const at = sides.map(([[x0, y0], [x1, y1]]) => x0 + ((x1 - x0) * (y + 0.5 - y0)) / (y1 - y0)), [left, right] = [Math.min(...at), Math.max(...at)];
          const its = (x) => { const i = 4 * (y * w + x); return p[i] > p[i + 2] + 15 || p[i + 1] > p[i + 2] + 60; };
          let end = Math.round((left + right) / 2);
          while (end < right + 60 && its(end)) end++;
          off.push(degrees(end - right));
          for (let x = Math.round(left - 40); x < right + 40; x++) if (x < left - 4 || x > right + 4) { looked++; if (its(x)) beyond++; }
        }
        if (++n >= ${count}) finish();
      };
    })`);
    const shown = ({ marks: m }) => Object.entries(m).map(([name, { most, worst }]) => `${name} ${most?.toFixed(2)}° (worst ${worst?.toFixed(2)}°)`).join(', ');
    const right = ({ marks: m }, by) => Object.values(m).every(({ most, seen }) => seen > 20 && most < by);

    await button('trigger');
    await sleep(300);
    const ahead = await measure();
    check('each thing is seen where it is, while the camera is carried about', right(ahead, 0.4), ahead);
    const head = await viewer.$('[xr.position.x, xr.position.y, xr.position.z]');
    await look(0.12, 0, [head[0] + 0.35, head[1] + 0.1, head[2] - 0.2]);
    await sleep(200);
    const aside = await measure();
    check('and from a step to the side, where it looks different', right(aside, 0.6), aside);
    await viewer.shoot('16-3d-from-the-side');
    const carriedOn = await outline(40);
    console.log(`          the post's side, while the camera is carried about: off by ${carriedOn.usual?.toFixed(2)}°, 95% by at most ${carriedOn.most?.toFixed(2)}°; ${carriedOn.smeared?.toFixed(1)}% smeared`);
    await viewer.$(`document.getElementById('deep').click()`);
    await sleep(200);
    const flat = await measure();
    check('which it is only in 3D', Object.values(flat.marks).some(({ most }) => most > 3) && (await viewer.$('telepTest.relief.mesh.visible')), flat);
    await viewer.shoot('17-3d-switched-off');
    await viewer.$(`document.getElementById('deep').click()`);
    console.log(`          off by: ${shown(ahead)}\n          from the side: ${shown(aside)}\n          and flat: ${shown(flat)}`);
    // What spoils it on the real devices: distances that wander, depth maps that come again and again, and
    // a network that brings the picture before what goes with it.
    await camera.$('madeUp.rough = true');
    await sleep(1500);
    const rough = await measure(60);
    check('with a depth as rough as a real one, they hardly stir', right(rough, 0.7), rough);
    const carried = await camera.$('String(madeUp.place)');
    await camera.$('madeUp.place = () => ({ at: [0, 0, 0], yaw: 0, pitch: -0.05 })');
    await sleep(900);
    const flickers = await flicker();
    check('and with everything at rest, hardly anything flickers', flickers.usual < 1.2 && flickers.pictures > 20, flickers);
    console.log(`          with everything at rest, ${flickers.usual?.toFixed(2)}% of the scene changes from one picture to the next`);
    // Its edges alone, from a step to the side.
    await camera.$(`madeUp.rough = 'edges'`);
    const stood = await viewer.$('[xr.position.x, xr.position.y, xr.position.z]');
    await button('trigger');
    await look(0.12, 0, [stood[0] + 0.3, stood[1] + 0.1, stood[2] - 0.1]);
    await sleep(700);
    await viewer.shoot('16-3d-edges');
    const sides = await outline(30);
    check('though the depth’s edges tremble, an outline is where the picture has it', sides.usual < 0.1 && sides.far < 12 && sides.rows > 500, sides);
    check('and nothing of it is smeared over the wall beside it', sides.smeared < 1, sides.smeared);
    console.log(`          the post's side is off by ${sides.usual?.toFixed(2)}°, 95% by at most ${sides.most?.toFixed(2)}°; ${sides.smeared?.toFixed(1)}% of the wall beside it has its colour`);
    // Put down on a table, ARCore knows no distances any more.
    await camera.$('madeUp.rough = false; madeUp.knowsDepth = true');
    await sleep(500);
    await camera.$('madeUp.knowsDepth = false');
    await sleep(2600);
    const resting = await measure(30);
    check('at rest it keeps the depth it had', right(resting, 0.4) && (await camera.$(says('depth-says', 'sent in 3D'))), resting);
    check('and the tablet says so', await camera.until(says('gave', 'as it was, at rest'), 2500), await camera.text('gave'));
    await camera.$('madeUp.place = () => ({ at: [0.2, 0, 0.1], yaw: 0.1, pitch: -0.05 })');
    await sleep(500);
    const shifted = await measure(30);
    check('and things stay in their place when it is moved a little without a new one', right(shifted, 0.4), shifted);
    await camera.$('madeUp.place = () => ({ at: [0, 0, 0.9], yaw: 0, pitch: -0.05 })');
    check('but farther off it is flat, and says so', (await viewer.until('telepTest.relief.seen && !telepTest.relief.seen.deep', 3000)) && (await camera.until(says('depth-says', 'flat just now'), 2000)), await camera.text('depth-says'));
    console.log(`          at rest: ${shown(resting)}\n          moved a little: ${shown(shifted)}`);
    await camera.$(`madeUp.knowsDepth = true; madeUp.place = ${carried}`);
    await viewer.until('telepTest.relief.seen?.deep', 3000);
    await camera.$('madeUp.rough = false; madeUp.every = 3');
    await sleep(800);
    const seldom = await measure(60);
    check('nor when a new depth comes only with every third picture', right(seldom, 0.6), seldom);
    await camera.$('madeUp.every = 1');
    await viewer.$('lateBy = 150');
    await sleep(600);
    const behind = await measure(60);
    check('nor when what goes with the pictures comes after them', right(behind, 0.6), behind);
    check('which the numbers tell', await viewer.until(`/\\d+ pictures waited for it/.test(telepTest.numbers)`, 2500), await viewer.$('telepTest.numbers'));
    await viewer.$('lateBy = 0');
    console.log(`          rough: ${shown(rough)}\n          seldom: ${shown(seldom)}\n          late: ${shown(behind)}`);
    check('the numbers tell of it', await viewer.until(`/depth 144 × 90, \\d+ a second/.test(telepTest.numbers) && /delay \\d+ ms/.test(telepTest.numbers)`, 4000), await viewer.$('telepTest.numbers'));
    console.log((await viewer.$('telepTest.numbers')).replace(/^/gm, '          '));

    // The menu, and what there is to change in there.
    await button('b-button');
    check('the menu has a switch for it, and no size or distance', (await label('deep')) === '3D: on' && (await label('sizeSays')).startsWith('In 3D') && (await viewer.$(`['size', 'distance', 'distanceSays'].every((id) => telepTest.menu.panel.get(id).hidden) && telepTest.menu.panel.get('usual').disabled`)), await label('sizeSays'));
    await viewer.shoot('18-3d-menu');
    await button('b-button');
    const sizes = '[telepTest.screen.size, telepTest.screen.distance].join()';
    const before = await viewer.$(sizes);
    await stick(1, 0);
    await sleep(200);
    await stick(0, -1);
    await sleep(200);
    await stick(0, 0);
    check('so the stick does nothing', (await viewer.$(sizes)) === before, await viewer.$(sizes));

    // Locked, the scene goes by as the camera is turned.
    const front = '(telepTest.screen.group.quaternion.angleTo(telepTest.screen.group.quaternion.clone().set(0, 0, 0, 1)) * 180) / Math.PI';
    const about = await camera.$('String(madeUp.place)');
    await look(0);
    await viewer.$(`document.getElementById('lock').click()`);
    await sleep(500);
    const goesBy = await measure();
    check('locked, things are still seen where the scene stands, which goes with the camera', right(goesBy, 0.6), goesBy);
    check('and what the camera points at is before you', await viewer.$(`${front} < 4.7`), await viewer.$(front));
    await camera.$('madeUp.place = () => ({ at: [0.1, 0, 0.1], yaw: 0.3, pitch: -0.25 })');
    await sleep(400);
    check('also once it is turned aside', await viewer.until(`${front} < 0.5`, 5000), await viewer.$(front));
    await viewer.shoot('24-3d-locked');
    await viewer.$(`document.getElementById('lock').click()`);
    check('let go, the scene is level again, and looks down as the camera does', await viewer.until(`Math.abs(${front} - 14.3) < 1 && Math.abs(telepTest.stage.standing.q[0]) + Math.abs(telepTest.stage.standing.q[2]) < 1e-6`, 3000), [await viewer.$(front), await viewer.$('telepTest.stage.standing.q')]);
    await camera.$(`madeUp.place = ${about}`);
    await viewer.$(`document.getElementById('stay').click()`);
    await look(0, 0.35);
    check('kept in front of you, it comes up with you before you look over it', await viewer.until(`Math.abs(${front} - 20) < 5.5`, 2500), await viewer.$(front));
    await look(0);
    check('and down again', await viewer.until(`${front} < 5.5`, 2500), await viewer.$(front));
    await viewer.$(`document.getElementById('lock').click()`);

    // Someone walks off with the tablet: you're taken along, or stay where you are if you'd rather.
    const walk = (metres) => camera.$(`(() => { const from = performance.now(); madeUp.place = (ms) => ({ at: [0, 0, -Math.min(${metres}, (ms - from) / 1000)], yaw: 0, pitch: 0 }); })()`);
    await camera.$('madeUp.place = () => ({ at: [0, 0, 0], yaw: 0, pitch: 0 })');
    await sleep(400);
    await button('trigger');
    await sleep(300);
    await walk(1.2);
    await sleep(700);
    const along = await measure(90);
    check('carried off by someone else, it takes you along', along.away > 0.1 && along.away < 0.5 && right({ marks: { it: along.marks['on the wall'] } }, 0.6), along);
    await viewer.$(`document.getElementById('move').click()`);
    await camera.$('madeUp.place = () => ({ at: [0, 0, 0], yaw: 0, pitch: 0 })');
    await sleep(400);
    await button('trigger');
    await sleep(300);
    await walk(1);
    await sleep(1600);
    const stayed = await measure(10);
    check('or not, when told to stay', Math.abs(stayed.away - 1) < 0.05, stayed.away);
    await viewer.$(`document.getElementById('move').click()`);
    await camera.$('madeUp.place = (ms) => ({ at: [0.2 * Math.sin(ms / 900), 0, 0], yaw: 0, pitch: -0.1 })');

    // At a spot, as a relief.
    await viewer.$('telepTest.hands.pin()');
    await viewer.frames();
    await button('trigger');
    await look(0, -0.5);
    check('pinned, it stands there like any picture', await viewer.$('telepTest.hands.pinned && telepTest.relief.mesh.visible && telepTest.relief.mesh.position.distanceTo(telepTest.screen.group.position) < 1e-6'));
    await viewer.shoot('19-3d-pinned');
    await button('a-button');
    await look(0);
  },

  /** Starting and stopping 3D on the tablet: what it says, who gets it, and how the ordinary camera comes back. */
  async tablet({ check, inVR }) {
    const { camera, viewer } = await withAR(inVR, 'tabl-et3d');
    // How many depths have come, to the page itself.
    await viewer.$(`(() => { window.came = 0; telepTest.link.depth.on(() => came++); })()`);

    check('a tablet with AR is offered 3D', await camera.until(`!document.getElementById('depth').hidden`), await camera.text('depth-says'));
    await camera.$('madeUp.knowsPlace = false');
    await camera.click('#depth-toggle');
    check('a tap starts it, the ordinary camera let go before', await camera.until('madeUp.session') && (await camera.$('madeUp.asked[0].cameraFree')), await camera.$('madeUp.asked'));
    check('with the page over the picture, and depth asked for', await camera.$(`(({ mode, over, requiredFeatures, optionalFeatures }) => mode === 'immersive-ar' && over === 'camera' && requiredFeatures.includes('camera-access') && optionalFeatures.includes('depth-sensing'))(madeUp.asked[0])`));
    check('not knowing its place, both say to move it', (await camera.until(says('depth-says', 'finds its place'), 4000)) && (await viewer.until(says('viewer-status', 'finding its place'), 4000)), await viewer.text('viewer-status'));
    check('and the headset shows no picture', await viewer.until('!telepTest.screen.picture.visible && !telepTest.relief.mesh.visible', 1000)); // from its next frame on
    await camera.$('madeUp.knowsDepth = false; madeUp.knowsPlace = true');
    if (!check('its picture arrives, its number read', await viewer.until('telepTest.relief.seen && telepTest.relief.mesh.visible', 6000), await viewer.text('viewer-status'))) return;
    check('without depth it says so', (await camera.until(says('depth-says', 'flat just now'))) && (await viewer.until(`telepTest.readout.mesh.visible && !telepTest.relief.seen.deep`, 6000)));
    await viewer.shoot('15-3d-flat-yet');
    await camera.$('madeUp.knowsDepth = true');
    check('and then it comes', (await camera.until(says('depth-says', 'sent in 3D'))) && (await viewer.until('telepTest.relief.seen.deep && !telepTest.readout.mesh.visible', 3000)));
    await camera.$('madeUp.knowsPlace = false');
    check('losing its place, it says so over the picture, which stands still', await viewer.until(`telepTest.relief.mesh.visible && telepTest.readout.mesh.visible && ${says('viewer-status', 'finding its place')}`, 3000), await viewer.text('viewer-status'));
    await camera.$('madeUp.knowsPlace = true');
    check('until it has it again', await viewer.until(`!telepTest.readout.mesh.visible && ${says('viewer-status', 'in 3D')}`, 3000), await viewer.text('viewer-status'));
    check('its lens is AR’s own', await viewer.until(`Math.abs([...telepTest.cameras.values()][0].mm - 26) < 0.05`, 2000), await viewer.$(`[...telepTest.cameras.values()][0].mm`));

    // Nothing for whom it isn't allowed, and all of it again when it is.
    const tap = (words) => camera.$(`[...document.querySelectorAll('#viewers button')].find((b) => b.textContent === '${words}').click()`);
    await tap('Stop sending');
    check('stopped, it’s gone', await viewer.until(`!telepTest.relief.mesh.visible && ${says('viewer-status', 'turned this device down')}`, 5000), await viewer.text('viewer-status'));
    await sleep(300);
    const [came] = [await viewer.$('came'), await sleep(700)];
    check('and no more depth comes', came > 100 && (await viewer.$('came')) === came, [came, await viewer.$('came')]);
    await tap('Allow');
    check('allowed again, it’s back in 3D', await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 8000), await viewer.text('viewer-status'));
    // The headset can do without the picture, and then gets no depth either.
    await viewer.$(`document.getElementById('show').click()`);
    check('its picture turned off by the headset, that says so', (await viewer.until(`!telepTest.relief.mesh.visible && ${says('viewer-status', 'The picture is off, and the sound is on.')}`, 2000)) && (await camera.until(says('viewers', 'They’ve turned the picture off, so it isn’t sent.'), 2000)), [await viewer.text('viewer-status'), await camera.text('viewers')]);
    await sleep(500);
    const unseen = await sending(camera);
    check('and neither it nor its depth is sent, but the sound is', noPicture(unseen) && unseen.sound > 0.005 && unseen.all < 0.12, unseen);
    await viewer.$(`document.getElementById('show').click()`);
    check('turned on, it’s back in 3D', await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 5000), await viewer.text('viewer-status'));

    // Left with the tablet's own Back, the ordinary camera returns.
    await camera.$('madeUp.session.end()');
    check('left on the tablet, the flat picture is back', await viewer.until(`![...telepTest.cameras.values()][0].deep && telepTest.feed.video.videoWidth === 1920 && telepTest.screen.picture.visible && telepTest.screen.picture.material.visible && !telepTest.relief.mesh.visible`, 8000), await viewer.$('telepTest.feed.video.videoWidth'));
    check('with its own lens', await viewer.until(`[...telepTest.cameras.values()][0].mm === 13.6`, 3000), await viewer.$(`[...telepTest.cameras.values()][0].mm`));
    check('and the tablet’s page as before', await camera.$(`document.getElementById('preview').srcObject && !document.getElementById('camera').classList.contains('deep') && document.getElementById('depth-toggle').textContent === 'Send it in 3D' && !document.getElementById('camera-list').disabled`), await camera.text('depth-toggle'));

    // Another app in front ends AR, and a page that isn't on the screen gets no camera.
    await camera.click('#depth-toggle');
    await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 8000);
    await camera.$(`away = true; document.dispatchEvent(new Event('visibilitychange')); madeUp.session.end()`);
    await sleep(500);
    check('with another app in front, 3D ends, and it says so', await camera.$(says('depth-says', 'flat again')) && (await camera.$(says('camera-status', 'pauses'))), await camera.text('camera-status'));
    const flatAgain = `![...telepTest.cameras.values()][0].deep && telepTest.feed.video.videoWidth === 1920 && telepTest.screen.picture.visible && telepTest.screen.picture.material.visible`;
    await camera.$(`away = false; document.dispatchEvent(new Event('visibilitychange'))`);
    check('back on the screen, the flat picture is back too', await viewer.until(flatAgain, 8000), await camera.text('camera-status'));
    // As it goes on a Tab S7: AR ends, the camera is refused, and only then is the page off the screen.
    await camera.click('#depth-toggle');
    await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 8000);
    await camera.$('refused = true; madeUp.session.end()');
    await camera.until(says('camera-status', 'isn’t allowed'), 4000);
    await camera.$(`refused = false; away = true; document.dispatchEvent(new Event('visibilitychange'))`);
    await sleep(300);
    await camera.$(`away = false; document.dispatchEvent(new Event('visibilitychange'))`);
    check('and when the camera was refused just before', await viewer.until(flatAgain, 8000), await camera.text('camera-status'));

    // Refused, it says why, and the camera goes on.
    await camera.$(`madeUp.refuse = 'NotAllowedError'`);
    await camera.click('#depth-toggle');
    check('refused, it says what to do', await camera.until(`madeUp.asked.length === 4 && ${says('depth-says', 'needs your permission')}`, 5000), await camera.text('depth-says'));
    check('and the camera goes on', await camera.until(`document.getElementById('preview').srcObject?.getVideoTracks()[0]?.readyState === 'live'`, 3000));
    await camera.$('madeUp.refuse = null; madeUp.measures = false');
    await camera.click('#depth-toggle');
    check('without depth from the browser, the picture still comes', (await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen && !telepTest.relief.seen.deep', 8000)) && (await camera.until(says('depth-says', 'stays flat'))), await camera.text('depth-says'));
    await camera.click('#depth-toggle');
    await viewer.until('![...telepTest.cameras.values()][0].deep && telepTest.screen.picture.material.visible && telepTest.screen.picture.visible', 8000);
    await camera.$('madeUp.measures = true');
    await camera.click('#depth-toggle');
    check('started again, it’s in 3D again', await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 8000), await viewer.text('viewer-status'));
    check('the tablet says what AR gives', await camera.until(`/^AR gives 1728 × 1080 with depth 144 × 90, \\d+ a second, [\\d.]+ ms of work each/.test(document.getElementById('gave').textContent)`, 4000), await camera.text('gave'));
    console.log(`          ${await camera.text('gave')}`);
    await camera.shoot('20-3d-tablet');
    await camera.click('#camera-toggle');
    check('and Stop camera stops it all', await camera.until(`!madeUp.session && !telepTest.deep && document.getElementById('depth').hidden && document.getElementById('camera-status').textContent === 'The camera is off.'`, 4000), await camera.text('camera-status'));

    // Straight in 3D, with one tap.
    check('then it can be started straight in 3D', await camera.$(`!document.getElementById('depth-start').hidden && document.getElementById('camera-toggle').textContent === 'Start camera'`));
    await camera.$('asked.length = 0');
    await camera.click('#depth-start');
    check('one tap, and the headset has it in 3D', await viewer.until('telepTest.relief.mesh.visible && telepTest.relief.seen?.deep', 20000), await viewer.text('viewer-status'));
    check('with sound, and without the ordinary camera', (await camera.$('asked.join()')) === 'audio' && (await camera.$(`telepTest.sound?.getAudioTracks().length === 1 && document.getElementById('depth-start').hidden && !document.getElementById('depth').hidden && document.getElementById('camera-toggle').textContent === 'Stop camera'`)), await camera.$('asked.join()'));
    await camera.click('#depth-toggle');
    check('from there the flat picture comes too, its camera known', (await viewer.until(flatAgain, 8000)) && (await camera.until(`document.getElementById('camera-list').value && document.getElementById('lens-mm').value === '13.6'`, 3000)), await camera.text('camera-status'));
    await camera.click('#camera-toggle');
    await camera.until(`document.getElementById('camera-status').textContent === 'The camera is off.'`, 4000);
    await camera.$(`madeUp.refuse = 'NotAllowedError'`);
    await camera.click('#depth-start');
    check('refused, the ordinary camera starts, and it says why', (await viewer.until(flatAgain, 20000)) && (await camera.$(says('depth-says', 'needs your permission'))), await camera.text('depth-says'));
  },
};

const unknown = args.filter((name) => !(name in parts));
try {
  if (unknown.length) throw new Error(`No part is called ${unknown.join(' or ')}: there are ${Object.keys(parts).join(', ')}.`);
  const queue = args.length ? args : ['deep', 'point', 'pair', 'ways', 'devices', 'tablet', 'swing', 'back', 'echo', 'pin', 'vr']; // the longest first
  const run = async (name) => {
    const at = await bench(name);
    /** @type {any} */
    let late;
    try {
      await Promise.race([parts[name](at), new Promise((_, fail) => (late = setTimeout(() => fail(new Error(`it hangs, after "${at.last()}"`)), LIMIT_MS)))]);
      at.check('nothing went wrong on its pages', at.problems.length === 0, at.problems.slice(0, 6));
    } catch (err) {
      at.check('the run', false, String(err?.stack ?? err));
      if (at.problems.length) console.log(at.problems.slice(0, 6).join('\n'));
    } finally {
      clearTimeout(late);
      await at.close();
    }
  };
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let name; (name = queue.shift()); ) await run(name);
  }));
} finally {
  server.closeAllConnections?.();
  server.close();
  await relay.close();
}
console.log(`\n${passed} passed, ${failed} failed, in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exitCode = failed ? 1 : 0;
