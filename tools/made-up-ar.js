// Stands in for Chrome's AR on a tablet, for tools/e2e.mjs, which runs this in the camera's page before
// anything else: a room that is known exactly, a tablet carried about in it, its camera's picture, drawn
// with the page's own graphics context as Chrome hands it over, and a depth map like ARCore's: coarse, a
// little smoothed, and lying as a 16:9 sensor does behind a 16:10 screen.
//
// `madeUp` is the test's to change: whether the tablet knows its place and how far things are, whether
// the browser tells that at all, and how the tablet is carried.
(() => {
  if (!location.protocol.startsWith('http')) return;
  const [WIDTH, HEIGHT] = [1728, 1080];
  const [COLS, ROWS] = [160, 90];
  const CUT = 0.05; // of the sensor's width, at either side of the screen
  const LENS = [1.5, 2.4, 0.01, -0.02];
  // In metres, from where AR began: the room's lower and upper corners, and those of a post standing in it.
  const ROOM = [[-2.2, -0.9, -3.2], [2.2, 1.7, 1.8]];
  const POST = [[0.1, -0.9, -1.7], [0.4, 0.35, -1.4]];
  const MARKS = [
    { name: 'on the wall', at: [-0.7, 0.15, -3.2], size: 0.13, colour: [1, 0, 1] },
    { name: 'on the post', at: [0.25, 0.05, -1.4], size: 0.08, colour: [0, 1, 0] },
  ];

  const madeUp = (window.madeUp = {
    MARKS,
    knowsPlace: true,
    knowsDepth: true,
    measures: true,
    /** Whether distances wander and edges tremble, as ARCore's do: by some 2.5% and a cell. 'edges' for those alone. */
    rough: false,
    /** A new depth map comes with every so many pictures, and the last one again with the others. */
    every: 1,
    /** Where it is and points at a time: radians to the left, and up. Both marks stay in the picture. */
    place: (ms) => ({ at: [0.25 * Math.sin(ms / 900), 0.05 * Math.sin(ms / 700), 0.1 * Math.sin(ms / 1300)], yaw: 0.17 * Math.sin(ms / 600), pitch: 0.08 * Math.sin(ms / 800) - 0.05 }),
    /** What each session was asked with. */
    asked: [],
    session: null,
  });

  /** Its quaternion, and its axes as rows. */
  function turn({ yaw, pitch }) {
    const [sy, cy, sp, cp] = [Math.sin(yaw / 2), Math.cos(yaw / 2), Math.sin(pitch / 2), Math.cos(pitch / 2)];
    const q = [cy * sp, sy * cp, -sy * sp, cy * cp];
    const [x, y, z, w] = q;
    return { q, right: [1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y)], up: [2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x)], back: [2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y)] };
  }

  /** How far ahead of the camera the room is, m, where the picture is at x, y (-1 to 1). */
  function ahead(eye, { right, up, back }, x, y) {
    const [a, b] = [(x + LENS[2]) / LENS[0], (y + LENS[3]) / LENS[1]];
    let wall = Infinity;
    let into = 0;
    let out = Infinity;
    for (let i = 0; i < 3; i++) {
      const way = a * right[i] + b * up[i] - back[i];
      wall = Math.min(wall, Math.max((ROOM[0][i] - eye[i]) / way, (ROOM[1][i] - eye[i]) / way));
      const [n, m] = [(POST[0][i] - eye[i]) / way, (POST[1][i] - eye[i]) / way];
      into = Math.max(into, Math.min(n, m));
      out = Math.min(out, Math.max(n, m));
    }
    return into && into < out ? into : wall;
  }

  const normal = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  /** Something that wanders: smooth over some 12 cells, and from one picture to the next much as it was. */
  function field(keeps) {
    const wide = Math.ceil(COLS / 12) + 2;
    const values = Float32Array.from({ length: wide * (Math.ceil(ROWS / 12) + 2) }, normal);
    return {
      next: () => values.forEach((x, i) => (values[i] = x * keeps + normal() * Math.sqrt(1 - keeps * keeps))),
      at(c, r) {
        const [i, j] = [Math.floor(c / 12), Math.floor(r / 12)];
        const [a, b] = [c / 12 - i, r / 12 - j];
        const v = (x, y) => values[x + y * wide];
        return (v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b;
      },
    };
  }
  const [far, sideways, upwards] = [field(0.7), field(0.5), field(0.5)];

  function depthMap(eye, axes) {
    const exact = new Float32Array(COLS * ROWS);
    if (madeUp.rough) for (const it of [far, sideways, upwards]) it.next();
    for (let i = 0; i < exact.length; i++) {
      let [c, r, more] = [i % COLS, Math.floor(i / COLS), 1];
      if (madeUp.rough) [c, r, more] = [c + 1.2 * sideways.at(c, r), r + 1.2 * upwards.at(c, r), madeUp.rough === 'edges' ? 1 : 1 + 0.025 * far.at(c, r)];
      const u = ((c + 0.5) / COLS - CUT) / (1 - 2 * CUT);
      exact[i] = more * ahead(eye, axes, 2 * u - 1, 1 - (2 * (r + 0.5)) / ROWS);
    }
    return Uint16Array.from(exact, (_, i) => {
      let [sum, n] = [0, 0];
      for (const j of [i, i - 1, i + 1, i - COLS, i + COLS]) if (j >= 0 && j < exact.length) [sum, n] = [sum + exact[j], n + 1];
      return Math.round((sum / n) * 1000);
    });
  }

  const vec = (v) => `vec3(${v.map((n) => n.toFixed(4)).join()})`;
  const PICTURE = `#version 300 es
    precision highp float;
    uniform vec3 eye, right, up, back;
    in vec2 at;
    out vec4 colour;
    void main() {
      vec2 ray = (at + vec2(${LENS[2]}, ${LENS[3]})) / vec2(${LENS[0]}, ${LENS[1]});
      vec3 way = ray.x * right + ray.y * up - back;
      vec3 far = max((${vec(ROOM[0])} - eye) / way, (${vec(ROOM[1])} - eye) / way);
      vec3 n = (${vec(POST[0])} - eye) / way, m = (${vec(POST[1])} - eye) / way;
      vec3 a = min(n, m), b = max(n, m);
      float into = max(a.x, max(a.y, a.z)), t = min(far.x, min(far.y, far.z));
      bool post = into > 0.0 && into < min(b.x, min(b.y, b.z));
      vec3 p = eye + way * (post ? into : t);
      vec3 tile = floor(p * 3.0 + 0.013);
      float some = fract(sin(dot(tile, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      colour = vec4(post ? vec3(0.75, 0.55, 0.3) * (0.7 + 0.4 * some) : vec3(0.2, 0.26, 0.36) + 0.35 * some, 1.0);
      ${MARKS.map(({ at, size, colour }) => `if (distance(p, ${vec(at)}) < ${size}) colour = vec4(${vec(colour)}, 1.0);`).join('\n')}
    }`;
  const FILL = '#version 300 es\nout vec2 at; void main() { at = vec2(gl_VertexID % 2, gl_VertexID / 2) * 4.0 - 1.0; gl_Position = vec4(at, 0.0, 1.0); }';

  /** A texture that can be drawn to. */
  function canvasOf(gl, width, height) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height); // and as Chrome's, it says nothing of how to read it
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return { texture, framebuffer };
  }

  window.XRWebGLLayer = class {
    constructor(_, gl) {
      this.framebuffer = canvasOf(gl, 64, 40).framebuffer;
    }
  };
  window.XRWebGLBinding = class {
    constructor(_, gl) {
      this.gl = gl;
      this.canvas = canvasOf(gl, WIDTH, HEIGHT);
      this.program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, FILL], [gl.FRAGMENT_SHADER, PICTURE]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(this.program, shader);
      }
      gl.linkProgram(this.program);
      if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) throw new Error(`the made-up room: ${gl.getProgramInfoLog(this.program)}`);
    }
    getCameraImage({ its }) {
      const { gl, program, canvas } = this;
      gl.bindFramebuffer(gl.FRAMEBUFFER, canvas.framebuffer);
      gl.viewport(0, 0, WIDTH, HEIGHT);
      gl.useProgram(program);
      for (const [name, value] of Object.entries(its)) gl.uniform3fv(gl.getUniformLocation(program, name), value);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.useProgram(null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return canvas.texture;
    }
  };

  class Session extends EventTarget {
    waiting = [];
    count = 0;
    map = null;
    timer = setInterval(() => this.tick(), 1000 / 30);
    updateRenderState() {}
    async requestReferenceSpace(type) {
      return { type };
    }
    requestAnimationFrame(fn) {
      this.waiting.push(fn);
    }
    async end() {
      if (!this.timer) throw new DOMException('it has ended', 'InvalidStateError');
      clearInterval(this.timer);
      this.timer = 0;
      madeUp.session = null;
      this.dispatchEvent(new Event('end'));
    }
    tick() {
      const now = performance.now();
      const place = madeUp.place(now);
      const { q, ...axes } = turn(place);
      const [a, b, c, d] = LENS;
      const point = ([x, y, z, w]) => ({ x, y, z, w });
      const view = {
        transform: { position: point([...place.at, 1]), orientation: point(q) },
        projectionMatrix: Float32Array.of(a, 0, 0, 0, 0, b, 0, 0, c, d, -1, -1, 0, 0, -0.2, 0),
        camera: { width: WIDTH, height: HEIGHT, its: { eye: place.at, ...axes } },
      };
      const frame = {
        getViewerPose: () => (madeUp.knowsPlace ? { transform: view.transform, views: [view] } : null),
        getDepthInformation: () => {
          if (!madeUp.measures) throw new DOMException('no depth was asked for', 'InvalidStateError');
          if (madeUp.knowsDepth && (!this.map || this.count++ % madeUp.every === 0)) this.map = depthMap(place.at, axes).buffer;
          return madeUp.knowsDepth
            ? { width: COLS, height: ROWS, rawValueToMeters: 0.001, data: this.map, normDepthBufferFromNormView: { matrix: Float32Array.of(1 - 2 * CUT, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, CUT, 0, 0, 1) } }
            : null;
        },
      };
      for (const fn of this.waiting.splice(0)) fn(now, frame);
    }
  }

  const xr = {
    isSessionSupported: async (mode) => mode === 'immersive-ar',
    async requestSession(mode, asked) {
      if (!navigator.userActivation.isActive) throw new DOMException('only a tap may start it', 'SecurityError');
      // AR needs the camera for itself.
      const camera = document.getElementById('preview').srcObject?.getVideoTracks()[0];
      madeUp.asked.push({ mode, ...asked, over: asked.domOverlay?.root.id, cameraFree: camera?.readyState !== 'live' });
      if (madeUp.refuse) throw new DOMException('no', madeUp.refuse);
      return (madeUp.session = new Session());
    },
  };
  Object.defineProperty(Navigator.prototype, 'xr', { value: xr, configurable: true });
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {}; // the real one waits for a device
})();
