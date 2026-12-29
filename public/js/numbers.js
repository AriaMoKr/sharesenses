// Pure: the numbers under the picture, from the browser's WebRTC reports (RTCPeerConnection.getStats).
// The reports count up from the start, so a meter keeps the last ones and gives the rates between.

/**
 * What a meter reads. A number is null until it's known.
 * @typedef {object} Numbers
 * @property {number|null} width
 * @property {number|null} height
 * @property {number|null} fps
 * @property {number|null} mbps
 * @property {string|null} codec  'H264', 'VP8', …
 * @property {boolean|null} hardware  coded by the chip rather than the processor, where the browser says
 * @property {number|null} codingMs  encoding (sending) or decoding (receiving) one frame
 * @property {number|null} bufferMs  receiving: how long frames wait to be shown smoothly
 * @property {number|null} lost  receiving: packets lost since the last reading
 * @property {number|null} freezes  receiving: how often the picture has stopped so far
 * @property {string|null} limit  sending: what holds the picture back, 'cpu' or 'bandwidth'
 * @property {number|null} tripMs  there and back over the network
 * @property {boolean|null} relayed  through a TURN relay, rather than straight between the devices
 */

const finite = (n) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
/** The change of `key` between two reports, or null when either lacks it or it went back. */
const grew = (now, before, key) => {
  const a = finite(before?.[key]);
  const b = finite(now?.[key]);
  return a === null || b === null || b < a ? null : b - a;
};
const per = (sum, count, scale = 1) => (sum === null || !count ? null : (sum / count) * scale);

/** The connection in use: the pair the transport chose, or else the one that succeeded. */
function pathOf(byId) {
  let pair = null;
  for (const r of byId.values()) if (r.type === 'transport' && r.selectedCandidatePairId) pair = byId.get(r.selectedCandidatePairId) ?? pair;
  if (!pair) for (const r of byId.values()) if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r;
  if (!pair) return { tripMs: null, relayed: null };
  const ends = [byId.get(pair.localCandidateId), byId.get(pair.remoteCandidateId)];
  const trip = finite(pair.currentRoundTripTime);
  return {
    tripMs: trip === null ? null : trip * 1000,
    relayed: ends.some((c) => c) ? ends.some((c) => c?.candidateType === 'relay') : null,
  };
}

/**
 * A meter for the video a connection sends or receives: give it each getStats() report's values,
 * about once a second. Null while there is no video.
 * @param {'sending'|'receiving'} direction
 * @returns {(reports: Iterable<any>) => Numbers|null}
 */
