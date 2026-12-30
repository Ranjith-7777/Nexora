/* The line that runs through the home page. It is one tube in WebGL whose points
   are given by four formulas: a lamp cord, a flat line, a weave, and a drawing
   of a finished room. Scrolling moves the points from one formula to the next. */

type Vec = [number, number, number];
type Drawing = { points: Float32Array; marks: Vec[] };
export type Room = "workstation" | "living";

const MARKS = 9;
const BEADS = 25;
const SIDES = 8;
const EYE = 4;

const clamp = (v: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (v: number) => {
  const k = clamp(v);
  return k * k * (3 - 2 * k);
};
const span = (v: number, from: number, to: number) =>
  clamp((v - from) / (to - from));
const rgb = (hex: string) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/* ----- the two drawings: corners in centimetres-ish units, then rounded ----- */

function ring(
  x: number,
  y: number,
  z: number,
  r: number,
  from: number,
  turns: number,
): Vec[] {
  const steps = Math.max(8, Math.round(Math.abs(turns) * 40));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + (turns * Math.PI * 2 * i) / steps;
    return [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
  });
}

const rooms: Record<Room, { line: Vec[]; marks: Vec[] }> = {
  workstation: {
    line: [
      [-104, 0, 16],
      [-84, 0, 16],
      [-84, 44, 16],
      [-72, 44, 0],
      // desk lamp
      [-72, 47, -6],
      [-60, 68, -6],
      [-76, 90, -6],
      [-88, 82, -6],
      [-70, 100, -6],
      [-62, 88, -6],
      [-73, 91, -3],
      [-57, 68, -3],
      [-68, 44, 0],
      // screen
      [-26, 44, -4],
      [-26, 55, -10],
      [-52, 55, -10],
      [-52, 96, -10],
      [16, 96, -10],
      [16, 55, -10],
      [-18, 55, -10],
      [-18, 44, -4],
      // tower, with two fans in one figure of eight
      [30, 44, 14],
      [30, 100, 14],
      [68, 100, 14],
      [68, 86, 14],
      ...ring(49, 84, 15, 10, 0, -0.75),
      ...ring(49, 62, 15, 11, Math.PI / 2, 1),
      ...ring(49, 84, 17, 10, -Math.PI / 2, 0.25),
      [68, 81, 14],
      [68, 44, 14],
      // desk edge and leg
      [86, 44, 16],
      [86, 0, 16],
      [106, 0, 16],
    ],
    marks: [
      [-76, 88, -4],
      [-18, 76, -10],
      [49, 84, 15],
      [49, 62, 15],
      [-84, 22, 16],
      [86, 22, 16],
      [2, 44, 6],
    ],
  },
  living: {
    line: [
      [-108, 0, 10],
      [-88, 0, 0],
      // floor lamp
      [-88, 82, 0],
      [-104, 82, 0],
      [-96, 104, 0],
      [-76, 104, 0],
      [-68, 82, 0],
      [-84, 82, 2],
      [-84, 0, 2],
      // sofa: arm, back, arm
      [-52, 0, 12],
      [-52, 10, 14],
      [-62, 12, 14],
      [-62, 38, 14],
      [-44, 42, 14],
      [-42, 22, 14],
      [-42, 32, -6],
      [-42, 64, -10],
      [40, 64, -10],
      [40, 24, 0],
      [0, 24, 14],
      [0, 60, -10],
      [-1, 24, 15],
      [-40, 23, 16],
      [-40, 11, 16],
      [42, 11, 16],
      [42, 40, 14],
      [60, 38, 14],
      [60, 11, 14],
      [50, 9, 14],
      [50, 0, 12],
      // side table with a plant
      [74, 0, 6],
      [78, 36, 6],
      [70, 38, 6],
      [84, 38, 6],
      [82, 52, 6],
      [90, 54, 6],
      [80, 84, 6],
      [96, 58, 6],
      [104, 80, 6],
      [100, 52, 6],
      [96, 38, 6],
      [110, 38, 6],
      [102, 35, 6],
      [106, 0, 6],
      [118, 0, 10],
    ],
    marks: [
      [-86, 93, 0],
      [-20, 44, -8],
      [20, 44, -8],
      [-52, 26, 14],
      [51, 26, 14],
      [90, 45, 6],
      [80, 86, 6],
    ],
  },
};

