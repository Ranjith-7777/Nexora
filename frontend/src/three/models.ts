import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  PlaneGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { colours, dice, type Surfaces } from "./surfaces";

/* Every product in the catalogue as real geometry, in metres, standing on y = 0.
   Sizes come from the published attributes, so a 325 mm card really is longer
   than a 285 mm one. The shapes are representative: no real product is copied. */

export type Attributes = Record<string, string>;
type Maker = (at: Attributes, on: Surfaces, seed: number) => Group;

const number = (value: string | undefined, fallback: number) =>
  Number(value) > 0 ? Number(value) : fallback;

function add(
  group: Group,
  geometry: BufferGeometry,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = !material.transparent;
  group.add(mesh);
  return mesh;
}
/** A box whose edges catch the light. `y` is its bottom. */
function box(
  group: Group,
  [w, h, d]: [number, number, number],
  material: Material,
  x = 0,
  y = 0,
  z = 0,
  round = 0.012,
) {
  const radius = Math.min(round, w / 2.01, h / 2.01, d / 2.01);
  return add(
    group,
    radius > 0.0004
      ? new RoundedBoxGeometry(w, h, d, 3, radius)
      : new BoxGeometry(w, h, d),
    material,
    x,
    y + h / 2,
    z,
  );
}
function rod(
  group: Group,
  from: [number, number, number],
  to: [number, number, number],
  start: number,
  end: number,
  material: Material,
  sides = 20,
) {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const mesh = add(
    group,
    new CylinderGeometry(end, start, a.distanceTo(b), sides),
    material,
  );
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.quaternion.setFromUnitVectors(
    new Vector3(0, 1, 0),
    b.sub(a).normalize(),
  );
  return mesh;
}
function tube(
  group: Group,
  points: [number, number, number][],
  radius: number,
  material: Material,
  steps = 48,
) {
  return add(
    group,
    new TubeGeometry(
      new CatmullRomCurve3(points.map((point) => new Vector3(...point))),
      steps,
      radius,
      10,
    ),
    material,
  );
}
function turned(group: Group, profile: [number, number][], material: Material) {
  return add(
    group,
    new LatheGeometry(
      profile.map(([x, y]) => new Vector2(x, y)),
      56,
    ),
    material,
  );
}
/** A fan facing +z, centred on the group's origin. */
export function fan(
  on: Surfaces,
  radius: number,
  blade: string,
  ring?: string,
  blades = 9,
) {
  const group = new Group();
  const wheel = new Group();
  wheel.name = "fan";
  const shape = new Shape();
  shape.moveTo(radius * 0.2, -radius * 0.06);
  shape.quadraticCurveTo(
    radius * 0.6,
    -radius * 0.28,
    radius * 0.93,
    -radius * 0.02,
  );
  shape.lineTo(radius * 0.88, radius * 0.24);
  shape.quadraticCurveTo(
    radius * 0.5,
    radius * 0.1,
    radius * 0.2,
    radius * 0.14,
  );
  const flat = new ExtrudeGeometry(shape, {
    depth: radius * 0.04,
    bevelEnabled: false,
    curveSegments: 6,
  });
  const material = on.plain(blade, 0.5);
  for (let index = 0; index < blades; index++) {
    const mesh = add(wheel, flat, material);
    mesh.rotation.z = (index / blades) * Math.PI * 2;
    mesh.castShadow = false;
  }
  const hub = add(
    wheel,
    new CylinderGeometry(radius * 0.26, radius * 0.28, radius * 0.16, 28),
    material,
    0,
    0,
    radius * 0.05,
  );
  hub.rotation.x = Math.PI / 2;
  group.add(wheel);
  if (ring)
    add(
      group,
      new TorusGeometry(radius * 0.99, radius * 0.045, 10, 48),
      on.plain(ring, 0.45),
    );
  return group;
}
const face = (pen: CanvasRenderingContext2D, size: number, weight = 800) => {
  pen.font = `${weight} ${size}px "Anek Latin Variable", sans-serif`;
};

const graphite = "#2f3038";
const shrouds = ["#34353d", "#e6e2da", "#304999", "#34353d"];
const accents = ["#d45b3d", "#a9b5e4", "#ffd486", "#1c7a5c"];
const pick = <T>(list: T[], seed: number) => list[seed % list.length];

/* ---------------------------------------------------------------- PC parts */

const processor: Maker = (at, on, seed) => {
  const group = new Group();
  const size = 0.04;
  box(group, [size, 0.0016, size], on.plain("#27513f", 0.5), 0, 0, 0, 0.0006);
  box(
    group,
    [size * 0.9, 0.0008, size * 0.9],
    on.metal("#d6a441", 0.4),
    0,
    -0.0005,
    0,
    0,
  );
  const lid = new Shape();
  const r = size * 0.4;
  const c = size * 0.09;
  lid.moveTo(-r + c, -r);
  for (const [x, y] of [
    [r - c, -r],
    [r - c, -r + c * 0.6],
    [r, -r + c],
    [r, r - c],
    [r - c, r - c * 0.6],
    [r - c, r],
    [-r + c, r],
    [-r + c, r - c * 0.6],
    [-r, r - c],
    [-r, -r + c],
    [-r + c, -r + c * 0.6],
  ])
    lid.lineTo(x, y);
  const plate = add(
    group,
    new ExtrudeGeometry(lid, {
      depth: 0.002,
      bevelSize: 0.0005,
      bevelThickness: 0.0005,
      bevelSegments: 2,
    }),
    on.metal("#cfd2d8", 0.3),
    0,
    0.0018,
    0,
  );
  plate.rotation.x = -Math.PI / 2;
  const cores = at.cores ?? "8";
  const mark = add(
    group,
    new PlaneGeometry(size * 0.6, size * 0.6),
    on.print(`cpu|${cores}|${at.socket}`, 256, 256, (pen) => {
      pen.fillStyle = "#4b4e57";
      pen.textAlign = "center";
      face(pen, 104);
      pen.fillText(cores, 128, 128);
      face(pen, 34, 700);
      pen.fillText("CORES", 128, 172);
      face(pen, 26, 600);
      pen.fillText(at.socket ?? "", 128, 216);
    }),
    0,
    0.0045,
    0,
  );
  mark.rotation.x = -Math.PI / 2;
  const random = dice(seed);
  for (let index = 0; index < 14; index++) {
    const side = index % 4;
    const along = (random() - 0.5) * size * 0.75;
    const edge = size * 0.455;
    box(
      group,
      [0.0014, 0.0009, 0.0009],
      on.plain("#b9a07a", 0.5),
      side < 2 ? along : side === 2 ? edge : -edge,
      0.0016,
      side < 2 ? (side ? edge : -edge) : along,
      0,
    );
  }
  return group;
};

