// The connection between the devices. The session layer (layersharedsession) finds the others with the
// same code and carries small messages; pictures and sound go over the same Trystero room, which
// joinRoom gives again when asked for a room this page is already in.
import { joinRoom } from 'trystero';
import { joinSession } from 'layersharedsession/session.js';
import { loadIdentity } from 'layersharedsession/identity.js';
import { startAt } from './sdp.js';

// This site's own: a code shared with the hallway's sites must not lead their visitors to a camera.
export const APP_ID = 'ariamokr-telep';

/** What a picture may use from its first second: enough for 1080p, and within the least the camera page offers. */
const START_KBPS = 4000;

class QuickConnection extends RTCPeerConnection {
  /** @param {any} [description] */
  setRemoteDescription(description) {
    const { type, sdp } = description ?? {};
    return super.setRemoteDescription(sdp ? { type, sdp: startAt(sdp, START_KBPS) } : description);
  }
}

/** sessionStorage or localStorage, or null where the browser blocks it. @param {'sessionStorage'|'localStorage'} name */
export function store(name) {
  try {
    return window[name];
  } catch {
    return null;
  }
}

/**
 * Joins the devices with `code`. The members:
 *   session     the layer's session: 'join' and 'leave' of a peer, 'log', 'relays'
 *   watch       messages about watching: a viewer asks { key }, a camera answers { state, mm, on, … }
 *   turn        which way the camera points, as it changes (turns.js)
 *   depth       in 3D: how far things are in each picture, and where the camera was (depth.js)
 *   point       what a headset points at in another's picture (point.js)
 *   connection  the RTCPeerConnection to a peer, for its numbers and its senders
 *   send        a stream to one peer, with what it is ({ kind: 'picture' | 'sound' | 'voice' })
 *   onStream    (stream, peerId, kind): one has arrived
 * @param {{ code: string, page: 'camera'|'viewer'|'both' }} o  both: a headset that watches and is watched
 */
export function connect({ code, page }) {
  // tools/e2e.mjs puts its own relay here, so a test needs no other server.
  const config = { rtcPolyfill: QuickConnection, ...globalThis.telepTest?.config };
  const session = joinSession({
    appId: APP_ID,
    room: code,
    page,
    identity: loadIdentity(store('sessionStorage'), store('localStorage')),
    storage: store('sessionStorage'),
    config,
  });
  const room = joinRoom({ appId: APP_ID, ...config }, code);
  const listeners = new Set();
  room.onPeerStream = (stream, peerId, metadata) => {
    const kind = /** @type {any} */ (metadata)?.kind;
    for (const fn of listeners) fn(stream, peerId, kind);
  };
  return {
    session,
    watch: session.channel('watch'),
    turn: session.channel('turn'),
    depth: session.channel('depth'),
    point: session.channel('point'),
    /** @param {string} peerId @returns {RTCPeerConnection|null} */
    connection: (peerId) => room.getPeers()[peerId] ?? null,
    /** @param {MediaStream} stream @param {string} peerId @param {string} kind */
    send: (stream, peerId, kind) => Promise.all(room.addStream(stream, { target: peerId, metadata: { kind } })),
    /** @param {MediaStream} stream @param {string} peerId */
    unsend: (stream, peerId) => room.removeStream(stream, { target: peerId }),
    /** Puts one track in another's place, without the picture stopping to be agreed again.
     * @param {MediaStreamTrack} from @param {MediaStreamTrack} to @param {string[]} peerIds */
    replace: (from, to, peerIds) => (peerIds.length ? Promise.all(room.replaceTrack(from, to, { target: peerIds })) : Promise.resolve([])),
    /** @param {(stream: MediaStream, peerId: string, kind: string) => void} fn */
    onStream: (fn) => void listeners.add(fn),
    leave: () => session.leave(),
  };
}

/** The layer's log, in a list: what connected, when, and what went wrong.
 * @param {import('layersharedsession/session.js').Session} session @param {HTMLElement} list */
export function showLog(session, list) {
  session.on('log', ({ t, kind, text }) => {
    const line = document.createElement('li');
    line.className = kind;
    line.textContent = `${(t / 1000).toFixed(1)} s  ${text}`;
    list.append(line);
    while (list.childElementCount > 200) list.firstElementChild?.remove();
  });
}
