import {
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Group,
  Mesh,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildModel, discard, seedOf } from "../src/three/models";
import { Surfaces } from "../src/three/surfaces";

/* Photographs one demo product at a time on a plain stage. `render-demo.mjs`
   opens this page and saves the pictures. */

type Product = {
  slug: string;
  category: string;
  attributes: Record<string, string>;
};
declare global {
  interface Window {
    shoot(product: Product, reference?: boolean): string;
  }
}

const width = 800;
const height = 800;
/** Which way each kind of product is seen from: right, up, towards us. */
const views: Record<string, [number, number, number]> = {
  processors: [0.5, 1.15, 1],
  "graphics-cards": [-0.55, 0.4, 1],
  motherboards: [-0.5, 0.25, 1],
  ram: [-0.5, 0.35, 1],
  storage: [0.55, 0.9, 1],
  "power-supplies": [0.6, 0.75, 1],
  cabinets: [0.75, 0.22, 1],
  "cooling-systems": [0.7, 0.4, 1],
  monitors: [-0.5, 0.18, 1],
  peripherals: [0.35, 0.95, 1],
  beds: [0.75, 0.55, 1],
  sofas: [0.45, 0.32, 1],
  tables: [0.5, 0.42, 1],
  chairs: [0.62, 0.3, 1],
  wardrobes: [0.45, 0.14, 1],
  rugs: [0.28, 1.05, 1],
  lighting: [0.4, 0.08, 1],
  shelves: [0.5, 0.22, 1],
  "decorative-accessories": [0.3, 0.35, 1],
};

const renderer = new WebGLRenderer({
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(2);
renderer.setSize(width, height);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = PCFShadowMap;
renderer.toneMapping = NeutralToneMapping;
renderer.toneMappingExposure = 0.94;
document.body.append(renderer.domElement);

const scene = new Scene();
scene.background = new Color("#f4f1ec");
const room = new PMREMGenerator(renderer);
scene.environment = room.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.55;
scene.add(new AmbientLight("#fff4e2", 0.25));
const sun = new DirectionalLight("#fff1d9", 2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.radius = 7;
sun.shadow.normalBias = 0.01;
scene.add(sun, sun.target);
const floor = new Mesh(
  new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
  new ShadowMaterial({ color: "#30142d", opacity: 0.26 }),
);
floor.receiveShadow = true;
scene.add(floor);
const camera = new PerspectiveCamera(24, width / height, 0.01, 100);
const surfaces = new Surfaces();

window.shoot = ({ slug, category, attributes }, reference = false) => {
  const model = buildModel(category, attributes, surfaces, seedOf(slug));
  if (!model) throw new Error(`No model for ${category}`);
  const holder = new Group().add(model);
  if (category === "peripherals" && attributes.device_type === "Keyboard")
    model.rotation.y = 0.12;
  if (category === "graphics-cards" || category === "motherboards")
    model.rotation.x = -0.06;
  if (category === "ram") model.rotation.y = 0.1;
  // A second picture from another side, used to test search by photo.
  scene.background = new Color(reference ? "#dfe6ea" : "#f4f1ec");
  if (reference) model.rotation.y += category === "rugs" ? 0.5 : -0.95;
  // The room uses metres; the stage is scaled so every product is the same size.
  const bounds = new Box3().setFromObject(holder);
  const size = bounds.getSize(new Vector3());
  const scale = 1 / size.length();
  holder.scale.setScalar(scale);
  bounds.setFromObject(holder);
  const middle = bounds.getCenter(new Vector3());
  holder.position.set(-middle.x, -bounds.min.y, -middle.z);
  scene.add(holder);
  bounds.setFromObject(holder);
  bounds.getCenter(middle);

  const target = middle.clone();
  camera.position
    .copy(target)
    .add(new Vector3(...views[category]).normalize().multiplyScalar(4));
  camera.lookAt(target);
  camera.updateMatrixWorld();
  // Move in until the product fills most of the frame, then centre it.
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
    (bits) =>
      new Vector3(
        bits & 1 ? bounds.max.x : bounds.min.x,
        bits & 2 ? bounds.max.y : bounds.min.y,
        bits & 4 ? bounds.max.z : bounds.min.z,
      ),
  );
  for (let pass = 0; pass < 6; pass++) {
    const seen = corners.map((corner) => corner.clone().project(camera));
    const xs = seen.map((point) => point.x);
    const ys = seen.map((point) => point.y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)];
    const [low, high] = [Math.min(...ys), Math.max(...ys)];
    const reach = Math.max(right - left, high - low) / 2;
    const far = camera.position.distanceTo(target);
    const half = Math.tan((camera.fov * Math.PI) / 360) * far;
    const shift = new Vector3((left + right) / 2, (low + high) / 2 - 0.03, 0)
      .multiplyScalar(half)
      .applyQuaternion(camera.quaternion);
    target.add(shift);
    camera.position.add(shift);
    camera.position
      .sub(target)
      .multiplyScalar(reach / 0.82)
      .add(target);
    camera.updateMatrixWorld();
  }
  sun.position.set(-1.1, 2.1, 1.5);
  sun.target.position.set(0, middle.y, 0);
  Object.assign(sun.shadow.camera, {
    left: -1.1,
    right: 1.1,
    top: 1.1,
    bottom: -1.1,
    near: 0.1,
    far: 6,
  });
  sun.shadow.camera.updateProjectionMatrix();
  floor.scale.setScalar(8);
  renderer.render(scene, camera);

  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const pen = small.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(renderer.domElement, 0, 0, width, height);
  const picture = small.toDataURL("image/jpeg", 0.86);
  scene.remove(holder);
  discard(model);
  return picture;
};