/** Lies along x, fans facing +z, gold edge pointing to -y. */
const graphicsCard: Maker = (at, on, seed) => {
  const group = new Group();
  const length = number(at.length_mm, 285) / 1000;
  const height = 0.115;
  const deep = 0.046;
  const shell = on.plain(pick(shrouds, seed), 0.42, 0.25);
  const light = pick(shrouds, seed) === "#e6e2da";
  const outline = new Shape();
  const l = length / 2;
  outline.moveTo(-l, 0);
  outline.lineTo(l - 0.02, 0);
  outline.lineTo(l, 0.024);
  outline.lineTo(l, height);
  outline.lineTo(-l + 0.03, height);
  outline.lineTo(-l, height - 0.022);
  add(
    group,
    new ExtrudeGeometry(outline, {
      depth: deep - 0.006,
      bevelSize: 0.003,
      bevelThickness: 0.003,
      bevelSegments: 3,
    }),
    shell,
    0,
    0,
    -deep / 2 + 0.003,
  );
  // back plate and circuit board
  box(
    group,
    [length * 0.98, height * 0.95, 0.003],
    on.metal(light ? "#b9bcc4" : "#4b4d57", 0.45),
    0,
    0.003,
    -deep / 2 - 0.003,
    0.001,
  );
  const count = length > 0.3 ? 3 : 2;
  const radius = Math.min(0.049, length / count / 2 - 0.004);
  for (let index = 0; index < count; index++) {
    const x = (index - (count - 1) / 2) * (length / count) * 0.98;
    const well = add(
      group,
      new CylinderGeometry(radius * 1.06, radius * 1.06, 0.004, 48),
      on.plain("#17181c", 0.8),
      x,
      height / 2,
      deep / 2 - 0.0002,
    );
    well.rotation.x = Math.PI / 2;
    const blades = fan(
      on,
      radius,
      light ? "#8f929c" : "#565864",
      pick(accents, seed),
      11,
    );
    blades.position.set(x, height / 2, deep / 2 + 0.003);
    group.add(blades);
  }
  // slot bracket, gold edge, power plug
  box(
    group,
    [0.002, height + 0.014, deep + 0.006],
    on.metal(),
    -l - 0.002,
    -0.009,
    0,
    0.0005,
  );
  box(
    group,
    [0.085, 0.009, 0.0018],
    on.metal("#d6a441", 0.35),
    -l + 0.085,
    -0.009,
    -deep / 2 + 0.004,
    0,
  );
  box(
    group,
    [0.036, 0.008, 0.01],
    on.plain("#101114", 0.6),
    l * 0.35,
    height,
    -0.01,
    0.001,
  );
  return group;
};

/** Lies in the x-y plane, components facing +z. */
const motherboard: Maker = (at, on, seed) => {
  const group = new Group();
  const w = 0.244;
  const h = at.form_factor === "Micro-ATX" ? 0.244 : 0.305;
  const dark = on.metal("#555866", 0.45);
  const black = on.plain("#1d1e24", 0.6);
  box(group, [w, h, 0.002], on.plain("#26313a", 0.55), 0, 0, 0, 0.001);
  const line = on.plain("#3f5561", 0.55);
  const random = dice(seed + 3);
  for (let index = 0; index < 26; index++)
    box(
      group,
      [0.02 + random() * 0.07, 0.0008, 0.0002],
      line,
      (random() - 0.5) * w * 0.75,
      random() * h * 0.92 + 0.01,
      0.0011,
      0,
    );
  // socket and its cover frame
  const top = h - 0.075;
  box(
    group,
    [0.052, 0.06, 0.004],
    on.metal("#9da2ad", 0.35),
    -0.012,
    top - 0.03,
    0.003,
    0.002,
  );
  box(
    group,
    [0.038, 0.038, 0.002],
    on.metal("#d6a441", 0.5),
    -0.012,
    top - 0.019,
    0.0055,
    0.0005,
  );
  // cooling blocks round the socket
  box(group, [0.026, 0.095, 0.03], dark, -0.068, top - 0.045, 0.016, 0.004);
  box(group, [0.1, 0.022, 0.026], dark, -0.012, h - 0.028, 0.014, 0.004);
  for (let index = 0; index < 5; index++)
    box(
      group,
      [0.027, 0.002, 0.031],
      black,
      -0.068,
      top - 0.03 + index * 0.016,
      0.0165,
      0,
    );
  // rear ports
  box(
    group,
    [0.022, 0.135, 0.034],
    on.plain("#343641", 0.5),
    -w / 2 + 0.012,
    h - 0.145,
    0.018,
    0.003,
  );
  // memory slots
  const slots = number(at.memory_slots, 4);
  for (let index = 0; index < slots; index++)
    box(
      group,
      [0.0065, 0.13, 0.008],
      index % 2 ? on.plain("#8890a8", 0.5) : black,
      0.05 + index * 0.0105,
      top - 0.065,
      0.005,
      0.0008,
    );
  // expansion slots, drive cover, chipset block
  for (const [y, wide] of [
    [0.105, 0.09],
    [0.03, 0.09],
  ])
    box(
      group,
      [wide, 0.0075, 0.01],
      on.metal("#a9adb8", 0.35),
      -0.035,
      y,
      0.006,
      0.001,
    );
  box(group, [0.1, 0.022, 0.007], dark, -0.035, 0.07, 0.0045, 0.002);
  box(group, [0.055, 0.055, 0.009], dark, 0.066, 0.045, 0.0055, 0.006);
  box(
    group,
    [0.03, 0.003, 0.0095],
    on.plain(pick(accents, seed), 0.45),
    0.066,
    0.072,
    0.0056,
    0.0005,
  );
  // capacitors, a round clock battery and the drive sockets
  const can = on.metal("#b9bcc4", 0.3);
  for (let index = 0; index < 9; index++) {
    const mesh = add(
      group,
      new CylinderGeometry(0.0032, 0.0032, 0.009, 14),
      can,
      -0.045 + (index % 5) * 0.0115,
      top - 0.052 - Math.floor(index / 5) * 0.012,
      0.006,
    );
    mesh.rotation.x = Math.PI / 2;
  }
  const battery = add(
    group,
    new CylinderGeometry(0.01, 0.01, 0.003, 30),
    can,
    0.022,
    0.085,
    0.003,
  );
  battery.rotation.x = Math.PI / 2;
  for (let index = 0; index < 3; index++)
    box(
      group,
      [0.012, 0.012, 0.009],
      black,
      w / 2 - 0.009,
      0.03 + index * 0.018,
      0.006,
      0.001,
    );
  // main power socket
  box(
    group,
    [0.008, 0.052, 0.012],
    on.plain("#d8d2c4", 0.6),
    w / 2 - 0.009,
    h * 0.45,
    0.007,
    0.001,
  );
  return group;
};

const memoryStick = (at: Attributes, on: Surfaces, seed: number) => {
  const group = new Group();
  const small = at.form_factor === "SO-DIMM";
  const w = small ? 0.0696 : 0.133;
  const h = 0.031;
  box(group, [w, h, 0.0013], on.plain("#26313a", 0.5), 0, 0, 0, 0.0004);
  box(group, [w * 0.95, 0.0035, 0.0016], on.metal("#d6a441", 0.35), 0, 0, 0, 0);
  if (small) {
    for (let index = 0; index < 4; index++)
      box(
        group,
        [0.0125, 0.011, 0.002],
        on.plain("#15161a", 0.5),
        -0.025 + index * 0.0166,
        0.011,
        0.001,
        0.0004,
      );
  } else {
    const cover = on.metal(
      pick(["#4a4d5a", "#c7cad2", "#3b57ad", "#4a4d5a"], seed),
      0.36,
    );
    box(group, [w, 0.03, 0.0072], cover, 0, 0.0055, 0, 0.0016);
    for (let index = 0; index < 9; index++)
      box(
        group,
        [w / 9 - 0.004, 0.0085, 0.0066],
        cover,
        (index - 4) * (w / 9),
        0.0345,
        0,
        0.0012,
      );
    box(
      group,
      [w * 0.34, 0.004, 0.0076],
      on.plain(pick(accents, seed), 0.4),
      -w * 0.22,
      0.019,
      0,
      0.0006,
    );
  }
  const text = at.capacity_gb ?? "32";
  const label = add(
    group,
    new PlaneGeometry(0.03, 0.012),
    on.print(`ram|${text}|${at.memory_type}`, 300, 120, (pen) => {
      pen.fillStyle = "#f4f1ec";
      face(pen, 62);
      pen.fillText(`${text} GB`, 10, 64);
      face(pen, 34, 600);
      pen.fillText(at.memory_type ?? "", 10, 104);
    }),
    small ? 0 : w * 0.3,
    0.018,
    0.0041,
  );
  label.castShadow = false;
  if (small) label.visible = false;
  return group;
};
const memory: Maker = (at, on, seed) => {
  const group = new Group();
  for (const side of [0, 1]) {
    const stick = memoryStick(at, on, seed);
    stick.position.set(side ? 0.012 : -0.01, 0, side ? -0.026 : 0);
    group.add(stick);
  }
  return group;
};

