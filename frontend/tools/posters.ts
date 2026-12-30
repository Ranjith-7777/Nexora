import { HomeScene, poses, type Part } from "../src/three/scene";

/* Photographs one moment of the home story, for visitors who get still
   pictures instead of the live scene. `render-posters.mjs` opens this page. */

declare global {
  interface Window {
    story(
      t: number,
      width: number,
      parts: Part[],
      options?: {
        type?: string;
        ratio?: number;
        fits?: boolean;
        lit?: boolean;
        sky?: string;
      },
    ): string;
  }
}

window.story = (t, width, parts, options = {}) => {
  const pose = poses[Math.round(t)];
  const height = Math.round(
    width / (options.ratio ?? pose.width / pose.height),
  );
  const stage = document.createElement("div");
  const canvas = document.createElement("canvas");
  Object.defineProperty(window, "devicePixelRatio", { value: 1.5 });
  const scene = new HomeScene(stage, canvas, true);
  scene.layout(
    width,
    height,
    poses.map(() => ({ x: 0, y: 0, width, height })),
    // the same light as the chapters on the page
    ["#d9eaf4", "#dadff8", "#dadff8", "#f8d6ba", "#f8d6ba", "#301b39"].map(
      (sky) => ({ sky, low: sky, far: sky, mid: sky, near: sky }),
    ),
  );
  scene.place(parts);
  scene.fit(options.fits ?? false);
  scene.shoot(t, options.lit ?? true);
  const small = document.createElement("canvas");
  small.width = width;
  small.height = height;
  const pen = small.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  if (options.sky) {
    pen.fillStyle = options.sky;
    pen.fillRect(0, 0, width, height);
  }
  pen.drawImage(canvas, 0, 0, width, height);
  const picture = small.toDataURL(options.type ?? "image/webp", 0.86);
  scene.dispose();
  return picture;
};
