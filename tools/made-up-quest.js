// A Quest 3's cameras for tools/e2e.mjs, made up. The two front ones look into a room that is known exactly, from
// where the made-up head (iwer's) was a moment before. A page gets them as on a real one (seen on 2026-12-29):
// only once it has asked for them, the left one listed last, and as two streams of the same moments.
//
// In the room, 80 cm ahead of where the head begins and 14 cm to the right, stands a red post. Around it, 3 m off,
// is a wall of grey stripes, up to a yellow line at the height of the eyes. Each camera's picture has a mark at its
// lower edge: the left one's is blue, the right one's magenta. Furnished, it also has a table with a ball on it, a floor,
// and everything has a grain, as real things have.
(() => {
  if (!location.protocol.startsWith('http')) return;
  const AHEAD_MS = 20; // so far ahead the headset says where the head will be
  const APART = 0.0637; // m, between the two cameras
  Object.defineProperty(XRFrame.prototype, 'predictedDisplayTime', { configurable: true, get: () => performance.now() + AHEAD_MS });
  const it = (window.madeUpQuest = {
    /** From the light to the page, ms. */
    late: 22,
    /** The middle between the cameras from the middle between the eyes, m, how far down they look, degrees, and whether the browser says so. */
    sits: [0, 0, 0],
    down: 11,
    tells: false,
    furnished: false,
    /** Where a ray ends in the furnished room: how far along it, m, and at what. From where the head began. @param {number[]} o @param {number[]} d  of length 1 */
    hit(o, d) {
      const all = [];
      const pillar = (x, z, r) => {
        const [vx, vz] = [o[0] - x, o[2] - z], dd = d[0] * d[0] + d[2] * d[2], b = vx * d[0] + vz * d[2], k = b * b - dd * (vx * vx + vz * vz - r * r);
        return k < 0 ? -1 : (-b + (vx * vx + vz * vz < r * r ? 1 : -1) * Math.sqrt(k)) / dd;
      };
      all.push(['wall', pillar(0, 0, 3)], ['post', pillar(0.14, -0.8, 0.03)], ['floor', (-1.6 - o[1]) / d[1]]);
      const t = (-0.45 - o[1]) / d[1], [x, z] = [o[0] + d[0] * t, o[2] + d[2] * t];
      if (Math.abs(x) < 0.6 && z > -1.2 && z < -0.45) all.push(['table', t]);
      const v = [o[0] + 0.15, o[1] + 0.39, o[2] + 0.8], b = v[0] * d[0] + v[1] * d[1] + v[2] * d[2], k = b * b - (v[0] ** 2 + v[1] ** 2 + v[2] ** 2 - 0.0036);
      if (k > 0) all.push(['ball', -b - Math.sqrt(k)]);
      return all.filter(([, far]) => far > 0).sort((a, c) => a[1] - c[1])[0];
    },
    /** What the head does, if it moves by itself: from a time (ms) to its turn to the left, up, and sideways, radians. @type {((t: number) => number[])|null} */
    turns: null,
    /** As when the headset is put down: the browser takes both cameras away. */
    takeAway: () => cameras.forEach(({ track }) => track.stop()),
    /** How often the page asked for one of its cameras, and how many are on. */
    asked: 0,
    get on() {
      return [...cameras].filter(({ track }) => track.readyState === 'live').length;
    },
  });

  // Where the head is, and was.
  const began = (it.began = [xr.position.x, xr.position.y, xr.position.z]);
  /** @type {{ t: number, p: number[], q: number[] }[]} */
  const heads = [];
  setInterval(() => {
    const t = performance.now() + AHEAD_MS;
    if (it.turns) {
      const [y, x, z] = it.turns(t).map((a) => a / 2);
      const [sx, sy, sz, cx, cy, cz] = [Math.sin(x), Math.sin(y), Math.sin(z), Math.cos(x), Math.cos(y), Math.cos(z)];
      xr.quaternion.set(sx * cy * cz + cx * sy * sz, cx * sy * cz - sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz);
    }
    const { position: p, quaternion: q } = xr;
    heads.push({ t, p: [p.x - began[0], p.y - began[1], p.z - began[2]], q: [q.x, q.y, q.z, q.w] });
    if (heads.length > 100) heads.shift();
  }, 4);
  const headAt = (t) => heads.findLast((h) => h.t <= t) ?? heads[0];

  const ROOM = `#version 300 es
  precision highp float;
  uniform vec3 p, mark, sits; uniform vec4 q; uniform float eye, downward; uniform bool furnished;
  in vec2 at; out vec4 colour;
  vec3 turn(vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
  float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
  /* How far along the way d, from o, an upright pillar is; less than 0 when it's missed. */
  float pillar(vec2 o, vec2 d, vec2 m, float r) {
    vec2 v = o - m;
    float b = dot(v, d), k = b * b - dot(d, d) * (dot(v, v) - r * r);
    return k < 0.0 ? -1.0 : (-b + (dot(v, v) < r * r ? 1.0 : -1.0) * sqrt(k)) / dot(d, d);
  }
  float hash3(vec3 n) { return fract(sin(dot(n, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = smoothstep(0.0, 1.0, x - i);
    vec4 a = vec4(hash3(i), hash3(i + vec3(1, 0, 0)), hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)));
    vec4 b = vec4(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)));
    vec4 c = mix(a, b, f.z);
    return mix(mix(c.x, c.y, f.x), mix(c.z, c.w, f.x), f.y);
  }
  /* A grain with parts as large as this, m, and smaller. */
  float grain(vec3 x, float size) { return 0.6 * noise(x / size) + 0.4 * noise(x / size * 2.7); }
  void main() {
    vec2 v = (at * 2.0 - 1.0) * (864.0 / 1180.0) * vec2(1.0, 0.75);
    float down = radians(downward);
    vec3 d = turn(vec3(v.x, v.y * cos(down) - sin(down), -v.y * sin(down) - cos(down)));
    vec3 o = p + turn(sits + vec3(eye, 0.0, 0.0));
    vec2 wall = o.xz + d.xz * pillar(o.xz, d.xz, vec2(0.0), 3.0);
    float up = degrees(atan(d.y, length(d.xz)));
    colour = vec4(vec3(0.2 + 0.7 * hash(floor(degrees(atan(wall.x, -wall.y)) / 3.0))), 1.0);
    if (up > 0.0) colour.rgb = vec3(0.05, 0.05, 0.2);
    if (abs(up) < 0.6) colour.rgb = vec3(1.0, 1.0, 0.0);
    float near = 1e9;
    if (furnished) {
      d = normalize(d);
      near = pillar(o.xz, d.xz, vec2(0.0), 3.0);
      colour.rgb = vec3(0.75, 0.72, 0.66) * (0.75 + 0.35 * grain(o + d * near, 0.12));
      float t = (-1.6 - o.y) / d.y;
      if (t > 0.0 && t < near) { near = t; colour.rgb = vec3(0.45, 0.38, 0.3) * (0.6 + 0.8 * grain(o + d * t, 0.08)); }
      t = (-0.45 - o.y) / d.y;
      vec3 x = o + d * t;
      if (t > 0.0 && t < near && abs(x.x) < 0.6 && x.z > -1.2 && x.z < -0.45) { near = t; colour.rgb = vec3(0.7, 0.5, 0.3) * (0.7 + 0.5 * grain(x * vec3(1.0, 1.0, 0.2), 0.02)); }
      vec3 m = o - vec3(-0.15, -0.39, -0.8);
      float b = dot(m, d), k = b * b - (dot(m, m) - 0.0036);
      if (k > 0.0 && -b - sqrt(k) > 0.0 && -b - sqrt(k) < near) { near = -b - sqrt(k); vec3 n = (m + d * near) / 0.06; colour.rgb = vec3(0.2, 0.5, 0.85) * (0.55 + 0.45 * max(0.0, dot(n, vec3(0.3, 0.8, 0.5)))) * (0.8 + 0.4 * grain(m + d * near, 0.015)); }
    }
    float post = pillar(o.xz, d.xz, vec2(0.14, -0.8), 0.03);
    if (post > 0.0 && post < near) colour.rgb = furnished ? vec3(0.8, 0.12, 0.1) * (0.7 + 0.5 * grain(o + d * post, 0.03)) : vec3(1.0, 0.0, 0.0);
    if (abs(at.x - 0.5) < 0.04 && at.y < 0.12 && !furnished) colour.rgb = mark;
  }`;

  /** What is on now. @type {Set<{ track: CanvasCaptureMediaStreamTrack, draw: () => void, canvas: HTMLCanvasElement }>} */
  const cameras = new Set();
  setInterval(() => cameras.forEach((camera) => (camera.track.readyState === 'live' ? camera.draw() : cameras.delete(camera))), 1000 / 30);

  /** @param {number} number  1 is the left one, 2 the right one */
  function open(number) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 640, height: 480 });
    const gl = canvas.getContext('webgl2');
    const program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, '#version 300 es\nout vec2 at; void main() { at = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0; gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, ROOM]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const its = (name) => gl.getUniformLocation(program, name);
    gl.uniform1f(its('eye'), number === 1 ? -APART / 2 : APART / 2);
    gl.uniform3f(its('mark'), number === 1 ? 0 : 1, 0, 1);
    const stream = canvas.captureStream(0);
    const [track] = stream.getVideoTracks();
    const draw = () => {
      const { p, q } = headAt(performance.now() - it.late);
      gl.uniform3f(its('p'), ...p);
      gl.uniform3f(its('sits'), ...it.sits);
      gl.uniform1f(its('downward'), it.down);
      gl.uniform1i(its('furnished'), Number(it.furnished));
      gl.uniform4f(its('q'), ...q);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      track.requestFrame();
    };
    draw();
    cameras.add({ track, draw, canvas });
    if (it.tells) {
      // As Android has it: the turn from the head's directions to the camera's own, which are right, down and ahead.
      const a = ((180 - it.down) * Math.PI) / 360, [x, y, z] = it.sits, plain = track.getSettings.bind(track);
      track.getSettings = () => ({ ...plain(), lensTranslation: { x: x + (number === 1 ? -APART / 2 : APART / 2), y, z, w: 1 }, lensRotation: { x: -Math.sin(a), y: 0, z: 0, w: Math.cos(a) } });
    }
    return stream;
  }

  let allowed = false;
  const real = { get: MediaDevices.prototype.getUserMedia, list: MediaDevices.prototype.enumerateDevices };
  MediaDevices.prototype.enumerateDevices = async function () {
    const others = (await real.list.call(this)).filter((d) => d.kind !== 'videoinput');
    return [...(allowed ? [0, 2, 1] : [0]).map((n) => ({ kind: 'videoinput', deviceId: `camera${n}`, groupId: '', label: `camera ${n}, facing ${n ? 'back' : 'front'}` })), ...others];
  };
  MediaDevices.prototype.getUserMedia = async function (what) {
    if (!what.video) return real.get.call(this, what);
    it.asked++;
    if (it.refuses) throw new DOMException('no such camera', 'OverconstrainedError'); // “Headset cameras” is not allowed
    const number = what.video.deviceId ? Number(what.video.deviceId.exact.slice(6)) : what.video.facingMode?.exact === 'environment' ? 1 : 0;
    allowed ||= number > 0;
    await new Promise((done) => setTimeout(done, 80));
    return open(number);
  };
})();