const storage: Maker = (at, on, seed) => {
  const group = new Group();
  const w = 0.08;
  box(group, [w, 0.0012, 0.022], on.plain("#26313a", 0.5), 0, 0, 0, 0.0003);
  box(
    group,
    [0.0035, 0.0014, 0.0195],
    on.metal("#d6a441", 0.35),
    -w / 2 + 0.0018,
    0,
    0,
    0,
  );
  const size = Number(at.capacity_gb ?? 1024);
  const text = size >= 1024 ? `${size / 1024} TB` : `${size} GB`;
  if (at.interface?.endsWith("5.0")) {
    const block = on.metal(pick(["#4a4d5a", "#3b57ad"], seed), 0.38);
    box(group, [0.07, 0.003, 0.0225], block, 0.003, 0.0012, 0, 0.0006);
    for (let index = 0; index < 7; index++)
      box(
        group,
        [0.07, 0.004, 0.0014],
        block,
        0.003,
        0.004,
        (index - 3) * 0.0033,
        0.0004,
      );
  } else {
    for (let index = 0; index < 3; index++)
      box(
        group,
        [0.0135, 0.0014, 0.016],
        on.plain("#15161a", 0.45),
        -0.02 + index * 0.019,
        0.0012,
        0,
        0.0004,
      );
    const label = add(
      group,
      new PlaneGeometry(0.052, 0.0165),
      on.print(`ssd|${text}`, 520, 165, (pen) => {
        pen.fillStyle = "#f4f1ec";
        pen.fillRect(0, 0, 520, 165);
        pen.fillStyle = pick(accents, seed);
        pen.fillRect(0, 0, 22, 165);
        pen.fillStyle = "#30142d";
        face(pen, 82);
        pen.fillText(text, 46, 88);
        face(pen, 36, 600);
        pen.fillText("NVMe, M.2 2280", 48, 138);
      }),
      0.006,
      0.0029,
      0,
    );
    label.rotation.x = -Math.PI / 2;
  }
  return group;
};

const powerSupply: Maker = (at, on, seed) => {
  const group = new Group();
  const w = number(at.length_mm, 160) / 1000;
  const h = 0.086;
  const d = 0.15;
  const shell = on.plain(pick(["#34353d", "#dedad2"], seed), 0.55, 0.3);
  box(group, [w, h, d], shell, 0, 0, 0, 0.003);
  const well = add(
    group,
    new CylinderGeometry(0.062, 0.062, 0.002, 56),
    on.plain("#131417", 0.8),
    0,
    h + 0.0003,
    0,
  );
  well.castShadow = false;
  const blades = fan(on, 0.058, "#5b5e6a", undefined, 9);
  blades.rotation.x = -Math.PI / 2;
  blades.position.set(0, h + 0.0005, 0);
  group.add(blades);
  for (let index = 1; index <= 5; index++) {
    const ring = add(
      group,
      new TorusGeometry(index * 0.0122, 0.0009, 6, 48),
      on.metal("#9da2ad"),
      0,
      h + 0.012,
      0,
    );
    ring.rotation.x = Math.PI / 2;
  }
  for (const turn of [0, Math.PI / 2]) {
    const bar = box(
      group,
      [0.124, 0.0012, 0.002],
      on.metal("#9da2ad"),
      0,
      h + 0.0114,
      0,
      0,
    );
    bar.rotation.y = turn + Math.PI / 4;
  }
  const watts = at.power_w ?? "650";
  add(
    group,
    new PlaneGeometry(w * 0.8, h * 0.62),
    on.print(
      `psu|${watts}|${at.efficiency_rating}|${seed % 2}`,
      640,
      320,
      (pen) => {
        pen.fillStyle = seed % 2 ? "#30142d" : "#f4f1ec";
        face(pen, 168);
        pen.fillText(`${watts} W`, 16, 170);
        pen.fillStyle = at.efficiency_rating === "Gold" ? "#d6a441" : "#9aa5bd";
        face(pen, 62, 700);
        pen.fillText(at.efficiency_rating ?? "", 20, 258);
      },
    ),
    0,
    h / 2,
    d / 2 + 0.0006,
  );
  const sockets = new Group();
  for (let index = 0; index < 6; index++)
    box(
      sockets,
      [0.004, 0.012, 0.02],
      on.plain("#101114", 0.6),
      0,
      index < 3 ? 0.05 : 0.02,
      (index % 3) * 0.034 - 0.034,
      0.001,
    );
  sockets.position.x = w / 2;
  group.add(sockets);
  return group;
};

/** The parts seen through the glass, each on the axis it is fitted along. */
export type CaseParts = {
  case: Group;
  panel: Mesh;
  board: Group;
  card: Group;
  cooler: Group;
  memory: Group;
  /** Where the longest card may end, from the slot side. */
  inner: { left: number; right: number; slot: number; wall: number };
};

