// For partner.mjs and the e2e: makes a page a headset whose cameras see what the page itself receives. So whoever sees
// through it sees through their own eyes, after the whole way there and back.
(() => {
  if (!location.protocol.startsWith('http')) return;
  const LOOKS_DOWN = (11 * Math.PI) / 180; // as pair.js has it
  /** What is on now: the canvas of each camera, with the half it shows. @type {Set<{ track: CanvasCaptureMediaStreamTrack, g: CanvasRenderingContext2D, half: number }>} */
  const cameras = new Set();
  /** @param {number} number  1 is the left one, 2 the right one */
  function open(number) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 960 });
    const g = canvas.getContext('2d', { alpha: false });
    g.fillStyle = '#223';
    g.fillRect(0, 0, 1280, 960);
    const stream = canvas.captureStream(0);
    const [track] = stream.getVideoTracks();
    track.requestFrame();
    cameras.add({ track, g, half: number - 1 });
    return stream;
  }
  MediaDevices.prototype.enumerateDevices = async () => [0, 2, 1].map((n) => ({ kind: 'videoinput', deviceId: `camera${n}`, groupId: '', label: `camera ${n}, facing ${n ? 'back' : 'front'}` }));
  MediaDevices.prototype.getUserMedia = async ({ video }) => {
    if (!video) throw new DOMException('an echo has no voice', 'NotFoundError'); // one's own, late, is no help
    return open(Number(video.deviceId?.exact.slice(6) ?? 1));
  };

  let seen = -1;
  /** @type {((facing: number[]|null, t?: number) => void)|null} */
  let faces = null;
  /** When it said which way its wearer faces, and when that was for whoever's own view it is, ms by the clock of each. @type {{ here: number, there: number }[]} */
  const said = [];
  const each = () => {
    requestAnimationFrame(each);
    const its = window.telepTest;
    const from = its?.cameras && [...its.cameras.values()].find((c) => c.picture);
    if (!from?.pair || !its.feed.ready || its.feed.frame === seen) return;
    seen = its.feed.frame;
    const { video, takenAt } = its.feed;
    const w = video.videoWidth / 2;
    for (const camera of cameras) {
      if (camera.track.readyState !== 'live') {
        cameras.delete(camera);
        continue;
      }
      camera.g.drawImage(video, camera.half * w, 0, w, video.videoHeight, 0, 0, 1280, 960);
      camera.track.requestFrame();
    }
    // Its wearer faces where the other one did as that was taken. The page's own word for it would come in steps.
    if (!faces) {
      faces = its.mine.faces;
      its.mine.faces = () => {};
      its.mine.ownRoom = true; // that room is where they are marked; else whoever points is warned that nobody sees it
      // What they point at in this picture is in their own room: so they are told, as if someone here did.
      its.mine.marked = (id, mark) => {
        const step = mark && said.toSorted((a, b) => Math.abs(a.here - mark.t) - Math.abs(b.here - mark.t))[0];
        if (step) its.link.point.send(Float64Array.of(step.there, ...mark.place, mark.held ? 1 : 0), id);
      };
    }
    if (!from.turns.any) return faces(null);
    const [x, y, z, r] = from.turns.at(takenAt - (its.lag ?? 40));
    const [s, c] = [Math.sin(LOOKS_DOWN / 2), Math.cos(LOOKS_DOWN / 2)];
    const now = performance.now();
    said.push({ here: now, there: from.turns.theirs(takenAt - (its.lag ?? 40)) });
    if (said.length > 100) said.shift();
    faces([x * c + r * s, y * c + z * s, z * c - y * s, r * c - x * s], now);
  };
  each();
})();
