import {
  CanvasTexture,
  Color,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type MeshPhysicalMaterialParameters,
  type Texture,
} from "three";

/* Colours and textures shared by every model. The textures are painted here,
   so nothing is downloaded and every asset is our own. */

export const colours: Record<string, string> = {
  Sand: "#dcc7a4",
  Olive: "#7c8553",
  Charcoal: "#3f3d45",
  Natural: "#d9bb8d",
  Red: "#c23a24",
  Oak: "#c4935c",
  Ash: "#dcc39c",
  Walnut: "#7d5234",
};

/** Small repeatable noise, so the same product always looks the same. */
export function dice(seed: number) {
  let state = (seed * 7919 + 17) >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function paint(
  width: number,
  height: number,
  draw: (pen: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  return canvas;
}

function texture(canvas: HTMLCanvasElement, colour = true) {
  const map = new CanvasTexture(canvas);
  if (colour) map.colorSpace = SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

function grain(colour: string) {
  const base = new Color(colour);
  const random = dice(5);
  return paint(512, 512, (pen) => {
    pen.fillStyle = colour;
    pen.fillRect(0, 0, 512, 512);
    for (let line = 0; line < 190; line++) {
      const shade = base
        .clone()
        .offsetHSL(0, 0.03, (random() - 0.55) * 0.11)
        .getStyle();
      const y = random() * 512;
      pen.strokeStyle = shade;
      pen.globalAlpha = 0.5;
      pen.lineWidth = 0.6 + random() * 3;
      pen.beginPath();
      pen.moveTo(0, y);
      const bend = (random() - 0.5) * 26;
      pen.bezierCurveTo(170, y + bend, 340, y - bend, 512, y + bend * 0.2);
      pen.stroke();
    }
  });
}

function weave() {
  return paint(64, 64, (pen) => {
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const up = (x + y) % 2;
        const fade = pen.createLinearGradient(
          x * 8,
          y * 8,
          x * 8 + (up ? 8 : 0),
          y * 8 + (up ? 0 : 8),
        );
        fade.addColorStop(0, "#777");
        fade.addColorStop(0.5, "#fff");
        fade.addColorStop(1, "#777");
        pen.fillStyle = fade;
        pen.fillRect(x * 8, y * 8, 8, 8);
      }
  });
}

/** One set of materials for a scene. `dispose` frees all of them at once. */
export class Surfaces {
  private kept = new Map<string, MeshStandardMaterial>();
  private maps = new Map<string, Texture>();

  private keep<M extends MeshStandardMaterial>(key: string, make: () => M) {
    let found = this.kept.get(key);
    if (!found) this.kept.set(key, (found = make()));
    return found as M;
  }
  map(key: string, make: () => HTMLCanvasElement, colour = true) {
    let found = this.maps.get(key);
    if (!found) this.maps.set(key, (found = texture(make(), colour)));
    return found;
  }

  plain(
    colour: string,
    roughness = 0.62,
    metalness = 0,
    extra: MeshPhysicalMaterialParameters = {},
  ) {
    const key = `plain|${colour}|${roughness}|${metalness}|${JSON.stringify(extra)}`;
    return this.keep(
      key,
      () =>
        new MeshPhysicalMaterial({
          color: colour,
          roughness,
          metalness,
          ...extra,
        }),
    );
  }
  enamel(colour: string) {
    return this.plain(colour, 0.38, 0, {
      clearcoat: 0.7,
      clearcoatRoughness: 0.25,
    });
  }
  metal(colour = "#c3c7cf", roughness = 0.34) {
    return this.plain(colour, roughness, 0.85);
  }
  wood(colour: string) {
    return this.keep(`wood|${colour}`, () => {
      const map = this.map(`grain|${colour}`, () => grain(colour));
      map.wrapS = map.wrapT = RepeatWrapping;
      return new MeshStandardMaterial({ map, roughness: 0.58 });
    });
  }
  fabric(colour: string, sheen = 0.4) {
    return this.keep(`fabric|${colour}`, () => {
      const bump = this.map("weave", weave, false);
      bump.wrapS = bump.wrapT = RepeatWrapping;
      bump.repeat.set(18, 18);
      return new MeshPhysicalMaterial({
        color: colour,
        roughness: 0.94,
        bumpMap: bump,
        bumpScale: 0.7,
        sheen,
        sheenRoughness: 0.6,
        sheenColor: new Color("#ffffff"),
      });
    });
  }
  glass(tint = "#cfd8ea", opacity = 0.16) {
    return this.plain(tint, 0.06, 0, {
      transparent: true,
      opacity,
      depthWrite: false,
      clearcoat: 1,
    });
  }
  glow(colour: string, strength = 1.6) {
    return this.keep(
      `glow|${colour}|${strength}`,
      () =>
        new MeshStandardMaterial({
          color: colour,
          emissive: colour,
          emissiveIntensity: strength,
        }),
    );
  }
  /** What the material of a piece of furniture looks like in its colour. */
  body(material: string | undefined, colour: string | undefined) {
    if (material === "Oak" || material === "Ash")
      return this.wood(
        colour === "Charcoal"
          ? "#4d423c"
          : material === "Oak"
            ? colours.Oak
            : colours.Ash,
      );
    return this.plain(colours[colour ?? "Sand"] ?? colours.Sand, 0.5, 0.12);
  }
  /** Printed text or a drawing on a flat face. */
  print(
    key: string,
    width: number,
    height: number,
    draw: (pen: CanvasRenderingContext2D) => void,
    extra: { emissive?: boolean; roughness?: number } = {},
  ) {
    return this.keep(`print|${key}`, () => {
      const map = this.map(`print|${key}`, () => paint(width, height, draw));
      return new MeshStandardMaterial({
        map,
        roughness: extra.roughness ?? 0.5,
        transparent: true,
        ...(extra.emissive && {
          emissive: new Color("#ffffff"),
          emissiveMap: map,
          emissiveIntensity: 0.55,
        }),
      });
    });
  }

  dispose() {
    for (const material of this.kept.values()) material.dispose();
    for (const map of this.maps.values()) map.dispose();
    this.kept.clear();
    this.maps.clear();
  }
}