/** Front of the case at +x, glass side at +z, so the inside faces the room. */
export function buildCase(
  at: Attributes,
  on: Surfaces,
  seed: number,
  fitted?: { card?: Attributes; cardSeed?: number },
): CaseParts {
  const group = new Group();
  const long = number(at.depth_mm, 430) / 1000;
  const h = number(at.height_mm, 450) / 1000;
  const wide = number(at.width_mm, 215) / 1000;
  const shade = pick(["#34353d", "#ece7dd", "#3f4f86", "#34353d"], seed);
  const shell = on.plain(shade, 0.48, 0.2);
  const inside = on.plain(shade === "#ece7dd" ? "#d5d0c6" : "#24252c", 0.75);
  const t = 0.006;
  const foot = 0.014;
  for (const x of [-long / 2 + 0.05, long / 2 - 0.05])
    for (const z of [-wide / 2 + 0.03, wide / 2 - 0.03])
      box(group, [0.04, foot, 0.022], on.plain("#17181c", 0.8), x, 0, z, 0.003);
  const y = foot;
  const tall = h - foot;
  box(group, [long, t, wide], shell, 0, y, 0, 0.002);
  box(group, [long, t, wide], shell, 0, h - t, 0, 0.002);
  box(group, [long, tall, t], shell, 0, y, -wide / 2 + t / 2, 0.002);
  box(group, [t, tall, wide], shell, -long / 2 + t / 2, y, 0, 0.002);
  box(
    group,
    [long - 0.02, tall - 0.02, 0.002],
    inside,
    0,
    y + 0.01,
    -wide / 2 + 0.012,
    0,
  );
  // front: a frame with two fans behind ribs
  box(group, [0.012, tall, wide], shell, long / 2 - 0.006, y, 0, 0.004);
  const radius = Math.min(0.07, wide / 2 - 0.022);
  for (const share of [0.3, 0.68]) {
    const front = fan(on, radius, "#6a6d7a", pick(accents, seed));
    front.rotation.y = Math.PI / 2;
    front.position.set(long / 2 + 0.002, y + tall * share, 0);
    group.add(front);
  }
  // rear fan
  const rear = fan(on, 0.055, "#6a6d7a", pick(accents, seed));
  rear.rotation.y = Math.PI / 2;
  rear.position.set(-long / 2 + 0.014, h - 0.12, 0.012);
  group.add(rear);
  // power supply cover
  const shroud = 0.1;
  box(
    group,
    [long - 0.018, shroud, wide - 0.018],
    inside,
    0,
    y + t,
    -0.002,
    0.003,
  );
  box(
    group,
    [0.08, 0.004, 0.002],
    on.plain(pick(accents, seed), 0.45),
    long / 2 - 0.09,
    y + t + 0.05,
    wide / 2 - 0.0095,
    0,
  );
  // vents on the roof, power light
  for (let index = 0; index < 11; index++)
    box(
      group,
      [long * 0.5, 0.0015, 0.004],
      on.plain("#17181c", 0.8),
      -0.02,
      h - 0.0006,
      (index - 5) * 0.013,
      0,
    );
  const lamp = add(
    group,
    new SphereGeometry(0.004, 12, 10),
    on.glow("#7de0a0", 1.4),
    long / 2 - 0.035,
    h + 0.001,
    wide / 2 - 0.03,
  );
  lamp.castShadow = false;

  const wall = -wide / 2 + 0.018;
  const base = y + t + shroud + 0.012;
  const left = -long / 2 + 0.012;
  const room = h - base - 0.018;
  const board = motherboard(
    { form_factor: room < 0.3 ? "Micro-ATX" : "ATX", memory_slots: "4" },
    on,
    seed,
  );
  const boardTall = room < 0.3 ? 0.244 : 0.305;
  const fit = Math.min(1, room / boardTall);
  board.scale.set(1, fit, 1);
  board.position.set(left + 0.124, base, wall);
  group.add(board);
  const top = base + boardTall * fit;

  const cooler = airCooler(0.12, on, seed);
  cooler.rotation.x = Math.PI / 2;
  cooler.position.set(left + 0.112, top - 0.083, wall + 0.008);
  group.add(cooler);

  const sticks = new Group();
  for (const offset of [0, 0.021]) {
    const stick = memoryStick(
      { capacity_gb: "16", memory_type: "DDR5" },
      on,
      seed,
    );
    stick.rotation.set(Math.PI / 2, Math.PI / 2, 0, "YXZ");
    stick.rotation.set(0, 0, Math.PI / 2);
    stick.rotateX(Math.PI / 2);
    stick.position.x = offset;
    sticks.add(stick);
  }
  sticks.position.set(left + 0.176, top - 0.075, wall + 0.006);
  group.add(sticks);

  // The card stands on its gold edge against the board, fans facing down.
  const card = new Group();
  const cardAt = fitted?.card ?? { length_mm: "285" };
  const body = graphicsCard(cardAt, on, fitted?.cardSeed ?? seed);
  body.rotation.x = Math.PI / 2;
  body.position.x = number(cardAt.length_mm, 285) / 2000;
  card.add(body);
  const slot = Math.min(base + 0.112, top - 0.17);
  card.position.set(left + 0.004, slot, wall + 0.014);
  group.add(card);

  const panel = add(
    group,
    new BoxGeometry(long - 0.016, tall - 0.012, 0.004),
    on.glass("#bccbe6", 0.14),
    0,
    y + tall / 2,
    wide / 2 - 0.002,
  );
  panel.name = "panel";
  return {
    case: group,
    panel,
    board,
    card,
    cooler,
    memory: sticks,
    inner: {
      left,
      right: left + number(at.gpu_clearance_mm, 360) / 1000,
      slot,
      wall,
    },
  };
}
const cabinet: Maker = (at, on, seed) => buildCase(at, on, seed).case;

/** A fin tower on y, fan facing +x. */
function airCooler(height: number, on: Surfaces, seed: number) {
  const group = new Group();
  const fins = on.metal("#c3c7cf", 0.4);
  box(group, [0.04, 0.008, 0.04], on.metal("#b87a4b", 0.35), 0, 0, 0, 0.002);
  for (const x of [-0.012, 0.012])
    for (const z of [-0.036, -0.012, 0.012, 0.036])
      rod(
        group,
        [x, 0.006, z * 0.3],
        [x, height, z],
        0.003,
        0.003,
        on.metal("#b87a4b", 0.3),
        10,
      );
  const count = Math.round((height - 0.045) / 0.0045);
  for (let index = 0; index < count; index++)
    box(group, [0.046, 0.0012, 0.112], fins, 0, 0.04 + index * 0.0045, 0, 0);
  box(
    group,
    [0.05, 0.004, 0.116],
    on.plain(pick(["#2f3038", "#ece7dd"], seed), 0.45),
    0,
    height,
    0,
    0.0015,
  );
  const side = Math.min(0.12, height - 0.03);
  const blades = fan(on, side / 2 - 0.005, "#6a6d7a", pick(accents, seed));
  blades.rotation.y = Math.PI / 2;
  blades.position.set(0.041, height - side / 2, 0);
  group.add(blades);
  const frame = on.plain(graphite, 0.6);
  for (const end of [-1, 1]) {
    box(
      group,
      [0.022, side, 0.004],
      frame,
      0.034,
      height - side,
      (end * side) / 2,
      0.001,
    );
    box(
      group,
      [0.022, 0.004, side],
      frame,
      0.034,
      end < 0 ? height - side : height - 0.004,
      0,
      0.001,
    );
  }
  return group;
}
const cooler: Maker = (at, on, seed) => {
  const height = number(at.height_mm, 160) / 1000;
  if (at.cooling_type !== "Liquid") return airCooler(height, on, seed);
  const group = new Group();
  const black = on.plain("#292a31", 0.55);
  // radiator with two fans, standing up
  box(group, [0.272, 0.12, 0.027], black, 0, 0, -0.03, 0.003);
  for (let index = 0; index < 40; index++)
    box(
      group,
      [0.0012, 0.1, 0.0275],
      on.metal("#5b5e6a", 0.5),
      -0.118 + index * 0.00605,
      0.01,
      -0.03,
      0,
    );
  for (const x of [-0.062, 0.062]) {
    box(group, [0.12, 0.12, 0.004], black, x, 0, -0.0145, 0.004);
    const well = add(
      group,
      new CylinderGeometry(0.056, 0.056, 0.005, 48),
      on.plain("#131417", 0.8),
      x,
      0.06,
      -0.0125,
    );
    well.rotation.x = Math.PI / 2;
    const blades = fan(
      on,
      0.053,
      pick(["#6a6d7a", "#e6e2da"], seed),
      pick(accents, seed),
    );
    blades.position.set(x, 0.06, -0.0085);
    group.add(blades);
  }
  // pump head and its two hoses
  turned(
    group,
    [
      [0, 0],
      [0.034, 0],
      [0.034, 0.03],
      [0.031, 0.036],
      [0, 0.036],
    ],
    black,
  ).position.set(0.03, 0, 0.09);
  const eye = add(
    group,
    new CylinderGeometry(0.024, 0.024, 0.002, 40),
    on.glow(pick(accents, seed), 0.7),
    0.03,
    0.037,
    0.09,
  );
  eye.castShadow = false;
  for (const side of [0, 0.022])
    tube(
      group,
      [
        [0.138, 0.03 + side, -0.03],
        [0.18, 0.035 + side, 0],
        [0.155, 0.03 + side * 0.6, 0.075],
        [0.066, 0.02, 0.08 + side],
      ],
      0.0055,
      on.plain("#1a1b20", 0.85),
    );
  return group;
};