function draw(room: Room, count: number): Drawing {
  const corners = rooms[room].line;
  const dense: Vec[] = [corners[0]];
  const lerp = (a: Vec, b: Vec, k: number): Vec => [
    mix(a[0], b[0], k),
    mix(a[1], b[1], k),
    mix(a[2], b[2], k),
  ];
  const length = (a: Vec, b: Vec) =>
    Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  for (let i = 1; i < corners.length - 1; i++) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]];
    const before = length(a, b);
    const after = length(b, c);
    const start = lerp(b, a, Math.min(4.5, before / 2) / (before || 1));
    const end = lerp(b, c, Math.min(4.5, after / 2) / (after || 1));
    for (let s = 0; s <= 6; s++) {
      const k = s / 6;
      dense.push(lerp(lerp(start, b, k), lerp(b, end, k), k));
    }
  }
  dense.push(corners[corners.length - 1]);

  const reach = [0];
  for (let i = 1; i < dense.length; i++)
    reach.push(reach[i - 1] + length(dense[i - 1], dense[i]));
  const total = reach[reach.length - 1];
  const points = new Float32Array(count * 3);
  for (let i = 0, j = 1; i < count; i++) {
    const at = (total * i) / (count - 1);
    while (j < dense.length - 1 && reach[j] < at) j++;
    const p = lerp(
      dense[j - 1],
      dense[j],
      span(at, reach[j - 1], reach[j] || 1),
    );
    points.set([p[0] / 100, (p[1] - 50) / 100, p[2] / 100], i * 3);
  }
  return {
    points,
    marks: rooms[room].marks.map(([x, y, z]) => [
      x / 100,
      (y - 50) / 100,
      z / 100,
    ]),
  };
}

/* ----- WebGL ----- */

const PLACE = `uniform float aspect;
vec4 place(vec3 q) {
  float w = ${EYE.toFixed(1)} - q.z;
  return vec4(q.x * ${EYE.toFixed(1)} / aspect, q.y * ${EYE.toFixed(1)}, -q.z * .25 * w, w);
}`;

const TUBE = [
  `attribute vec3 q, n; varying vec3 side; varying float across; ${PLACE}
   void main() { side = n; across = q.x / aspect; gl_Position = place(q); }`,
  `precision mediump float;
   varying vec3 side; varying float across;
   uniform vec3 shade, body, shine, shade2, body2, shine2; uniform float front;
   void main() {
     float turned = smoothstep(front + .12, front - .12, across);
     float lit = dot(normalize(side), vec3(-.42, .7, .58));
     vec3 low = mix(shade, shade2, turned), base = mix(body, body2, turned), high = mix(shine, shine2, turned);
     gl_FragColor = vec4(mix(mix(low, base, smoothstep(-.35, -.05, lit)), high, smoothstep(.74, .86, lit)), 1.);
   }`,
];

const BEAD = [
  `attribute vec3 q; attribute float size; uniform float scale; ${PLACE}
   void main() { gl_Position = place(q); gl_PointSize = size * scale * ${EYE.toFixed(1)} / gl_Position.w; }`,
  `precision mediump float;
   uniform vec3 body, shine;
   void main() {
     vec2 p = gl_PointCoord - .5;
     float d = length(p);
     if (d > .5) discard;
     gl_FragColor = vec4(mix(shine, body, smoothstep(.13, .16, length(p + vec2(.14, .16)))), 1.);
   }`,
];

function compile(gl: WebGLRenderingContext, [vertex, fragment]: string[]) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  return {
    program,
    attribute: (name: string) => gl.getAttribLocation(program, name),
    uniform: (name: string) => gl.getUniformLocation(program, name),
  };
}

/* ----- the scroll: when each change happens, and the colours on the way ----- */

