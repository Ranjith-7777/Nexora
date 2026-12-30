import {
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  ShadowMaterial,
  SphereGeometry,
  SpotLight,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
  type Texture,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  box,
  buildCase,
  buildModel,
  discard,
  pendant,
  rod,
  seedOf,
  turned,
  type Attributes,
  type CaseParts,
} from "./models";
import { colours, Surfaces } from "./surfaces";

/* The home page's story. One number runs the whole scene: `t` is 0 at the first
   chapter, 1 at the second and so on. Everything (camera, cord, open PC, room,
   parcel, daylight) is worked out from it, so it plays backwards and jumps
   without any state to repair. Only the lamp's sway and a product being
   replaced have a life of their own. */

export type Part = { category: string; slug: string; attributes: Attributes };
/** Where the words leave room for the picture, in stage pixels. */
export type View = { x: number; y: number; width: number; height: number };
export type Palette = Record<"sky" | "low" | "far" | "mid" | "near", string>;
export type Spot = { element: HTMLElement; name: string };

type Pose = {
  at: [number, number, number];
  yaw: number;
  pitch: number;
  width: number;
  height: number;
};
export const poses: Pose[] = [
  { at: [0.06, 1.31, 0], yaw: -0.3, pitch: 0.12, width: 1.95, height: 1.95 },
  { at: [0.08, 1.02, 0], yaw: -0.32, pitch: 0.2, width: 1.8, height: 1.15 },
  { at: [0.6, 0.97, 0.18], yaw: -0.66, pitch: 0.26, width: 1.02, height: 0.8 },
  { at: [-0.05, 1.14, 0.4], yaw: 0.44, pitch: 0.28, width: 3.9, height: 2.9 },
  { at: [0, 1.06, 0.4], yaw: 0.28, pitch: 0.24, width: 3.4, height: 2.6 },
  { at: [0.5, 0.72, 0.9], yaw: 0.38, pitch: 0.24, width: 2.55, height: 2.25 },
];
const FOV = 26;
const DESK = 0.73;
const LAMP = { x: -0.12, y: 1.98, z: 0.1 };
const PC = { x: 0.6, z: -0.02 };
const PARCEL = { x: 1.12, z: 1.32 };

const clamp = (value: number) => Math.min(1, Math.max(0, value));
/** 0 before `from`, 1 after `to`, smooth between. */
const up = (t: number, from: number, to: number) => {
  const f = clamp((t - from) / (to - from));
  return f * f * (3 - 2 * f);
};
const mix = (a: number, b: number, f: number) => a + (b - a) * f;
const overshoot = (f: number) => 1 + 2.4 * (f - 1) ** 3 + 1.4 * (f - 1) ** 2;

/** A tube whose path can change every frame without new memory. */
class Strand {
  readonly mesh: Mesh;
  private readonly points: Vector3[];
  private readonly position: BufferAttribute;
  private readonly normal: BufferAttribute;
  constructor(
    readonly count: number,
    private readonly radius: number,
    material: Material,
    private readonly sides = 9,
  ) {
    const geometry = new BufferGeometry();
    const size = count * sides * 3;
    this.position = new BufferAttribute(new Float32Array(size), 3);
    this.normal = new BufferAttribute(new Float32Array(size), 3);
    this.position.setUsage(DynamicDrawUsage);
    this.normal.setUsage(DynamicDrawUsage);
    const index: number[] = [];
    for (let ring = 0; ring < count - 1; ring++)
      for (let side = 0; side < sides; side++) {
        const a = ring * sides + side;
        const b = ring * sides + ((side + 1) % sides);
        index.push(a, b, a + sides, b, b + sides, a + sides);
      }
    geometry.setIndex(index);
    geometry.setAttribute("position", this.position);
    geometry.setAttribute("normal", this.normal);
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.points = Array.from({ length: count }, () => new Vector3());
  }
  draw(at: (u: number, out: Vector3) => void) {
    const { points, count, sides, radius } = this;
    points.forEach((point, index) => at(index / (count - 1), point));
    const along = new Vector3();
    const side = new Vector3(0, 0, 1);
    const other = new Vector3();
    for (let ring = 0; ring < count; ring++) {
      along
        .copy(points[Math.min(count - 1, ring + 1)])
        .sub(points[Math.max(0, ring - 1)]);
      if (along.lengthSq() < 1e-12) along.set(0, -1, 0);
      along.normalize();
      side.addScaledVector(along, -side.dot(along));
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      other.crossVectors(along, side);
      for (let step = 0; step < sides; step++) {
        const turn = (step / sides) * Math.PI * 2;
        const x = side.x * Math.cos(turn) + other.x * Math.sin(turn);
        const y = side.y * Math.cos(turn) + other.y * Math.sin(turn);
        const z = side.z * Math.cos(turn) + other.z * Math.sin(turn);
        const slot = ring * sides + step;
        const point = points[ring];
        this.normal.setXYZ(slot, x, y, z);
        this.position.setXYZ(
          slot,
          point.x + x * radius,
          point.y + y * radius,
          point.z + z * radius,
        );
      }
    }
    this.position.needsUpdate = this.normal.needsUpdate = true;
  }
}

type Slot = { holder: Group; model?: Group; slug?: string; drop?: number };