const scenery = (pen: CanvasRenderingContext2D, w: number, h: number) => {
  const sky = pen.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#c5dcec");
  sky.addColorStop(1, "#ffe9a9");
  pen.fillStyle = sky;
  pen.fillRect(0, 0, w, h);
  pen.fillStyle = "#fff6dc";
  pen.beginPath();
  pen.arc(w * 0.7, h * 0.36, h * 0.15, 0, 7);
  pen.fill();
  for (const [y, lift, fill] of [
    [0.62, 0.16, "#e8b4a0"],
    [0.74, 0.12, "#b9788a"],
    [0.86, 0.08, "#642757"],
  ] as const) {
    pen.fillStyle = fill;
    pen.beginPath();
    pen.moveTo(0, h);
    pen.lineTo(0, h * y);
    pen.bezierCurveTo(
      w * 0.25,
      h * (y - lift),
      w * 0.4,
      h * (y - lift * 0.4),
      w * 0.55,
      h * y,
    );
    pen.bezierCurveTo(
      w * 0.7,
      h * (y - lift),
      w * 0.9,
      h * (y - lift),
      w,
      h * (y - lift * 0.3),
    );
    pen.lineTo(w, h);
    pen.fill();
  }
};

const monitor: Maker = (at, on) => {
  const group = new Group();
  const diagonal = number(at.diagonal_in, 27) * 0.0254;
  const w = diagonal * 0.8716;
  const h = diagonal * 0.4903;
  const lift = 0.12;
  const metal = on.metal("#b5b9c3", 0.4);
  const shell = on.plain(graphite, 0.5);
  box(group, [w + 0.014, h + 0.02, 0.018], shell, 0, lift, 0, 0.006);
  box(
    group,
    [w * 0.5, h * 0.45, 0.03],
    shell,
    0,
    lift + h * 0.25,
    -0.018,
    0.012,
  );
  const screen = add(
    group,
    new PlaneGeometry(w, h),
    on.print("screen", 1024, 576, (pen) => scenery(pen, 1024, 576), {
      emissive: true,
      roughness: 0.3,
    }),
    0,
    lift + h / 2 + 0.013,
    0.0094,
  );
  screen.name = "screen";
  screen.castShadow = false;
  box(group, [0.05, lift + h * 0.4, 0.014], metal, 0, 0.004, -0.045, 0.005);
  box(group, [0.05, 0.014, 0.05], metal, 0, lift + h * 0.36, -0.03, 0.004);
  box(
    group,
    [Math.min(0.26, w * 0.45), 0.008, 0.18],
    metal,
    0,
    0,
    -0.025,
    0.004,
  );
  return group;
};

const peripheral: Maker = (at, on, seed) => {
  const group = new Group();
  const light = seed % 4 < 2;
  if (at.device_type === "Mouse") {
    const shell = on.plain(light ? "#ece7dd" : graphite, 0.45);
    const body = add(
      group,
      new SphereGeometry(0.05, 40, 28),
      shell,
      0,
      0.004,
      0,
    );
    body.scale.set(0.62, 0.72, 1.08);
    // flat underside
    const position = body.geometry.attributes.position;
    for (let index = 0; index < position.count; index++)
      if (position.getY(index) < 0)
        position.setY(index, position.getY(index) * 0.08);
    body.geometry.computeVertexNormals();
    const seam = box(
      group,
      [0.0012, 0.004, 0.05],
      on.plain("#17181c", 0.8),
      0,
      0.037,
      0.022,
      0,
    );
    seam.rotation.x = 0.35;
    const wheel = add(
      group,
      new CylinderGeometry(0.009, 0.009, 0.007, 24),
      on.plain(pick(accents, seed), 0.5),
      0,
      0.034,
      0.026,
    );
    wheel.rotation.z = Math.PI / 2;
    return group;
  }
  const w = 0.36;
  const d = 0.125;
  const board = box(
    group,
    [w, 0.018, d],
    on.metal(light ? "#c3c7cf" : "#4a4d5a", 0.4),
    0,
    0.003,
    0,
    0.006,
  );
  board.rotation.x = 0.05;
  const cap = on.plain(light ? "#f4f1ec" : "#3b3c46", 0.62);
  const second = on.plain(light ? "#c9cdda" : "#565864", 0.62);
  const accent = on.plain(pick(accents, seed), 0.55);
  const unit = 0.0228;
  const rows = [
    Array(15).fill(1),
    [1.5, ...Array(12).fill(1), 1.5],
    [1.8, ...Array(11).fill(1), 2.2],
    [2.3, ...Array(10).fill(1), 2.7],
    [1.4, 1.2, 1.4, 6, 1.4, 1.2, 1.2, 1.2],
  ] as number[][];
  rows.forEach((row, line) => {
    let x = -w / 2 + 0.009;
    for (const [index, wide] of row.entries()) {
      const width = wide * unit;
      const edge = index === 0 || index === row.length - 1 || line === 4;
      const key = box(
        group,
        [width - 0.003, 0.009, unit - 0.003],
        line === 0 && index === 0
          ? accent
          : edge && !(line === 4 && wide === 6)
            ? second
            : cap,
        x + width / 2,
        0.0215 - (line - 2) * 0.0012,
        (line - 2) * unit,
        0.002,
      );
      key.castShadow = false;
      x += width;
    }
  });
  return group;
};

/* --------------------------------------------------------------- furniture */

const clothColour = (at: Attributes) => {
  const shade = colours[at.colour] ?? colours.Sand;
  return at.colour === "Natural" ? "#ead9ba" : shade;
};
const legs = (at: Attributes, on: Surfaces) =>
  at.material === "Powder-coated steel"
    ? on.plain("#3f3d45", 0.45, 0.3)
    : on.wood(at.material === "Ash" ? colours.Ash : colours.Oak);

const bed: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 160) / 100;
  const d = number(at.depth_cm, 200) / 100;
  const frame = on.body(at.material, at.colour);
  const head = Math.max(0.85, number(at.height_cm, 90) / 100);
  box(group, [w + 0.1, 0.13, d + 0.08], frame, 0, 0.17, 0, 0.03);
  for (const x of [-w / 2 + 0.05, w / 2 - 0.05])
    for (const z of [-d / 2 + 0.08, d / 2 - 0.08])
      rod(group, [x, 0, z], [x, 0.18, z], 0.022, 0.032, legs(at, on));
  if (at.style === "Minimal") {
    for (let index = 0; index < 9; index++)
      box(
        group,
        [0.03, head - 0.3, 0.028],
        frame,
        (index - 4) * (w / 8.6),
        0.24,
        -d / 2 - 0.03,
        0.012,
      );
    box(
      group,
      [w + 0.1, 0.05, 0.05],
      frame,
      0,
      head - 0.06,
      -d / 2 - 0.03,
      0.02,
    );
  } else {
    const back = on.fabric(clothColour(at));
    const parts = at.style === "Mid-century" ? 1 : 3;
    for (let index = 0; index < parts; index++)
      box(
        group,
        [(w + 0.1) / parts - 0.012, head - 0.22, 0.11],
        back,
        (index - (parts - 1) / 2) * ((w + 0.1) / parts),
        0.22,
        -d / 2 - 0.04,
        0.045,
      );
  }
  const sheet = on.fabric("#f7f2e8");
  box(group, [w, 0.2, d], sheet, 0, 0.27, 0, 0.07);
  const cover = on.fabric(clothColour(at));
  box(group, [w + 0.05, 0.11, d * 0.66], cover, 0, 0.4, d * 0.18, 0.05);
  box(
    group,
    [w + 0.055, 0.115, 0.2],
    on.fabric("#f2e6cf"),
    0,
    0.405,
    -d * 0.12,
    0.05,
  );
  for (const x of [-w / 4, w / 4]) {
    const pillow = box(
      group,
      [w / 2 - 0.1, 0.15, 0.36],
      sheet,
      x,
      0.45,
      -d / 2 + 0.25,
      0.07,
    );
    pillow.rotation.x = 0.32;
  }
  return group;
};