const CHANGES = [
  [0.04, 0.27],
  [0.38, 0.52],
  [0.6, 0.8],
];
const BEATS = [
  [-1, 0.07],
  [0.21, 0.36],
  [0.44, 0.58],
  [0.72, 2],
];
const AIR: [number, number[]][] = (
  [
    [0, "#cfe0ec"],
    [0.1, "#cfe0ec"],
    [0.24, "#e3dff0"],
    [0.36, "#e3dff0"],
    [0.47, "#fbdcc6"],
    [0.58, "#fbdcc6"],
    [0.72, "#fff3da"],
    [1, "#fff3da"],
  ] as const
).map(([at, hex]) => [at, rgb(hex)]);
const RED = ["#762319", "#c8452f", "#ee9a84"].map(rgb);
const BLUE = ["#1c2750", "#34437f", "#7f8bbd"].map(rgb);
const PAINT = [RED, BLUE, RED, RED];

function airAt(p: number) {
  const next = Math.max(
    1,
    AIR.findIndex(([at]) => at >= p),
  );
  const [from, a] = AIR[next - 1];
  const [to, b] = AIR[next];
  return a.map((v, i) => Math.round(mix(v, b[i], span(p, from, to)) * 255));
}

export type CableParts = {
  story: HTMLElement;
  pin: HTMLElement;
  canvas: HTMLCanvasElement;
  lamp: SVGSVGElement;
  glow: HTMLElement;
  land: SVGSVGElement;
  beats: HTMLElement[];
};