export class HomeScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FOV, 1, 0.05, 60);
  private readonly on = new Surfaces();
  private readonly environment: Texture;
  private readonly sun = new DirectionalLight("#fff1d9", 2);
  private readonly bulb = new SpotLight("#ffd78f", 0, 4.5, 0.66, 0.55, 1.6);
  private readonly lamp = new Group();
  private readonly shade = new Group();
  private readonly cone: Mesh<ConeGeometry, ShaderMaterial>;
  private readonly glow = new MeshStandardMaterial({
    color: "#fff6e0",
    emissive: "#ffd486",
    emissiveIntensity: 0,
  });
  private readonly cord: Strand;
  private readonly plug = new Group();
  private readonly path: Vector3[];
  private readonly link: Strand;
  private readonly slots = new Map<string, Slot>();
  private readonly room = new Group();
  private readonly wall = new Group();
  private readonly wallPaint = new MeshStandardMaterial({ roughness: 0.95 });
  private readonly ground: Mesh<PlaneGeometry, ShadowMaterial>;
  private readonly roll: Mesh;
  private readonly parcel = new Group();
  private readonly ribbon = new Group();
  private readonly knot: Strand;
  private readonly ruler = new Group();
  private readonly spots: Spot[] = [];
  private pc?: CaseParts;
  private pcKey = "";
  private quiet = false;
  private card?: Part;
  private fits = true;

  private views: View[] = [];
  private palettes: Palette[] = [];
  private size = { width: 1, height: 1 };
  private target = 0;
  private now = 0;
  private lit = 0;
  private wanted = 0;
  private sway = { angle: 0, speed: 0 };
  private bob = { offset: 0, speed: 0 };
  private popping = new Map<Object3D, { from: number; old?: Group }>();
  private frame = 0;
  private last = 0;
  private slow = 0;
  private shown = false;
  private gone = false;
  private dirty = true;
  /* The graphics driver builds its programs in the background. Drawing before
     they are done would hold up the page for as long as a second. */
  private built: "no" | "soon" | "yes" = "no";
  private awake = true;
  private readonly seen: IntersectionObserver;
  private readonly wake = () => {
    if (this.frame || !this.awake || document.hidden) return;
    if (!this.still && this.built !== "yes") return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.step);
  };

  constructor(
    private readonly stage: HTMLElement,
    canvas: HTMLCanvasElement,
    private readonly still = false,
    private readonly failed: () => void = () => undefined,
    /** Called once, when the first picture stands. */
    private readonly drawn: () => void = () => undefined,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      // A software renderer would stutter. The still pictures serve better.
      failIfMajorPerformanceCaveat: !still,
      preserveDrawingBuffer: still,
    });
    const { renderer, scene, on } = this;
    renderer.setClearColor("#000000", 0);
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    const pmrem = new PMREMGenerator(renderer);
    const box3 = new RoomEnvironment();
    this.environment = pmrem.fromScene(box3, 0.04).texture;
    box3.dispose();
    pmrem.dispose();
    scene.environment = this.environment;

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.normalBias = 0.012;
    this.sun.shadow.radius = 4;
    this.sun.position.set(-2.4, 4.2, 3.2);
    this.sun.target.position.set(0.2, 0.6, 0.4);
    Object.assign(this.sun.shadow.camera, {
      left: -2.9,
      right: 2.9,
      top: 2.7,
      bottom: -2.7,
      near: 0.5,
      far: 11,
    });
    scene.add(this.sun, this.sun.target);

    // The lamp swings from a point above the first picture.
    this.lamp.position.set(LAMP.x, LAMP.y + 1.7, LAMP.z);
    const hung = new Group();
    hung.position.y = -1.7;
    this.shade.add(pendant(on));
    hung.add(this.shade);
    const cordPaint = on.plain("#d45b3d", 0.55);
    rod(hung, [0, 0, 0], [0, 1.7, 0], 0.006, 0.006, cordPaint, 10);
    this.lamp.add(hung);
    rod(
      scene as unknown as Group,
      [LAMP.x, LAMP.y + 1.7, LAMP.z],
      [LAMP.x, LAMP.y + 8, LAMP.z],
      0.006,
      0.006,
      cordPaint,
      10,
    );
    this.bulb.position.set(0, -0.17, 0);
    this.bulb.castShadow = true;
    this.bulb.shadow.mapSize.set(1024, 1024);
    this.bulb.shadow.camera.near = 0.35;
    this.bulb.shadow.normalBias = 0.01;
    this.bulb.shadow.radius = 5;
    this.bulb.target.position.set(0, -2, 0);
    hung.add(this.bulb, this.bulb.target);
    this.cone = new Mesh(
      new ConeGeometry(0.98, 1.6, 64, 1, true).translate(0, -0.8, 0),
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          strength: { value: 0 },
          colour: { value: new Color("#ffe9a9") },
        },
        vertexShader: `varying float down; varying float edge;
          void main() {
            down = -position.y / 1.6;
            vec4 eye = modelViewMatrix * vec4(position, 1.0);
            edge = abs(dot(normalize(normalMatrix * normal), normalize(-eye.xyz)));
            gl_Position = projectionMatrix * eye;
          }`,
        fragmentShader: `uniform float strength; uniform vec3 colour;
          varying float down; varying float edge;
          void main() {
            float fade = pow(1.0 - down, 1.7) * smoothstep(0.0, 0.75, edge);
            gl_FragColor = vec4(colour, fade * strength);
          }`,
      }),
    );
    this.cone.position.y = -0.2;
    hung.add(this.cone);
    scene.add(this.lamp);

    // One cord: coiled above the lamp, then off to the desk and into the PC.
    this.cord = new Strand(420, 0.0085, cordPaint);
    scene.add(this.cord.mesh);
    this.path = new CatmullRomCurve3(
      (
        [
          [LAMP.x - 0.03, LAMP.y + 0.02, LAMP.z],
          [LAMP.x - 0.3, LAMP.y + 0.02, LAMP.z - 0.02],
          [-0.72, 1.72, 0.02],
          [-0.88, 1.42, 0],
          [-0.72, 1.2, -0.04],
          [-0.55, 1.33, -0.08],
          [-0.66, 1.5, -0.12],
          [-0.86, 1.36, -0.15],
          [-0.93, 1.06, -0.17],
          [-0.8, 0.8, -0.18],
          [-0.58, DESK + 0.012, -0.2],
          [-0.3, DESK + 0.009, -0.27],
          [0.02, DESK + 0.009, -0.27],
          [0.2, DESK + 0.012, -0.16],
          [0.27, DESK + 0.06, -0.06],
          [0.34, DESK + 0.075, -0.04],
        ] as const
      ).map(([x, y, z]) => new Vector3(x, y, z)),
      false,
      "centripetal",
    ).getSpacedPoints(400);
    turned(
      this.plug,
      [
        [0, 0],
        [0.013, 0],
        [0.013, 0.03],
        [0.009, 0.038],
        [0, 0.038],
      ],
      on.plain("#304999", 0.45),
    );
    for (const x of [-0.0055, 0.0055])
      box(this.plug, [0.003, 0.014, 0.004], on.metal(), x, -0.013, 0, 0);
    scene.add(this.plug);
    this.link = new Strand(48, 0.0045, on.plain("#304999", 0.5), 7);
    scene.add(this.link.mesh);

    this.ground = new Mesh(
      new PlaneGeometry(9, 9).rotateX(-Math.PI / 2),
      new ShadowMaterial({ color: "#30142d", opacity: 0.2 }),
    );
    this.ground.receiveShadow = true;
    scene.add(this.ground);
    this.buildRoom();
    this.roll = new Mesh(
      turned(
        new Group(),
        [
          [0, 0],
          [0.1, 0],
          [0.1, 1.55],
          [0, 1.55],
        ],
        on.fabric("#dcc7a4"),
      ).geometry,
      on.fabric("#dcc7a4"),
    );
    this.roll.rotation.x = Math.PI / 2;
    this.roll.castShadow = true;
    scene.add(this.roll);
    this.knot = new Strand(120, 0.017, cordPaint, 12);
    this.buildParcel();
    this.buildRuler();
    for (const name of [
      "tables",
      "chairs",
      "rugs",
      "lighting",
      "monitors",
      "peripherals",
      "decorative-accessories",
      "cabinets",
    ]) {
      const holder = new Group();
      scene.add(holder);
      this.slots.set(name, { holder });
    }

    canvas.addEventListener("webglcontextlost", this.lost);
    document.addEventListener("visibilitychange", this.wake);
    this.seen = new IntersectionObserver(([entry]) => {
      this.awake = entry.isIntersecting;
      this.wake();
    });
    if (!still) this.seen.observe(stage);
  }

  private readonly lost = (event: Event) => {
    event.preventDefault();
    this.failed();
  };

  /* ----- things that are not products ----- */

  private buildRoom() {
    const { on, room, wall } = this;
    const planks = on.wood("#a9774c");
    const width = 4.3;
    const deep = 3.1;
    const z = 0.92;
    for (let index = 0; index < 11; index++) {
      const plank = box(
        room,
        [width, 0.05, deep / 11 - 0.004],
        planks,
        0,
        -0.052,
        z - deep / 2 + (index + 0.5) * (deep / 11),
        0.004,
      );
      plank.castShadow = false;
    }
    box(
      room,
      [width, 0.09, deep],
      on.plain("#7d5234", 0.7),
      0,
      -0.143,
      z,
      0.01,
    ).castShadow = false;
    // the wall leaves an opening for the window
    const back = z - deep / 2 - 0.03;
    const tall = 2.62;
    const pane = { x: -1.32, y: 0.98, w: 1.06, h: 1.2 };
    const part = (w: number, h: number, x: number, y: number) =>
      box(wall, [w, h, 0.06], this.wallPaint, x, y, back, 0);
    const left = -width / 2;
    part(pane.x - pane.w / 2 - left, tall, (left + pane.x - pane.w / 2) / 2, 0);
    part(
      width / 2 - pane.x - pane.w / 2,
      tall,
      (width / 2 + pane.x + pane.w / 2) / 2,
      0,
    );
    part(pane.w, pane.y, pane.x, 0);
    part(pane.w, tall - pane.y - pane.h, pane.x, pane.y + pane.h);
    const trim = on.plain("#fff9ef", 0.6);
    box(wall, [width, 0.09, 0.02], trim, 0, 0, back + 0.04, 0.004);
    for (const side of [-1, 0, 1])
      box(
        wall,
        [0.045, pane.h, 0.075],
        trim,
        pane.x + (side * pane.w) / 2,
        pane.y,
        back,
        0.006,
      );
    for (const y of [
      pane.y - 0.02,
      pane.y + pane.h * 0.62,
      pane.y + pane.h - 0.02,
    ])
      box(wall, [pane.w + 0.06, 0.045, 0.075], trim, pane.x, y, back, 0.006);
    box(
      wall,
      [pane.w + 0.18, 0.03, 0.17],
      trim,
      pane.x,
      pane.y - 0.045,
      back + 0.06,
      0.008,
    );
    // the same hills, now outside
    const outside = new Mesh(
      new PlaneGeometry(pane.w, pane.h),
      on.print(
        "window",
        512,
        580,
        (pen) => {
          const sky = pen.createLinearGradient(0, 0, 0, 580);
          sky.addColorStop(0, "#d9eaf4");
          sky.addColorStop(1, "#ffe9a9");
          pen.fillStyle = sky;
          pen.fillRect(0, 0, 512, 580);
          for (const [y, fill] of [
            [330, "#c9e0e2"],
            [410, "#b5d3c6"],
            [490, "#9cc1ad"],
          ] as const) {
            pen.fillStyle = fill;
            pen.beginPath();
            pen.moveTo(0, 580);
            pen.lineTo(0, y);
            pen.bezierCurveTo(130, y - 80, 300, y - 60, 512, y + 20);
            pen.lineTo(512, 580);
            pen.fill();
          }
        },
        { emissive: true },
      ),
    );
    outside.position.set(pane.x, pane.y + pane.h / 2, back - 0.025);
    wall.add(outside);
    // a print that repeats the shop's colours
    box(
      wall,
      [0.52, 0.68, 0.025],
      on.wood(colours.Walnut),
      1.38,
      1.32,
      back + 0.045,
      0.006,
    );
    const art = new Mesh(
      new PlaneGeometry(0.46, 0.62),
      on.print("poster", 368, 496, (pen) => {
        pen.fillStyle = "#fff9ef";
        pen.fillRect(0, 0, 368, 496);
        pen.fillStyle = "#ffd486";
        pen.beginPath();
        pen.arc(236, 168, 92, 0, 7);
        pen.fill();
        pen.fillStyle = "#304999";
        pen.beginPath();
        pen.arc(130, 372, 132, Math.PI, 0);
        pen.fill();
        pen.strokeStyle = "#d45b3d";
        pen.lineWidth = 26;
        pen.lineCap = "round";
        pen.beginPath();
        pen.moveTo(60, 430);
        pen.bezierCurveTo(120, 300, 220, 470, 312, 330);
        pen.stroke();
      }),
    );
    art.position.set(1.38, 1.66, back + 0.0595);
    wall.add(art);
    // a plant by the window
    const plant = new Group();
    turned(
      plant,
      [
        [0, 0],
        [0.11, 0],
        [0.15, 0.26],
        [0.14, 0.27],
        [0, 0.24],
      ],
      on.plain("#d45b3d", 0.75),
    );
    const leaf = on.plain("#4d7a5b", 0.7);
    for (let index = 0; index < 11; index++) {
      const turn = index * 2.4;
      const height = 0.5 + (index % 4) * 0.13;
      const reach = 0.1 + (index % 3) * 0.07;
      const tip: [number, number, number] = [
        Math.cos(turn) * reach,
        height,
        Math.sin(turn) * reach,
      ];
      rod(plant, [0, 0.22, 0], tip, 0.006, 0.004, leaf, 6);
      const blade = new Mesh(new SphereGeometry(0.1, 14, 10), leaf);
      blade.scale.set(0.5, 1.25, 0.14);
      blade.position.set(tip[0] * 1.2, height + 0.06, tip[2] * 1.2);
      blade.rotation.set(Math.sin(turn) * 0.5, -turn, -Math.cos(turn) * 0.5);
      blade.castShadow = true;
      plant.add(blade);
    }
    plant.position.set(-1.78, 0, -0.22);
    room.add(plant);
    this.scene.add(room, wall);
  }

  private buildParcel() {
    const { on, parcel, ribbon } = this;
    const [w, h, d] = [0.62, 0.4, 0.46];
    box(parcel, [w, h, d], on.plain("#d9a873", 0.85), 0, 0, 0, 0.012);
    box(
      parcel,
      [w + 0.002, 0.004, 0.012],
      on.plain("#b98650", 0.9),
      0,
      h - 0.002,
      0,
      0,
    );
    const flat = on.plain("#d45b3d", 0.6);
    // The ribbon is drawn round the box: up the front, over and across.
    box(ribbon, [0.05, h + 0.006, d + 0.008], flat, 0, 0, 0, 0.002);
    box(ribbon, [w + 0.008, h + 0.006, 0.05], flat, 0, 0, 0, 0.002);
    parcel.add(ribbon);
    const label = new Mesh(
      new PlaneGeometry(0.17, 0.11),
      on.print("label", 340, 220, (pen) => {
        pen.fillStyle = "#fff9ef";
        pen.fillRect(0, 0, 340, 220);
        pen.fillStyle = "#30142d";
        pen.font = '800 40px "Anek Latin Variable", sans-serif';
        pen.fillText("Your setup", 24, 62);
        pen.fillStyle = "#dcb88f";
        for (const [y, wide] of [
          [96, 260],
          [126, 210],
          [156, 236],
        ])
          pen.fillRect(24, y, wide, 12);
      }),
    );
    label.position.set(0.17, 0.27, d / 2 + 0.0035);
    parcel.add(label, this.knot.mesh);
    parcel.position.set(PARCEL.x, 0, PARCEL.z);
    parcel.rotation.y = 0.18;
    this.scene.add(parcel);
  }

  private buildRuler() {
    this.scene.add(this.ruler);
  }
  private readonly good = new MeshBasicMaterial({ color: "#175747" });
  private readonly bad = new MeshBasicMaterial({ color: "#a63721" });
  private readonly plainInk = new MeshBasicMaterial({ color: "#30142d" });

  /** Two bars to the same scale: how long the card is, how much room there is. */
  private measure() {
    const { ruler, pc, card } = this;
    ruler.children.slice().forEach((child) => {
      (child as Mesh).geometry.dispose();
      ruler.remove(child);
    });
    if (!pc || !card) return;
    const length = Number(card.attributes.length_mm) / 1000;
    const space = pc.inner.right - pc.inner.left;
    const bar = (long: number, y: number, material: Material) => {
      box(ruler, [long, 0.006, 0.002], material, long / 2, y, 0, 0);
      for (let step = 0; step <= long + 1e-6; step += 0.02)
        box(
          ruler,
          [
            0.0014,
            step % 0.1 < 0.001 || step % 0.1 > 0.099 ? 0.016 : 0.009,
            0.002,
          ],
          material,
          step,
          y + 0.006,
          0,
          0,
        );
      box(ruler, [0.003, 0.028, 0.002], material, long, y - 0.005, 0, 0);
    };
    bar(length, 0.028, this.fits ? this.good : this.bad);
    bar(space, 0, this.plainInk);
    ruler.children.forEach((child) => (child.castShadow = false));
  }

  /* ----- products ----- */

  /** Puts these products in the scene. A changed one is replaced in place,
      in one step when `quiet`. */
  place(parts: Part[], quiet = false) {
    this.quiet = quiet;
    const part = (category: string) =>
      parts.find((entry) => entry.category === category);
    const table = part("tables");
    this.swap("tables", table?.slug ?? "desk", () => {
      const at = {
        ...table?.attributes,
        material: table?.attributes.material ?? "Oak",
        colour: table?.attributes.colour ?? "Natural",
        style: table?.attributes.style ?? "Mid-century",
      } as Attributes;
      const round = at.shape === "Round";
      const model = buildModel(
        "tables",
        {
          ...at,
          width_cm: round ? "125" : "168",
          depth_cm: round ? "82" : "72",
          height_cm: String(DESK * 100),
        },
        this.on,
      )!;
      if (round) {
        model.scale.set(1.34, 1, 0.66);
      }
      return model;
    });
    const seat = part("chairs");
    this.swap("chairs", seat?.slug ?? "chair", () =>
      buildModel(
        "chairs",
        seat?.attributes ?? {
          colour: "Olive",
          material: "Ash",
          style: "Contemporary",
        },
        this.on,
      )!,
    );
    const rug = part("rugs");
    this.swap("rugs", rug?.slug ?? "rug", () =>
      buildModel(
        "rugs",
        {
          ...(rug?.attributes ?? { colour: "Sand" }),
          width_cm: "155",
          depth_cm: "235",
        },
        this.on,
        rug ? seedOf(rug.slug) : 4,
      )!,
    );
    const screen = part("monitors");
    this.swap("monitors", screen?.slug ?? "screen", () =>
      buildModel(
        "monitors",
        screen?.attributes ?? { diagonal_in: "27" },
        this.on,
      )!,
    );
    const keys = part("peripherals");
    this.swap("peripherals", keys?.slug ?? "keys", () => {
      const both = new Group();
      const seed = keys ? seedOf(keys.slug) : 4;
      const board = buildModel(
        "peripherals",
        { device_type: "Keyboard" },
        this.on,
        seed,
      )!;
      const mouse = buildModel(
        "peripherals",
        { device_type: "Mouse" },
        this.on,
        seed,
      )!;
      mouse.position.set(0.27, 0, 0.01);
      mouse.rotation.y = Math.PI;
      both.add(board, mouse);
      return both;
    });
    const vase = part("decorative-accessories");
    this.swap("decorative-accessories", vase?.slug ?? "vase", () =>
      buildModel(
        "decorative-accessories",
        {
          colour: "Olive",
          material: "Stoneware",
          ...vase?.attributes,
          object_type: "Vase",
          width_cm: "13",
          height_cm: "21",
        },
        this.on,
        vase ? seedOf(vase.slug) : 3,
      )!,
    );
    // A hanging lamp takes over the shade. Any other lamp stands on the desk.
    const light = part("lighting");
    const hangs = !light || Number(light.attributes.width_cm) > 35;
    const slot = this.slots.get("lighting")!;
    const slug = light?.slug ?? "lamp";
    if (slot.slug !== slug) {
      const shade = pendant(
        this.on,
        hangs && light
          ? (colours[light.attributes.colour] ?? colours.Red)
          : colours.Red,
      );
      (shade.getObjectByName("bulb") as Mesh).material = this.glow;
      this.pop(this.shade, shade);
      this.swap("lighting", slug, () =>
        hangs
          ? new Group()
          : buildModel(
              "lighting",
              { ...light.attributes, height_cm: "45" },
              this.on,
            )!,
      );
    }

    const tower = part("cabinets");
    this.card = part("graphics-cards");
    const key = `${tower?.slug}|${this.card?.slug}`;
    if (key !== this.pcKey) {
      this.pcKey = key;
      const at = tower?.attributes ?? {
        width_mm: "215",
        height_mm: "450",
        depth_mm: "430",
        gpu_clearance_mm: "360",
      };
      this.swap("cabinets", key, () => {
        const pc = buildCase(at, this.on, tower ? seedOf(tower.slug) : 2, {
          card: this.card?.attributes,
          cardSeed: this.card ? seedOf(this.card.slug) : undefined,
        });
        pc.card.visible = Boolean(this.card) || !tower;
        this.pc = pc;
        return pc.case;
      });
      this.measure();
    }
    this.touch();
    this.build();
  }

  /** The answer of the fit check. A card that does not fit stays outside. */
  fit(fits: boolean) {
    if (this.fits === fits) return;
    this.fits = fits;
    this.measure();
    this.touch();
  }

  private swap(name: string, slug: string, make: () => Group) {
    const slot = this.slots.get(name)!;
    if (slot.slug === slug) return;
    slot.slug = slug;
    const old = slot.model;
    slot.model = make();
    this.pop(slot.holder, slot.model, old);
  }
  private pop(
    holder: Group,
    model: Group,
    old = holder.children[0] as Group | undefined,
  ) {
    for (const child of holder.children.slice())
      if (child !== old) discard(child as Group);
    holder.add(model);
    if (!old || this.still || this.quiet || !this.last) {
      if (old) discard(old);
      this.popping.delete(holder);
      return;
    }
    model.visible = false;
    this.popping.set(holder, { from: performance.now(), old });
  }

  /** Lifts one product for a moment, when its row in the list is pointed at. */
  point(name: string) {
    const slot = this.slots.get(name);
    if (!slot) return;
    slot.drop = performance.now();
    if (name === "lighting") this.sway.speed += 0.5;
    this.touch();
  }

  /* ----- input ----- */

  layout(width: number, height: number, views: View[], palettes: Palette[]) {
    this.size = { width, height };
    this.views = views;
    this.palettes = palettes;
    this.renderer.setSize(width, height, false);
    this.touch();
  }
  seek(t: number) {
    const moved = t - this.target;
    this.target = t;
    if (Math.abs(moved) < 0.6) this.sway.speed += moved * 0.9;
    this.touch();
  }
  light(on: boolean) {
    this.wanted = on ? 1 : 0;
    this.sway.speed += 0.42;
    this.bob.speed -= 0.5;
    this.touch();
  }
  follow(spots: Spot[]) {
    this.spots.splice(0, Infinity, ...spots);
    this.touch();
  }
  private build() {
    if (this.still || this.built !== "no") return;
    this.built = "soon";
    void this.renderer
      .compileAsync(this.scene, this.camera)
      .catch(() => undefined)
      .then(() => {
        if (this.gone) return;
        this.built = "yes";
        this.touch();
      });
  }
  private touch() {
    this.dirty = true;
    if (!this.still) this.wake();
  }

  /* ----- one frame ----- */

  private readonly step = (time: number) => {
    this.frame = 0;
    const seconds = Math.min(0.05, (time - this.last) / 1000);
    const took = time - this.last;
    this.last = time;
    const gap = this.target - this.now;
    this.now +=
      gap * (1 - Math.exp(-seconds * (Math.abs(gap) > 1.1 ? 11 : 7.5)));
    if (Math.abs(this.target - this.now) < 0.0004) this.now = this.target;
    this.advance(seconds);
    const moving =
      this.now !== this.target ||
      this.popping.size > 0 ||
      Math.abs(this.sway.angle) + Math.abs(this.sway.speed) > 0.0012 ||
      Math.abs(this.bob.offset) + Math.abs(this.bob.speed) > 0.0008 ||
      Math.abs(this.wanted - this.lit) > 0.002 ||
      [...this.slots.values()].some((slot) => slot.drop);
    if (moving || this.dirty) {
      this.dirty = false;
      this.render();
      this.watch(took);
      if (!this.shown) {
        this.shown = true;
        this.drawn();
      }
    }
    if (moving) this.wake();
  };

  /** Drops the resolution on a machine that cannot keep up. */
  private watch(took: number) {
    this.slow =
      took > 26 && took < 250 ? this.slow + 1 : Math.max(0, this.slow - 0.4);
    if (this.slow < 14) return;
    this.slow = 0;
    const ratio = this.renderer.getPixelRatio();
    if (ratio > 1) {
      this.renderer.setPixelRatio(Math.max(1, ratio - 0.35));
      this.renderer.setSize(this.size.width, this.size.height, false);
    } else if (this.renderer.shadowMap.enabled && this.bulb.castShadow)
      this.bulb.castShadow = false;
  }

  private advance(seconds: number) {
    const { sway, bob } = this;
    for (let left = seconds; left > 0; left -= 0.008) {
      const dt = Math.min(0.008, left);
      sway.speed += (-15 * sway.angle - 1.25 * sway.speed) * dt;
      sway.angle += sway.speed * dt;
      bob.speed += (-150 * bob.offset - 7 * bob.speed) * dt;
      bob.offset += bob.speed * dt;
    }
    sway.angle = Math.max(-0.16, Math.min(0.16, sway.angle));
    const wanted = this.now > 0.3 ? 1 : this.wanted;
    this.lit += (wanted - this.lit) * (1 - Math.exp(-seconds * 9));
    if (Math.abs(wanted - this.lit) < 0.003) this.lit = wanted;
  }

  /** Shows one moment at once, for the still pictures. */
  shoot(t: number, on = true) {
    this.now = this.target = t;
    this.lit = this.wanted = on ? 1 : 0;
    this.render();
  }

  private render() {
    const t = this.now;
    const { size, scene, camera } = this;
    if (!this.views.length || !size.width) return;
    const last = poses.length - 1;
    const at = Math.min(last - 1, Math.max(0, Math.floor(t)));
    const f = up(clamp(t - at), 0.1, 0.92);
    const [a, b] = [poses[at], poses[at + 1]];
    const [va, vb] = [this.views[at], this.views[at + 1]];

    /* the cord and the lamp */
    const unwound = up(t, 0.12, 0.94) * (1 - up(t, 4.15, 4.75));
    this.lamp.rotation.set(this.sway.angle * 0.3, 0, this.sway.angle);
    const cap = new Vector3(0, -1.7 + this.bob.offset, 0);
    this.lamp.children[0].position.copy(cap);
    this.lamp.updateMatrixWorld();
    cap.applyMatrix4(this.lamp.matrixWorld);
    const pull = new Vector3(cap.x - LAMP.x, cap.y - LAMP.y, 0);
    const tip = this.drawCord(unwound, cap, pull);

    /* daylight, room and lamp */
    const night = up(t, 4.15, 4.85);
    const inside = up(t, 2.35, 3);
    this.sun.intensity = mix(mix(2.1, 1.75, inside), 0.22, night);
    this.sun.color.set("#fff1d9").lerp(new Color("#8f86d6"), night);
    scene.environmentIntensity =
      mix(0.56, 0.13, night) * mix(1, 0.92, 1 - this.lit);
    this.bulb.intensity = this.lit * mix(mix(5, 4.5, inside), 11, night);
    this.glow.emissiveIntensity = this.lit * 2.4;
    this.cone.material.uniforms.strength.value =
      this.lit * mix(mix(0.62, 0.2, up(t, 0.2, 0.9)), 0.34, up(t, 2.6, 3));
    this.cone.visible = this.lit > 0.01;

    this.room.visible = this.wall.visible = inside > 0.001;
    const grown = Math.max(0.001, inside);
    this.room.scale.set(mix(0.42, 1, inside), 1, mix(0.42, 1, inside));
    this.room.position.set(0, mix(-0.5, 0, inside), 0);
    this.wall.scale.y = grown;
    this.ground.material.opacity = 0.2 * (1 - up(t, 2.35, 2.6));
    this.ground.visible = this.ground.material.opacity > 0.002;

    /* products, each in its place */
    const put = (name: string, x: number, y: number, z: number, turn = 0) => {
      const slot = this.slots.get(name)!;
      slot.holder.position.set(x, y + this.lift(slot), z);
      slot.holder.rotation.y = turn;
      return slot.holder;
    };
    put("tables", 0, 0, 0);
    put("monitors", -0.2, DESK, -0.1, 0.1);
    put("peripherals", -0.2, DESK, 0.17, 0.05);
    put("decorative-accessories", -0.68, DESK, 0.04);
    put("lighting", -0.62, DESK, -0.16);
    const sat = up(t, 2.55, 3);
    const chair = put(
      "chairs",
      mix(1.7, -0.34, sat),
      0,
      mix(1.7, 0.84, sat),
      Math.PI + mix(-1.4, 0.55, sat),
    );
    chair.visible = sat > 0.001;
    const laid = up(t, 2.45, 2.92);
    const rug = put("rugs", mix(-1.24, -0.06, laid), 0.001, 0.98);
    rug.scale.set(Math.max(0.001, laid), 1, 1);
    rug.visible = laid > 0.001;
    this.roll.visible = laid > 0.001 && laid < 0.985;
    const thick = Math.max(0.05, 1 - laid);
    this.roll.scale.set(thick, 1, thick);
    this.roll.position.set(-1.24 + laid * 2.36, 0.1 * thick, 0.98 - 0.775);
    this.pops();
    this.drawPc(t);
    const screen = this.slots
      .get("monitors")!
      .model?.getObjectByName("screen") as Mesh | undefined;
    if (screen) {
      const glass = screen.material as MeshStandardMaterial;
      const lit = up(t, 0.9, 1.02);
      glass.color.setScalar(mix(0.2, 1, lit));
      glass.emissiveIntensity = mix(0.02, mix(0.5, 1, night), lit);
    }

    /* the parcel */
    const packed = up(t, 4.35, 4.72);
    this.parcel.visible = packed > 0.001;
    this.parcel.position.y = (1 - packed) ** 2 * 1.3;
    this.parcel.scale.setScalar(mix(0.5, 1, packed));
    const wrap = up(t, 4.6, 4.86);
    this.ribbon.scale.set(1, Math.max(0.001, wrap), 1);
    this.ribbon.visible = wrap > 0.001;
    this.drawKnot(up(t, 4.76, 5));

    /* camera */
    const chase = Math.sin(Math.PI * clamp((t - 0.12) / 0.82)) ** 2;
    const look = new Vector3(...a.at).lerp(new Vector3(...b.at), f);
    look.lerp(tip, chase * 0.8);
    const yaw = mix(a.yaw, b.yaw, f);
    const pitch = mix(a.pitch, b.pitch, f);
    const scale = (pose: Pose, view: View) =>
      Math.max(pose.width / view.width, pose.height / view.height);
    const perPixel =
      Math.exp(mix(Math.log(scale(a, va)), Math.log(scale(b, vb)), f)) *
      mix(1, 0.72, chase);
    const far =
      (perPixel * size.height) / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.aspect = size.width / size.height;
    camera.position.set(
      look.x + Math.sin(yaw) * Math.cos(pitch) * far,
      look.y + Math.sin(pitch) * far,
      look.z + Math.cos(yaw) * Math.cos(pitch) * far,
    );
    camera.lookAt(look);
    const centre = (view: View) => [
      view.x + view.width / 2,
      view.y + view.height / 2,
    ];
    const [ax, ay] = centre(va);
    const [bx, by] = centre(vb);
    camera.setViewOffset(
      size.width,
      size.height,
      size.width / 2 - mix(ax, bx, f),
      size.height / 2 - mix(ay, by, f),
      size.width,
      size.height,
    );
    camera.updateMatrixWorld();

    this.paint(t, at, f);
    this.renderer.render(scene, camera);
    this.pin(t);
  }

  private lift(slot: Slot) {
    if (!slot.drop) return 0;
    const f = (performance.now() - slot.drop) / 520;
    if (f >= 1) {
      slot.drop = undefined;
      return 0;
    }
    return Math.sin(f * Math.PI) * 0.07 * (1 - f * 0.4);
  }

  private pops() {
    for (const [holder, { from, old }] of this.popping) {
      const f = (performance.now() - from) / 520;
      const model = holder.children.at(-1)!;
      if (f < 0.3) old?.scale.setScalar(Math.max(0.001, 1 - (f / 0.3) ** 2));
      else {
        if (old?.parent) discard(old);
        model.visible = true;
        const grown = Math.max(0.001, overshoot(clamp((f - 0.3) / 0.7)));
        model.scale.y = grown;
      }
      if (f >= 1) {
        model.scale.y = 1;
        this.popping.delete(holder);
      }
    }
  }

  private drawCord(unwound: number, cap: Vector3, pull: Vector3) {
    const { path } = this;
    const turns = mix(9, 2.4, unwound);
    const high = mix(0.3, 0.12, unwound);
    const share = mix(0.72, 0.3, unwound);
    const end = unwound * (path.length - 1);
    const tip = new Vector3();
    const along = (value: number, out: Vector3) => {
      const low = Math.min(path.length - 2, Math.floor(value));
      out.copy(path[low]).lerp(path[low + 1], value - low);
      return out.addScaledVector(pull, (1 - value / (path.length - 1)) ** 3);
    };
    this.cord.draw((u, out) => {
      if (u < share) {
        const v = u / share;
        const turn = v * turns * Math.PI * 2;
        const wide = 0.036 * Math.min(1, v * 8 + 0.15, (1 - v) * 8 + 0.8);
        out.set(
          cap.x - Math.cos(turn) * wide,
          cap.y + 0.02 + high * (1 - v),
          cap.z + Math.sin(turn) * wide,
        );
      } else {
        along(((u - share) / (1 - share)) * end, out);
        // meets the last turn of the coil without a step
        const near = Math.max(
          0,
          1 - ((u - share) / (1 - share)) * (4 + 30 * unwound),
        );
        if (near > 0) {
          const turn = turns * Math.PI * 2;
          out.lerp(
            new Vector3(
              cap.x - Math.cos(turn) * 0.0288,
              cap.y + 0.02,
              cap.z + Math.sin(turn) * 0.0288,
            ),
            near * near,
          );
        }
      }
    });
    along(end, tip);
    const before = along(Math.max(0, end - 3), new Vector3());
    if (unwound < 0.01) before.copy(tip).add(new Vector3(0.01, 0.03, 0));
    this.plug.position.copy(tip);
    this.plug.quaternion.setFromUnitVectors(
      new Vector3(0, 1, 0),
      before.sub(tip).normalize(),
    );
    this.plug.visible = unwound > 0.01;
    return tip;
  }

  private drawPc(t: number) {
    const slot = this.slots.get("cabinets")!;
    const { pc } = this;
    if (!pc) return;
    slot.holder.position.set(PC.x, DESK + this.lift(slot), PC.z);
    const open = up(t, 1.22, 1.85) * (1 - up(t, 2.25, 2.7));
    const base = pc.inner.wall;
    pc.panel.position.z = 0.105 + open * 0.42;
    (pc.panel.material as MeshStandardMaterial).opacity =
      0.14 * (1 - up(open, 0.35, 0.8));
    pc.panel.visible = open < 0.8;
    pc.board.position.z = base + open * 0.06;
    pc.cooler.position.z = base + 0.008 + open * 0.17;
    pc.memory.position.z = base + 0.006 + open * 0.25;
    const out = open * (this.fits ? 0.17 : 0.32);
    pc.card.position.z = base + 0.014 + out;
    for (const fan of pc.case.getObjectsByProperty("name", "fan"))
      fan.rotation.z = up(t, 0.9, 1.3) * 5 + t * 3;

    const shown = up(open, 0.7, 1) * (this.card ? 1 : 0);
    this.ruler.visible = shown > 0.01;
    this.ruler.position.set(
      PC.x + pc.inner.left + 0.004,
      DESK + pc.inner.slot - 0.095,
      PC.z + pc.card.position.z + 0.118,
    );
    this.ruler.scale.set(Math.max(0.001, shown), 1, 1);
    // the card's power lead, from the hidden supply
    this.link.mesh.visible = open > 0.02 && Boolean(this.card);
    if (this.link.mesh.visible && this.card) {
      const long = Number(this.card.attributes.length_mm) / 1000;
      const from = new Vector3(PC.x + 0.02, DESK + 0.12, PC.z + 0.02);
      const to = new Vector3(
        PC.x + pc.inner.left + long * 0.68,
        DESK + pc.inner.slot + 0.004,
        PC.z + pc.card.position.z + 0.12,
      );
      const curve = new CatmullRomCurve3([
        from,
        from
          .clone()
          .lerp(to, 0.4)
          .add(new Vector3(0.05, 0.015, 0.06 * open)),
        to.clone().add(new Vector3(0.025, -0.01, 0.055)),
        to,
      ]);
      this.link.draw((u, out) =>
        curve.getPoint(u * Math.min(1, open * 1.3), out),
      );
    }
  }

  private drawKnot(tied: number) {
    this.knot.mesh.visible = tied > 0.01;
    if (!this.knot.mesh.visible) return;
    // the N, standing on the parcel like a bow
    const letter = new CatmullRomCurve3(
      [
        [9, 40],
        [9, 30],
        [9, 15],
        [13, 7.6],
        [18, 11],
        [20, 20],
        [22, 29],
        [27, 32.6],
        [31, 26],
        [31, 16],
        [31, 6],
      ].map(
        ([x, y]) => new Vector3((x - 20) * 0.0095, 0.4 + (40 - y) * 0.0095, 0),
      ),
      false,
      "centripetal",
    );
    this.knot.draw((u, out) => letter.getPoint(u * tied, out));
  }

  /** Hands the light of the moment to the page, so both change together. */
  private paint(t: number, at: number, f: number) {
    const from = this.palettes[at];
    const to = this.palettes[at + 1];
    if (!from || !to) return;
    const blend = (key: keyof Palette) =>
      `#${new Color(from[key]).convertLinearToSRGB().lerp(new Color(to[key]).convertLinearToSRGB(), f).convertSRGBToLinear().getHexString()}`;
    for (const key of ["sky", "low", "far", "mid", "near"] as const)
      this.stage.style.setProperty(`--${key}`, blend(key));
    this.stage.style.setProperty("--flat", up(t, 0.15, 0.8).toFixed(3));
    this.wallPaint.color.set(blend("sky")).lerp(new Color("#f8d6ba"), 0.25);
  }

  /** Moves the page's own labels over the things they name. */
  private pin(t: number) {
    const { width, height } = this.size;
    const point = new Vector3();
    for (const { element, name } of this.spots) {
      this.anchor(name, point);
      point.project(this.camera);
      const x = ((point.x + 1) / 2) * width;
      const y = ((1 - point.y) / 2) * height;
      const [from, to] = (element.dataset.show ?? "0 9").split(" ").map(Number);
      const seen =
        t >= from &&
        t <= to &&
        point.z < 1 &&
        x > 8 &&
        x < width - 8 &&
        y > 8 &&
        y < height - 8;
      element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      element.toggleAttribute("data-seen", seen);
    }
  }
  private anchor(name: string, out: Vector3) {
    const pc = this.pc?.inner;
    const holder = this.slots.get(name)?.holder.position;
    switch (name) {
      case "switch":
        // Labels hold still while the lamp swings, so they are easy to press.
        return out.set(LAMP.x + 0.24, LAMP.y - 0.28, LAMP.z);
      case "lighting":
        return out.set(LAMP.x - 0.08, LAMP.y - 0.16, LAMP.z + 0.17);
      case "tables":
        return out.set(0.36, DESK - 0.02, 0.36);
      case "chairs":
        return out.copy(holder!).add(new Vector3(0, 0.62, 0));
      case "rugs":
        return out.set(0.78, 0.02, 1.35);
      case "monitors":
        return out.copy(holder!).add(new Vector3(-0.14, 0.34, 0.02));
      case "peripherals":
        return out.copy(holder!).add(new Vector3(-0.06, 0.03, 0.02));
      case "cabinets":
        return out.set(PC.x + 0.05, DESK + 0.4, PC.z + 0.11);
      case "card":
        return out.set(
          PC.x +
            (pc?.left ?? 0) +
            Number(this.card?.attributes.length_mm ?? 0) / 1000,
          this.ruler.position.y + 0.036,
          this.ruler.position.z,
        );
      default:
        return out.set(
          PC.x + (pc?.right ?? 0),
          this.ruler.position.y,
          this.ruler.position.z,
        );
    }
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.frame);
    this.awake = false;
    this.seen.disconnect();
    document.removeEventListener("visibilitychange", this.wake);
    this.renderer.domElement.removeEventListener("webglcontextlost", this.lost);
    this.scene.traverse((node) => {
      if (node instanceof Mesh) node.geometry.dispose();
    });
    for (const material of [
      this.glow,
      this.wallPaint,
      this.good,
      this.bad,
      this.plainInk,
      this.cone.material,
      this.ground.material,
    ])
      material.dispose();
    this.on.dispose();
    this.environment.dispose();
    this.sun.dispose();
    this.bulb.dispose();
    this.renderer.dispose();
  }
}