const sofa: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 195) / 100;
  const d = number(at.depth_cm, 95) / 100;
  const seats = number(at.seats, 3);
  const cloth =
    at.material === "Leather"
      ? on.plain(
          at.colour === "Charcoal"
            ? "#46414a"
            : (colours[at.colour] ?? colours.Sand),
          0.42,
          0,
          { clearcoat: 0.25, clearcoatRoughness: 0.5 },
        )
      : on.fabric(clothColour(at), at.material === "Velvet" ? 1 : 0.4);
  const arm = at.style === "Minimal" ? 0.11 : 0.18;
  const seat = 0.43;
  for (const x of [-w / 2 + 0.09, w / 2 - 0.09])
    for (const z of [-d / 2 + 0.1, d / 2 - 0.1])
      rod(
        group,
        [x * 1.01, 0, z],
        [x, 0.15, z],
        0.014,
        0.024,
        on.wood(colours.Walnut),
      );
  box(group, [w, 0.16, d - 0.04], cloth, 0, 0.13, 0, 0.05);
  for (const side of [-1, 1])
    box(
      group,
      [arm, at.style === "Mid-century" ? 0.4 : 0.47, d],
      cloth,
      side * (w / 2 - arm / 2),
      0.13,
      0,
      0.065,
    );
  box(group, [w - arm, 0.64, 0.2], cloth, 0, 0.14, -d / 2 + 0.1, 0.08);
  const inner = w - arm * 2;
  for (let index = 0; index < seats; index++) {
    const x = (index - (seats - 1) / 2) * (inner / seats);
    box(
      group,
      [inner / seats - 0.008, 0.17, d - 0.24],
      cloth,
      x,
      seat - 0.15,
      0.1,
      0.055,
    );
    const back = box(
      group,
      [inner / seats - 0.015, 0.42, 0.17],
      cloth,
      x,
      seat,
      -d / 2 + 0.24,
      0.075,
    );
    back.rotation.x = -0.14;
  }
  const cushion = box(
    group,
    [0.42, 0.4, 0.13],
    on.fabric("#d45b3d"),
    -inner / 2 + 0.2,
    seat + 0.02,
    -d / 2 + 0.38,
    0.06,
  );
  cushion.rotation.set(-0.3, 0.22, 0.1);
  return group;
};

const table: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 85) / 100;
  const d = number(at.depth_cm, 55) / 100;
  const h = number(at.height_cm, 72) / 100;
  const top = on.body(at.material, at.colour);
  const leg = at.material === "Powder-coated steel" ? top : legs(at, on);
  if (at.shape === "Round") {
    const r = Math.max(w, d) / 2;
    turned(
      group,
      [
        [0, h - 0.032],
        [r - 0.02, h - 0.032],
        [r - 0.003, h - 0.02],
        [r, h - 0.008],
        [r - 0.008, h],
        [0, h],
      ],
      top,
    );
    if (at.style === "Contemporary") {
      rod(group, [0, 0.02, 0], [0, h - 0.03, 0], 0.035, 0.028, leg);
      turned(
        group,
        [
          [0, 0],
          [r * 0.62, 0],
          [r * 0.6, 0.014],
          [0.06, 0.026],
          [0, 0.03],
        ],
        leg,
      );
    } else
      for (let index = 0; index < 3; index++) {
        const turn = (index / 3) * Math.PI * 2 + 0.5;
        const out = r * 0.86;
        rod(
          group,
          [Math.cos(turn) * out, 0, Math.sin(turn) * out],
          [Math.cos(turn) * r * 0.55, h - 0.03, Math.sin(turn) * r * 0.55],
          0.012,
          0.022,
          leg,
        );
      }
    return group;
  }
  box(group, [w, 0.032, d], top, 0, h - 0.032, 0, 0.01);
  const splay = at.style === "Mid-century" ? 0.05 : 0;
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      if (at.style === "Minimal")
        box(
          group,
          [0.036, h - 0.03, 0.036],
          leg,
          x * (w / 2 - 0.03),
          0,
          z * (d / 2 - 0.03),
          0.006,
        );
      else
        rod(
          group,
          [x * (w / 2 - 0.05 + splay), 0, z * (d / 2 - 0.05 + splay * 0.6)],
          [x * (w / 2 - 0.08), h - 0.03, z * (d / 2 - 0.07)],
          0.012,
          0.022,
          leg,
        );
  for (const z of [-1, 1])
    box(
      group,
      [w - 0.14, 0.05, 0.018],
      leg,
      0,
      h - 0.082,
      z * (d / 2 - 0.06),
      0.004,
    );
  return group;
};

const chair: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 50) / 100;
  const seat = number(at.seat_height_cm, 45) / 100;
  const cloth = on.fabric(clothColour(at));
  const wood = legs(at, on);
  const half = w / 2 - 0.035;
  const back = seat + 0.4;
  box(group, [w, 0.065, w * 0.96], cloth, 0, seat - 0.055, 0.01, 0.03);
  box(group, [w - 0.05, 0.03, w * 0.86], wood, 0, seat - 0.08, 0, 0.01);
  for (const x of [-1, 1]) {
    rod(
      group,
      [x * (half + 0.025), 0, w / 2 - 0.01],
      [x * half, seat - 0.05, w / 2 - 0.06],
      0.011,
      0.018,
      wood,
    );
    rod(
      group,
      [x * (half + 0.02), 0, -w / 2 - 0.05],
      [x * half, seat - 0.04, -w / 2 + 0.05],
      0.011,
      0.019,
      wood,
    );
    rod(
      group,
      [x * half, seat - 0.05, -w / 2 + 0.05],
      [x * (half - 0.015), back - 0.05, -w / 2 - 0.055],
      0.018,
      0.013,
      wood,
    );
  }
  if (at.style === "Minimal") {
    for (const y of [0.17, 0.29]) {
      const slat = tube(
        group,
        [
          [-half, seat + y, -w / 2 - 0.02],
          [0, seat + y + 0.005, -w / 2 - 0.075],
          [half, seat + y, -w / 2 - 0.02],
        ],
        0.024,
        wood,
      );
      slat.scale.y = 1;
    }
  } else {
    // a padded back that curves round the sitter
    const bend = new Shape();
    const r = w * 1.05;
    const spread = Math.asin(Math.min(0.95, (w / 2 + 0.005) / r));
    bend.absarc(0, 0, r, -Math.PI / 2 - spread, -Math.PI / 2 + spread, false);
    bend.absarc(
      0,
      0,
      r - 0.04,
      -Math.PI / 2 + spread,
      -Math.PI / 2 - spread,
      true,
    );
    const pad = add(
      group,
      new ExtrudeGeometry(bend, {
        depth: at.style === "Mid-century" ? 0.17 : 0.27,
        bevelSize: 0.014,
        bevelThickness: 0.02,
        bevelSegments: 5,
        curveSegments: 22,
      }),
      cloth,
      0,
      back + 0.01,
      -w / 2 - 0.045 + r,
    );
    pad.rotation.x = Math.PI / 2;
  }
  if (at.style === "Mid-century")
    for (const x of [-1, 1]) {
      box(
        group,
        [0.035, 0.022, w * 0.9],
        wood,
        x * (w / 2 + 0.01),
        seat + 0.19,
        0,
        0.01,
      );
      rod(
        group,
        [x * (w / 2 + 0.012), seat - 0.06, w / 2 - 0.07],
        [x * (w / 2 + 0.01), seat + 0.2, w / 2 - 0.08],
        0.014,
        0.012,
        wood,
      );
    }
  return group;
};