/** Starts the story, or returns null when WebGL is missing so the page can stay as plain text. */
export function startCable(parts: CableParts) {
  const { story, pin, canvas, lamp, glow, land, beats } = parts;
  const context = canvas.getContext("webgl", { antialias: true, alpha: true });
  if (!context) return null;
  const gl = context;
  const tube = compile(gl, TUBE);
  const bead = compile(gl, BEAD);
  if (!tube || !bead) return null;

  const N = innerWidth < 860 ? 1300 : 2000;
  const drawings = {
    workstation: draw("workstation", N),
    living: draw("living", N),
  };
  let current = drawings.workstation;
  let previous = current;
  let fresh = 1;

  const path = new Float32Array(N * 3);
  const skin = new Float32Array(N * SIDES * 6);
  const faces = new Uint16Array((N - 1) * SIDES * 6);
  for (let i = 0, k = 0; i < N - 1; i++)
    for (let s = 0; s < SIDES; s++, k += 6) {
      const a = i * SIDES + s;
      const b = i * SIDES + ((s + 1) % SIDES);
      faces.set([a, b, a + SIDES, b, b + SIDES, a + SIDES], k);
    }
  const beads = new Float32Array(BEADS * 4);
  const skinBuffer = gl.createBuffer();
  const beadBuffer = gl.createBuffer();
  const faceBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faceBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, faces, gl.STATIC_DRAW);
  gl.enable(gl.DEPTH_TEST);

  let W = 0;
  let H = 0;
  let aspect = 1;
  let wide = true;
  let gap = 0.2;
  let level = -0.36;
  let scale = 0.5;
  let middle = { x: 0, y: 0 };
  let hang = { x: 0, y: 0, coil: 0.1, turns: 14 };

  function resize() {
    W = pin.clientWidth;
    H = pin.clientHeight;
    aspect = W / H;
    wide = W > 860;
    const sharp = Math.min(devicePixelRatio, wide ? 2 : 1.75);
    canvas.width = Math.round(W * sharp);
    canvas.height = Math.round(H * sharp);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gap = Math.max(0.17, aspect * 0.086);
    level = wide ? -0.36 : -0.2;
    hang = wide
      ? { x: aspect * 0.4, y: 0.2, coil: 0.085, turns: 15 }
      : { x: aspect * 0.3, y: 0.62, coil: 0.045, turns: 11 };
    scale = wide
      ? Math.min(0.94, aspect * 0.435)
      : Math.min(0.62, aspect * 0.84);
    middle = wide ? { x: aspect * 0.425, y: -0.06 } : { x: 0, y: 0.4 };
    lamp.style.height = `${H * (wide ? 0.33 : 0.17)}px`;
  }

  /* ----- the four shapes; each writes point t (0 to 1) into `out` ----- */
  const out: Vec = [0, 0, 0];
  const top = { x: 0, y: 0 };
  const sag = { x: 0, y: 0 };
  const end = { x: 0, y: 0 };
  let tight = 0;
  let snap = 0;
  let turn = 0;
  let clock = 0;

  function pull(k: number, sway: number) {
    const far = aspect * 1.35;
    const g = ease(span(k, 0, 0.62));
    const u = 1 - g;
    end.x =
      u * u * (hang.x + sway) +
      2 * u * g * (hang.x - aspect * 0.1) -
      g * g * far;
    end.y =
      u * u * hang.y +
      2 * u * g * Math.min(hang.y, level - 0.5) +
      g * g * level;
    top.x = mix(hang.x, far, ease(span(k, 0.08, 0.42)));
    top.y = mix(1.4, level, ease(span(k, 0.34, 0.7)));
    sag.x = (top.x + end.x) / 2;
    sag.y = (top.y + end.y) / 2 - Math.sin(Math.PI * span(k, 0.04, 0.76)) * 0.5;
    tight = ease(span(k, 0.42, 0.84));
    const rest = span(k, 0.7, 1);
    snap = Math.sin(rest * Math.PI * 5) * (1 - rest) ** 2 * 0.26;
  }

  function cord(t: number) {
    const u = 1 - t;
    const x = u * u * top.x + 2 * u * t * sag.x + t * t * end.x;
    const y = u * u * top.y + 2 * u * t * sag.y + t * t * end.y;
    let tx = u * (sag.x - top.x) + t * (end.x - sag.x);
    let ty = u * (sag.y - top.y) + t * (end.y - sag.y);
    const size = Math.hypot(tx, ty) || 1;
    tx /= size;
    ty /= size;
    // the coil sits in the middle of the cord, with straight ends like a keyboard cable
    const wound = ease(span(t, 0.2, 0.32)) * ease(span(1 - t, 0.1, 0.2));
    const angle = span(t, 0.2, 0.9) * hang.turns * Math.PI * 2;
    const r = hang.coil * wound * (1 - tight);
    const c = Math.cos(angle) * r;
    const s = Math.sin(angle) * r;
    out[0] = x - ty * c - tx * s * 0.24;
    out[1] = y + tx * c - ty * s * 0.24 + Math.cos((x / far()) * 1.57) * snap;
    out[2] = s;
  }
  const far = () => aspect * 1.35;

  function flat(t: number) {
    out[0] = (t - 0.5) * aspect * 2.7;
    out[1] = level;
    out[2] = 0;
  }

  function weave(t: number) {
    const x = (t - 0.5) * aspect * 2.7;
    const step = x / gap;
    const swell =
      0.62 +
      0.26 * Math.sin(step * 0.5 - clock * 1.7) +
      0.12 * Math.sin(step * 1.2 + clock * 2.6);
    out[0] = x;
    out[1] =
      level + Math.sin((step + 0.5) * Math.PI) * swell * (wide ? 0.27 : 0.2);
    out[2] = Math.cos((step + 0.5) * Math.PI) * 0.12;
  }

  function stand(x: number, y: number, z: number) {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    out[0] = middle.x + (x * c + z * s) * scale;
    out[1] = middle.y + y * scale;
    out[2] = (z * c - x * s) * scale;
  }

  function drawn(t: number, i: number) {
    const k = ease(fresh * 1.6 - t * 0.6);
    const j = i * 3;
    const a = previous.points;
    const b = current.points;
    stand(
      mix(a[j], b[j], k),
      mix(a[j + 1], b[j + 1], k),
      mix(a[j + 2], b[j + 2], k),
    );
  }

  const shape = (which: number, t: number, i: number) => {
    if (which === 0) cord(t);
    else if (which === 1) flat(t);
    else if (which === 2) weave(t);
    else drawn(t, i);
  };

  function buildSkin(radius: number) {
    let ux = 0;
    let uy = 0;
    let uz = 1;
    for (let i = 0, o = 0; i < N; i++) {
      const a = 3 * Math.max(0, i - 1);
      const b = 3 * Math.min(N - 1, i + 1);
      let tx = path[b] - path[a];
      let ty = path[b + 1] - path[a + 1];
      let tz = path[b + 2] - path[a + 2];
      const size = Math.hypot(tx, ty, tz) || 1;
      tx /= size;
      ty /= size;
      tz /= size;
      // carry the side vector along the line so the tube never twists
      const along = ux * tx + uy * ty + uz * tz;
      ux -= along * tx;
      uy -= along * ty;
      uz -= along * tz;
      let width = Math.hypot(ux, uy, uz);
      if (width < 0.001) {
        ux = ty;
        uy = -tx;
        uz = 0;
        width = Math.hypot(ux, uy) || 1;
      }
      ux /= width;
      uy /= width;
      uz /= width;
      const vx = ty * uz - tz * uy;
      const vy = tz * ux - tx * uz;
      const vz = tx * uy - ty * ux;
      for (let s = 0; s < SIDES; s++) {
        const angle = (s / SIDES) * Math.PI * 2;
        const c = Math.cos(angle);
        const e = Math.sin(angle);
        const nx = c * ux + e * vx;
        const ny = c * uy + e * vy;
        const nz = c * uz + e * vz;
        skin[o++] = path[3 * i] + nx * radius;
        skin[o++] = path[3 * i + 1] + ny * radius;
        skin[o++] = path[3 * i + 2] + nz * radius;
        skin[o++] = nx;
        skin[o++] = ny;
        skin[o++] = nz;
      }
    }
  }

  let frame = 0;
  let last = 0;
  let seen = -1;
  let sway = 0;
  let scrolled = scrollY;
  let air = "";

  function render(ms: number) {
    frame = requestAnimationFrame(render);
    const box = story.getBoundingClientRect();
    if (box.bottom < 0 || document.hidden) return;
    const now = ms / 1000;
    const step = Math.min(0.05, now - last);
    last = now;
    const p = clamp(-box.top / Math.max(1, box.height - H));
    seen = seen < 0 ? p : seen + (p - seen) * (1 - Math.exp(-step * 9));
    if (Math.abs(p - seen) < 0.0002) seen = p;
    sway += (clamp((scrolled - scrollY) * 0.004, -0.2, 0.2) - sway) * step * 4;
    scrolled = scrollY;
    clock = now;
    fresh = Math.min(1, fresh + step / 1.6);

    const phase = CHANGES.filter(([from]) => seen >= from).length - 1;
    const k = phase < 0 ? 0 : span(seen, CHANGES[phase][0], CHANGES[phase][1]);
    const one = Math.max(0, phase);
    const two = Math.min(3, phase + 1);
    pull(phase > 0 ? 1 : k, Math.sin(now * 1.15) * 0.035 + sway);
    turn =
      (1 - ease(span(seen, 0.6, 0.86))) * -1.1 -
      0.3 +
      Math.sin(now * 0.4) * 0.09;

    for (let i = 0; i < N; i++) {
      const t = i / (N - 1);
      const m = ease(k * 1.7 - t * 0.7); // the change runs along the line
      shape(one, t, i);
      let [x, y, z] = out;
      if (phase > 0 && m > 0) {
        shape(two, t, i);
        x = mix(x, out[0], m);
        y = mix(y, out[1], m);
        z = mix(z, out[2], m);
      }
      path[3 * i] = x;
      path[3 * i + 1] = y;
      path[3 * i + 2] = z;
    }
    const thick = wide
      ? [0.02, 0.014, 0.022, 0.0155]
      : [0.013, 0.01, 0.015, 0.0095];
    buildSkin(mix(thick[one], thick[two], k));

    // the parts: loose on the line, then each in its place in the room
    const placed = ease(span(seen, 0.62, 0.8));
    const arrive = ease(span(seen, 0.19, 0.29));
    for (let i = 0; i < BEADS; i++) {
      const slot = i - (BEADS - 1) / 2;
      const mark = Math.abs(slot) < MARKS / 2 ? slot + (MARKS - 1) / 2 : -1;
      const spot = current.marks[mark];
      let [x, y, z] = [slot * gap, level, 0.03];
      let size = arrive * (wide ? 0.066 : 0.05);
      if (spot) {
        stand(...spot);
        x = mix(x, out[0], placed);
        y = mix(y, out[1], placed);
        z = mix(z, out[2] + 0.03, placed);
        size *= mix(1, 0.72, placed);
      } else size *= 1 - placed;
      // WebGL draws a zero-size point as one pixel, so hidden parts go off screen
      beads.set([x, size > 0.002 ? y : 9, z, size], i * 4);
    }

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(tube!.program);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faceBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, skinBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, skin, gl.DYNAMIC_DRAW);
    for (const [name, offset] of [
      ["q", 0],
      ["n", 12],
    ] as const) {
      const at = tube!.attribute(name);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 24, offset);
    }
    gl.uniform1f(tube!.uniform("aspect"), aspect);
    gl.uniform1f(
      tube!.uniform("front"),
      mix(-1.5, 1.5, phase > 0 ? k : span(k, 0.5, 0.95)),
    );
    ["shade", "body", "shine"].forEach((name, i) => {
      gl.uniform3fv(tube!.uniform(name), PAINT[one][i]);
      gl.uniform3fv(tube!.uniform(`${name}2`), PAINT[phase < 0 ? 0 : two][i]);
    });
    gl.drawElements(gl.TRIANGLES, faces.length, gl.UNSIGNED_SHORT, 0);

    if (arrive > 0) {
      gl.useProgram(bead!.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, beadBuffer);
      gl.bufferData(gl.ARRAY_BUFFER, beads, gl.DYNAMIC_DRAW);
      const at = bead!.attribute("q");
      const size = bead!.attribute("size");
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(size);
      gl.vertexAttribPointer(size, 1, gl.FLOAT, false, 16, 12);
      gl.uniform1f(bead!.uniform("aspect"), aspect);
      gl.uniform1f(bead!.uniform("scale"), canvas.height / 2);
      gl.uniform3fv(bead!.uniform("body"), BLUE[1]);
      gl.uniform3fv(bead!.uniform("shine"), BLUE[2]);
      gl.drawArrays(gl.POINTS, 0, BEADS);
    }

    /* ----- what is not in the canvas: lamp, glow, hills, words ----- */
    const lean = Math.atan2(sag.x - end.x, sag.y - end.y);
    const gone = phase > 0 || end.x < -aspect * 1.2;
    lamp.style.visibility = gone ? "hidden" : "visible";
    lamp.style.transform = `translate(${(end.x / aspect + 1) * (W / 2)}px, ${(1 - end.y) * (H / 2)}px) translateX(-50%) rotate(${lean}rad)`;
    glow.style.transform = `translate(-50%, ${ease(span(seen, 0.02, 0.24)) * H * 1.2}px)`;
    const nextAir = `rgb(${airAt(seen).join(" ")})`;
    if (nextAir !== air) {
      air = nextAir;
      document.documentElement.style.setProperty("--air", air);
    }
    land.style.opacity = String(1 - span(seen, 0.56, 0.7));
    land.style.transform = `translateY(${span(seen, 0, 0.6) * 20}%)`;
    beats.forEach((beat, i) => {
      const [from, to] = BEATS[i];
      const shown = Math.min(
        i ? span(seen, from, from + 0.035) : 1,
        1 - span(seen, to, to + 0.035),
      );
      beat.style.opacity = String(shown);
      beat.style.visibility = shown ? "visible" : "hidden";
      beat.style.transform = `translateY(${(seen < from + 0.04 ? 1 - shown : shown - 1) * 3}rem)`;
    });
  }

  resize();
  const watcher = new ResizeObserver(resize);
  watcher.observe(pin);
  frame = requestAnimationFrame((ms) => {
    last = ms / 1000;
    render(ms);
  });

  return {
    show(room: Room) {
      if (drawings[room] === current) return;
      previous = current;
      current = drawings[room];
      fresh = 0;
    },
    stop() {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      document.documentElement.style.removeProperty("--air");
      for (const element of [lamp, glow, land, ...beats])
        element.removeAttribute("style");
    },
  };
}