export function createMeter(direction) {
  const type = direction === 'sending' ? 'outbound-rtp' : 'inbound-rtp';
  let before = null;
  return (reports) => {
    const byId = new Map();
    for (const r of reports) byId.set(r.id, r);
    // After a stream is taken away and another added, the old one's report can stay: take the busiest.
    let now = null;
    for (const r of byId.values()) {
      if (r.type !== type || r.kind !== 'video') continue;
      if (!now || (r.framesPerSecond ?? 0) > (now.framesPerSecond ?? 0)) now = r;
    }
    if (!now) return (before = null);
    const last = before?.id === now.id ? before : null;
    before = now;
    const sending = direction === 'sending';
    const seconds = last ? (now.timestamp - last.timestamp) / 1000 : 0;
    const bytes = grew(now, last, sending ? 'bytesSent' : 'bytesReceived');
    const frames = grew(now, last, sending ? 'framesEncoded' : 'framesDecoded');
    const coding = grew(now, last, sending ? 'totalEncodeTime' : 'totalDecodeTime');
    const hardware = now[sending ? 'powerEfficientEncoder' : 'powerEfficientDecoder'];
    const mime = byId.get(now.codecId)?.mimeType;
    return {
      width: finite(now.frameWidth),
      height: finite(now.frameHeight),
      fps: finite(now.framesPerSecond) ?? per(frames, seconds),
      mbps: seconds > 0 ? per(bytes, seconds, 8 / 1e6) : null,
      codec: typeof mime === 'string' ? mime.replace(/^video\//i, '') : null,
      hardware: typeof hardware === 'boolean' ? hardware : null,
      codingMs: per(coding, frames, 1000),
      bufferMs: sending ? null : per(grew(now, last, 'jitterBufferDelay'), grew(now, last, 'jitterBufferEmittedCount'), 1000),
      lost: sending ? null : grew(now, last, 'packetsLost'),
      freezes: sending ? null : finite(now.freezeCount),
      limit: sending && ['cpu', 'bandwidth'].includes(now.qualityLimitationReason) ? now.qualityLimitationReason : null,
      ...pathOf(byId),
    };
  };
}

/**
 * A meter for all that goes over a connection each way, whatever it is: pictures, sound, and the messages beside them.
 * Give it each getStats() report's values, about once a second.
 */
export function createTraffic() {
  /** @type {any} */
  let before = null;
  return (/** @type {Iterable<any>} */ reports) => {
    const byId = new Map();
    for (const r of reports) byId.set(r.id, r);
    const now = [...byId.values()].find((r) => r.type === 'transport') ?? null;
    const seconds = now && before ? (now.timestamp - before.timestamp) / 1000 : 0;
    const rate = (/** @type {string} */ key) => per(grew(now, before, key), seconds, 8 / 1e6);
    const read = { inMbps: rate('bytesReceived'), outMbps: rate('bytesSent'), ...pathOf(byId) };
    before = now;
    return read;
  };
}

/** The middle one of the last `size` values: steady when one frame is late. @param {number} [size] */
export function createMedian(size = 61) {
  /** @type {number[]} */
  let values = [];
  return {
    /** @param {number} value */
    add(value) {
      if (!Number.isFinite(value)) return;
      values.push(value);
      if (values.length > size) values.shift();
    },
    clear() {
      values = [];
    },
    /** @returns {number|null} */
    get value() {
      if (!values.length) return null;
      return [...values].sort((a, b) => a - b)[values.length >> 1];
    },
  };
}

/** How evenly this device draws: tell it each time, and ask now and then. */
export function createPace() {
  /** @type {number[]} */
  let gaps = [];
  let last = 0;
  return {
    /** @param {number} now  ms */
    drawn(now) {
      if (last && now > last) gaps.push(now - last);
      last = now;
    },
    /** 'drawing 72 a second, 3 late', since it was last asked; '' when it drew nothing. */
    describe() {
      const all = [...gaps].sort((a, b) => a - b);
      gaps = [];
      if (all.length < 5) return '';
      const usual = all[all.length >> 1];
      const late = all.filter((gap) => gap > 1.5 * usual).length;
      return `drawing ${Math.round((all.length * 1000) / all.reduce((sum, gap) => sum + gap, 0))} a second${late ? `, ${late} late` : ''}`;
    },
  };
}

const ms = (n) => `${Math.round(n)} ms`;
const some = (...parts) => parts.filter(Boolean).join(' · ');

/** '1920 × 1080 · 30 a second · H264 by the chip · 8.1 Mbit/s' @param {Numbers} n */
export function describePicture(n) {
  return some(
    n.width && n.height && `${n.width} × ${n.height}`,
    n.fps !== null && `${Math.round(n.fps)} a second`,
    n.codec && `${n.codec}${n.hardware === null ? '' : n.hardware ? ' by the chip' : ' by the processor'}`,
    n.mbps !== null && `${n.mbps.toFixed(1)} Mbit/s`,
  );
}

/** 'network 6 ms there and back · straight between the devices' @param {{ tripMs: number|null, relayed: boolean|null }} n */
export function describePath(n) {
  return some(
    n.tripMs !== null && `network ${n.tripMs < 1 ? 'under 1 ms' : ms(n.tripMs)} there and back`,
    n.relayed !== null && (n.relayed ? 'through a relay' : 'straight between the devices'),
  );
}

/** 'all data: 11.3 Mbit/s in, 0.04 out' @param {{ inMbps: number|null, outMbps: number|null }} n */
export function describeTraffic({ inMbps, outMbps }) {
  if (inMbps === null || outMbps === null) return '';
  const said = (/** @type {number} */ n) => n.toFixed(n < 0.95 ? 2 : 1);
  return `all data: ${said(inMbps)} Mbit/s in, ${said(outMbps)} out`;
}

/** The headset's lines. @param {Numbers|null} n @param {number|null} delay camera to headset, ms */
export function describeReceiving(n, delay) {
  if (!n) return 'No picture yet';
  return [
    describePicture(n),
    some(
      delay === null ? 'delay not known' : `delay ${ms(delay)}`,
      n.bufferMs !== null && `waiting ${ms(n.bufferMs)}`,
      n.codingMs !== null && `decoding ${ms(n.codingMs)}`,
    ),
    some(n.freezes !== null && `froze ${n.freezes} time${n.freezes === 1 ? '' : 's'}`, n.lost !== null && `${n.lost} packet${n.lost === 1 ? '' : 's'} lost just now`),
    describePath(n),
  ]
    .filter(Boolean)
    .join('\n');
}

const LIMITS = { cpu: 'held back by this device’s speed', bandwidth: 'held back by the network' };

/** The camera's lines, for one device watching. @param {Numbers|null} n */
export function describeSending(n) {
  if (!n) return '';
  return [some(describePicture(n), n.codingMs !== null && `encoding ${ms(n.codingMs)}`), some(describePath(n), n.limit && LIMITS[n.limit])].filter(Boolean).join('\n');
}