const wardrobe: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 120) / 100;
  const h = number(at.height_cm, 195) / 100;
  const d = number(at.depth_cm, 55) / 100;
  const doors = number(at.doors, 3);
  const body = on.body(at.material, at.colour);
  const foot = at.style === "Minimal" ? 0.05 : 0.14;
  box(group, [w, h - foot, d], body, 0, foot, 0, 0.012);
  if (foot > 0.1)
    for (const x of [-w / 2 + 0.07, w / 2 - 0.07])
      for (const z of [-d / 2 + 0.07, d / 2 - 0.07])
        rod(group, [x, 0, z], [x, foot + 0.01, z], 0.013, 0.02, legs(at, on));
  else
    box(
      group,
      [w - 0.06, foot, d - 0.08],
      on.plain("#3f3d45", 0.7),
      0,
      0,
      0,
      0,
    );
  box(
    group,
    [w - 0.02, h - foot - 0.03, 0.002],
    on.plain("#4a3a34", 0.9),
    0,
    foot + 0.015,
    d / 2,
    0,
  );
  const wide = (w - 0.03) / doors;
  const brass = on.metal("#c79a4b", 0.32);
  for (let index = 0; index < doors; index++) {
    const x = (index - (doors - 1) / 2) * wide;
    box(
      group,
      [wide - 0.007, h - foot - 0.036, 0.02],
      body,
      x,
      foot + 0.018,
      d / 2 + 0.009,
      0.006,
    );
    if (at.style === "Contemporary")
      for (let slat = 0; slat < 7; slat++)
        box(
          group,
          [0.006, h - foot - 0.12, 0.007],
          body,
          x + (slat - 3) * (wide / 8),
          foot + 0.06,
          d / 2 + 0.021,
          0.003,
        );
    const side = index < doors / 2 ? 1 : -1;
    box(
      group,
      [0.014, 0.17, 0.022],
      brass,
      x + side * (wide / 2 - 0.045),
      h * 0.5,
      d / 2 + 0.03,
      0.006,
    );
  }
  return group;
};

const rug: Maker = (at, on, seed) => {
  const group = new Group();
  const w = number(at.width_cm, 160) / 100;
  const d = number(at.depth_cm, 230) / 100;
  const base = clothColour(at);
  const ink =
    {
      Sand: "#a63721",
      Olive: "#f2e6cf",
      Charcoal: "#e9d9bb",
      Natural: "#304999",
    }[at.colour] ?? "#a63721";
  const pattern = seed % 3;
  const material = on.print(
    `rug|${base}|${pattern}`,
    1024,
    Math.round((1024 * w) / d),
    (pen) => {
      const { width, height } = pen.canvas;
      pen.fillStyle = base;
      pen.fillRect(0, 0, width, height);
      pen.strokeStyle = pen.fillStyle = ink;
      if (pattern === 0) {
        pen.lineWidth = 15;
        for (let ring = 0; ring < 6; ring++) {
          pen.beginPath();
          pen.ellipse(
            width * 0.32,
            height * 0.5,
            60 + ring * 74,
            40 + ring * 62,
            0,
            0,
            7,
          );
          pen.stroke();
        }
      } else if (pattern === 1) {
        for (let x = 0; x < width; x += 128) {
          pen.beginPath();
          pen.moveTo(x, height * 0.5);
          pen.lineTo(x + 64, height * 0.2);
          pen.lineTo(x + 128, height * 0.5);
          pen.lineTo(x + 64, height * 0.8);
          pen.fill();
        }
        pen.fillRect(0, height * 0.08, width, 14);
        pen.fillRect(0, height * 0.9, width, 14);
      } else {
        for (const x of [0.08, 0.16, 0.8, 0.88])
          pen.fillRect(width * x, 0, width * 0.028, height);
        pen.fillStyle = "#d45b3d";
        pen.fillRect(width * 0.12, 0, 10, height);
        pen.fillRect(width * 0.85, 0, 10, height);
      }
      // threads
      const random = dice(seed);
      pen.globalAlpha = 0.09;
      for (let index = 0; index < 1500; index++) {
        pen.fillStyle = random() > 0.5 ? "#fff" : "#30142d";
        pen.fillRect(
          random() * width,
          random() * height,
          14 + random() * 40,
          1.6,
        );
      }
    },
    { roughness: 0.97 },
  );
  material.transparent = false;
  const thick = 0.012;
  const body = box(group, [d, thick, w], on.fabric(base), 0, 0, 0, 0.005);
  body.name = "rug";
  const top = add(
    group,
    new PlaneGeometry(d - 0.01, w - 0.01, 40, 1),
    material,
    0,
    thick + 0.0006,
    0,
  );
  top.rotation.x = -Math.PI / 2;
  top.receiveShadow = true;
  top.castShadow = false;
  if (at.weave === "Flatweave") {
    const thread = on.fabric("#f2e6cf");
    for (const end of [-1, 1])
      for (let index = 0; index < 34; index++)
        box(
          group,
          [0.055, 0.005, 0.012],
          thread,
          end * (d / 2 + 0.022),
          0.001,
          (index - 16.5) * (w / 34),
          0.002,
        );
  }
  return group;
};

/** The enamel pendant from the home page. The cord's end is its origin. */
export function pendant(on: Surfaces, colour = colours.Red, width = 0.42) {
  const group = new Group();
  const r = width / 2;
  const shell = on.enamel(colour);
  const outer = new CatmullRomCurve3(
    [
      [0.026, -0.05],
      [0.055, -0.058],
      [r * 0.5, -0.095],
      [r * 0.78, -0.155],
      [r * 0.94, -0.225],
      [r, -0.3],
    ].map(([x, y]) => new Vector3(x, y, 0)),
  )
    .getPoints(36)
    .map(({ x, y }): [number, number] => [x, y]);
  turned(group, [...outer].reverse(), shell);
  const inner = turned(
    group,
    outer.map(([x, y]) => [Math.max(0.01, x - 0.006), y - 0.004]),
    on.plain("#fff3d6", 0.5),
  );
  inner.castShadow = false;
  const rim = add(
    group,
    new TorusGeometry(r, 0.005, 10, 64),
    on.enamel("#862a18"),
    0,
    -0.3,
    0,
  );
  rim.rotation.x = Math.PI / 2;
  turned(
    group,
    [
      [0, -0.055],
      [0.032, -0.055],
      [0.03, -0.02],
      [0.018, -0.008],
      [0.012, 0],
      [0, 0],
    ],
    on.metal("#c79a4b", 0.3),
  );
  const bulb = add(
    group,
    new SphereGeometry(0.036, 28, 20),
    on.plain("#fff6e0", 0.4),
    0,
    -0.2,
    0,
  );
  bulb.name = "bulb";
  bulb.castShadow = false;
  return group;
}

const lighting: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 30) / 100;
  const h = Math.max(0.42, number(at.height_cm, 60) / 100);
  const shade = colours[at.colour] ?? colours.Sand;
  const glow = on.glow("#ffdf9e", 1.1);
  if (w > 0.35) {
    // a pendant, shown on a short cord
    const lamp = pendant(on, shade, w);
    lamp.position.y = 0.36;
    group.add(lamp);
    (lamp.getObjectByName("bulb") as Mesh).material = glow;
    rod(
      group,
      [0, 0.36, 0],
      [0, 0.72, 0],
      0.005,
      0.005,
      on.plain("#d45b3d", 0.7),
    );
    return group;
  }
  const stem =
    at.material === "Powder-coated steel"
      ? on.metal("#c79a4b", 0.32)
      : legs(at, on);
  if (w > 0.25) {
    // a table lamp with a cloth shade
    turned(
      group,
      [
        [0, 0],
        [0.085, 0],
        [0.085, 0.012],
        [0.03, 0.03],
        [0.05, 0.09],
        [0.042, 0.16],
        [0.014, 0.2],
        [0, 0.2],
      ],
      stem,
    );
    rod(
      group,
      [0, 0.18, 0],
      [0, h - 0.2, 0],
      0.009,
      0.007,
      on.metal("#c79a4b", 0.32),
    );
    const cloth = on.plain(
      at.colour === "Natural" ? "#f0dfc0" : shade,
      0.85,
      0,
      { side: DoubleSide, emissive: "#ffb45c", emissiveIntensity: 0.22 },
    );
    turned(
      group,
      [
        [w / 2, h - 0.21],
        [w * 0.33, h],
      ],
      cloth,
    );
    add(
      group,
      new SphereGeometry(0.032, 20, 16),
      glow,
      0,
      h - 0.13,
      0,
    ).castShadow = false;
    return group;
  }
  // a reading lamp that leans over its base
  turned(
    group,
    [
      [0, 0],
      [0.078, 0],
      [0.078, 0.01],
      [0.07, 0.018],
      [0, 0.02],
    ],
    on.enamel(shade),
  );
  rod(group, [0, 0.016, 0], [-0.05, h * 0.56, 0], 0.007, 0.007, stem);
  rod(group, [-0.05, h * 0.56, 0], [0.11, h * 0.86, 0], 0.007, 0.007, stem);
  for (const [x, y] of [
    [-0.05, h * 0.56],
    [0.11, h * 0.86],
  ])
    add(
      group,
      new SphereGeometry(0.013, 18, 14),
      on.metal("#c79a4b", 0.32),
      x,
      y,
      0,
    );
  const head = new Group();
  turned(
    head,
    [
      [0.018, 0.05],
      [0.028, 0.045],
      [0.045, 0],
      [w * 0.36, -0.07],
    ],
    on.plain(shade, 0.38, 0, { side: DoubleSide, clearcoat: 0.7 }),
  );
  add(head, new SphereGeometry(0.026, 20, 16), glow, 0, -0.035, 0).castShadow =
    false;
  head.position.set(0.125, h * 0.86, 0);
  head.rotation.z = 0.42;
  group.add(head);
  return group;
};

const shelves: Maker = (at, on) => {
  const group = new Group();
  const w = number(at.width_cm, 60) / 100;
  const h = number(at.height_cm, 90) / 100;
  const d = Math.min(0.36, number(at.depth_cm, 35) / 100);
  const board = on.body(at.material, at.colour);
  const count = Math.max(2, Math.round(h / 0.3) + 1);
  const steel = on.plain("#3f3d45", 0.45, 0.3);
  if (at.style === "Minimal") {
    for (const x of [-1, 1])
      box(group, [0.022, h, d], board, x * (w / 2 - 0.011), 0, 0, 0.005);
    box(group, [w - 0.03, h - 0.02, 0.008], board, 0, 0.01, -d / 2 + 0.006, 0);
  } else
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        rod(
          group,
          [x * (w / 2 - 0.02), 0, z * (d / 2 - 0.02)],
          [x * (w / 2 - 0.02), h + 0.02, z * (d / 2 - 0.02)],
          0.009,
          0.009,
          at.style === "Mid-century" ? on.metal("#c79a4b", 0.32) : steel,
        );
  for (let index = 0; index < count; index++)
    box(
      group,
      [w - (at.style === "Minimal" ? 0.04 : 0), 0.022, d],
      board,
      0,
      0.04 + (index / (count - 1)) * (h - 0.066),
      0,
      0.006,
    );
  return group;
};

const decor: Maker = (at, on, seed) => {
  const group = new Group();
  const w = number(at.width_cm, 18) / 100;
  const h = number(at.height_cm, 22) / 100;
  const shade = colours[at.colour] ?? colours.Sand;
  const material =
    at.material === "Glass"
      ? on.plain(shade, 0.08, 0, {
          transparent: true,
          opacity: 0.62,
          clearcoat: 1,
          side: DoubleSide,
        })
      : at.material === "Marble"
        ? on.plain("#efe9e0", 0.25, 0, { clearcoat: 0.6, side: DoubleSide })
        : on.plain(shade, 0.72, 0, { side: DoubleSide });
  const r = w / 2;
  if (at.object_type === "Tray") {
    const wide = Math.max(0.16, r * 1.7);
    turned(
      group,
      [
        [0, 0],
        [wide * 0.92, 0],
        [wide, 0.012],
        [wide * 1.02, 0.034],
        [wide * 0.99, 0.036],
        [wide * 0.95, 0.016],
        [0, 0.012],
      ],
      material,
    );
    for (const side of [-1, 1]) {
      const grip = add(
        group,
        new TorusGeometry(0.03, 0.005, 10, 28, Math.PI),
        on.metal("#c79a4b", 0.3),
        side * wide,
        0.034,
        0,
      );
      grip.rotation.y = Math.PI / 2;
    }
    return group;
  }
  const shapes: [number, number][][] = [
    [
      [0, 0],
      [0.62, 0],
      [0.95, 0.22],
      [1, 0.42],
      [0.72, 0.68],
      [0.34, 0.84],
      [0.36, 0.95],
      [0.46, 1],
    ],
    [
      [0, 0],
      [0.5, 0],
      [0.62, 0.3],
      [0.86, 0.62],
      [1, 0.84],
      [0.93, 0.96],
      [0.7, 1],
    ],
    [
      [0, 0],
      [0.86, 0],
      [1, 0.12],
      [0.98, 0.4],
      [0.6, 0.5],
      [0.52, 0.62],
      [0.66, 0.85],
      [0.62, 1],
    ],
  ];
  const smooth = new CatmullRomCurve3(
    pick(shapes, seed).map(([x, y]) => new Vector3(x * r, y * h, 0)),
    false,
    "catmullrom",
    0.4,
  ).getPoints(40);
  turned(
    group,
    smooth.map((point) => [Math.max(0, point.x), point.y]),
    material,
  );
  return group;
};

const makers: Record<string, Maker> = {
  processors: processor,
  "graphics-cards": graphicsCard,
  motherboards: motherboard,
  ram: memory,
  storage,
  "power-supplies": powerSupply,
  cabinets: cabinet,
  "cooling-systems": cooler,
  monitors: monitor,
  peripherals: peripheral,
  beds: bed,
  sofas: sofa,
  tables: table,
  chairs: chair,
  wardrobes: wardrobe,
  rugs: rug,
  lighting,
  shelves,
  "decorative-accessories": decor,
};

/** A stable number for a product, taken from the end of its address. */
export const seedOf = (slug: string) => Number(/(\d+)$/.exec(slug)?.[1] ?? 1);

export function buildModel(
  category: string,
  attributes: Attributes,
  on: Surfaces,
  seed = 1,
) {
  return makers[category]?.(attributes, on, seed);
}

/** Frees a model's shapes. Its materials belong to `Surfaces`. */
export function discard(group: Group) {
  group.traverse((node) => {
    if (node instanceof Mesh) node.geometry.dispose();
  });
  group.removeFromParent();
}

export { add, box, rod, tube, turned };
