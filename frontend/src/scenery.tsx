import type { ComponentProps } from "react";

/* Flat illustrations shared by the home page and the page headers. Each object
   is drawn in three tones: a lit left edge, the body, and a shaded right edge. */

export type Scene = "day" | "pc" | "home" | "saved" | "basket" | "closing";
type Art = ComponentProps<"svg">;

export function Mark(props: Art) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" {...props}>
      <path
        d="M9 32V12c0-6 7-6 9-1l4 17c2 6 9 5 9-1V8"
        fill="none"
        stroke="#762319"
        strokeWidth="8"
        strokeLinecap="round"
      />
      <path
        d="M9 32V12c0-6 7-6 9-1l4 17c2 6 9 5 9-1V8"
        fill="none"
        stroke="#c8452f"
        strokeWidth="5.4"
        strokeLinecap="round"
      />
      <circle cx="9" cy="33" r="4.6" fill="#34437f" />
      <circle cx="31" cy="7" r="4.6" fill="#34437f" />
    </svg>
  );
}

export function Hills(props: Art) {
  return (
    <svg
      className="hills"
      viewBox="0 0 1440 480"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
      {...props}
    >
      <path
        className="far"
        d="M0 210C150 120 330 110 470 190C610 90 850 70 1010 176C1150 104 1310 108 1440 172V480H0z"
      />
      <path
        className="mid"
        d="M0 300C190 232 400 244 610 296C820 214 1130 226 1440 292V480H0z"
      />
      <path className="near" d="M0 400C330 350 1000 344 1440 392V480H0z" />
      <g className="near">
        <Cypress x={742} y={384} height={118} />
        <Cypress x={790} y={384} height={84} />
        <Cypress x={236} y={392} height={96} />
        <Cypress x={1350} y={392} height={132} />
      </g>
    </svg>
  );
}

/** The same country seen from further off, for the strip behind a page title. */
function LowHills() {
  return (
    <svg
      className="hills"
      viewBox="0 0 1440 150"
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      <path
        className="far"
        d="M0 62C180 8 400 10 600 54C800 0 1040 2 1200 46C1290 20 1370 20 1440 34V150H0z"
      />
      <path
        className="mid"
        d="M0 98C240 56 470 66 690 96C920 48 1190 56 1440 92V150H0z"
      />
      <path className="near" d="M0 132C330 104 1000 102 1440 128V150H0z" />
      <g className="near">
        <Cypress x={742} y={122} height={52} />
        <Cypress x={766} y={122} height={36} />
        <Cypress x={352} y={124} height={42} />
      </g>
    </svg>
  );
}

function Cypress({ x, y, height }: { x: number; y: number; height: number }) {
  const w = height * 0.17;
  return (
    <path
      d={`M${x} ${y - height}C${x + w * 1.1} ${y - height * 0.7} ${x + w * 1.4} ${y - height * 0.2} ${x + w * 0.3} ${y - height * 0.1}V${y}H${x - w * 0.3}V${y - height * 0.1}C${x - w * 1.4} ${y - height * 0.2} ${x - w * 1.1} ${y - height * 0.7} ${x} ${y - height}z`}
    />
  );
}

/** Seven blades round a hub, centred on 0,0 with a radius of 100. */
export function FanBlades({
  fill = "#c98a5a",
  hub = "#c8452f",
}: {
  fill?: string;
  hub?: string;
}) {
  return (
    <g className="fan-blades">
      <circle r="100" fill="transparent" />
      {Array.from({ length: 7 }, (_, index) => (
        <path
          key={index}
          transform={`rotate(${(index * 360) / 7})`}
          d="M-8 -26C-34 -52 -38 -84 -14 -97C12 -98 30 -88 38 -76C16 -74 8 -52 14 -26z"
          fill={fill}
        />
      ))}
      <circle r="31" fill={hub} />
      <circle r="31" fill="none" stroke="#762319" strokeWidth="4" />
    </g>
  );
}

export function Tower(props: Art) {
  return (
    <svg viewBox="0 0 300 380" aria-hidden="true" {...props}>
      <ellipse cx="150" cy="370" rx="148" ry="9" fill="#762319" opacity=".22" />
      <path d="M52 350h34v18H52zM214 350h34v18h-34z" fill="#3a1030" />
      <path
        d="M96 34V20c0-9 6-14 14-14h80c8 0 14 5 14 14v14h-16V22h-76v12z"
        fill="#762319"
      />
      <rect x="22" y="32" width="256" height="322" rx="26" fill="#c8452f" />
      <path
        d="M242 32h10c16 0 26 10 26 26v270c0 16-10 26-26 26h-10z"
        fill="#a33524"
      />
      <path
        d="M48 32c-16 0-26 10-26 26v270c0 16 10 26 26 26h2c-8-6-12-14-12-26V58c0-12 4-20 12-26z"
        fill="#e07f69"
      />
      <circle cx="150" cy="166" r="106" fill="#762319" />
      <circle cx="150" cy="163" r="103" fill="#fff1c9" />
      <circle cx="150" cy="163" r="92" fill="#f3d79b" />
      <g transform="translate(150 163) scale(.86)">
        <FanBlades fill="#54304f" />
      </g>
      <rect x="62" y="294" width="176" height="36" rx="10" fill="#762319" />
      <circle cx="84" cy="312" r="8" fill="#fff1c9" />
      <rect x="104" y="306" width="30" height="12" rx="3" fill="#fff1c9" />
      <rect x="142" y="306" width="30" height="12" rx="3" fill="#fff1c9" />
      <circle className="power" cx="216" cy="312" r="7" fill="#7de0a0" />
    </svg>
  );
}

export function Armchair(props: Art) {
  return (
    <svg viewBox="0 0 340 300" aria-hidden="true" {...props}>
      <ellipse cx="170" cy="291" rx="166" ry="8" fill="#762319" opacity=".22" />
      <path d="M58 256h20l-10 34H54zM262 256h20l4 34h-14z" fill="#8a5a34" />
      <path
        d="M66 160V74c0-42 26-66 68-66h72c42 0 68 24 68 66v86z"
        fill="#34437f"
      />
      <path
        d="M66 160V74c0-42 26-66 68-66h10c-34 6-54 30-54 66v86z"
        fill="#7f8bbd"
      />
      <path d="M74 158h192v68H74z" fill="#232f5e" />
      <path
        d="M112 96c26-10 86-12 112 0 8 26 8 54 2 78-34 10-82 10-114 0-8-26-8-52 0-78z"
        fill="#f5a83a"
      />
      <path
        d="M196 90c12 2 22 4 28 6 8 26 8 54 2 78-8 3-18 5-28 6 10-28 10-62-2-90z"
        fill="#dc8420"
      />
      <path
        d="M76 186c0-12 8-18 20-18h148c12 0 20 6 20 18v30H76z"
        fill="#4c5da3"
      />
      <path
        d="M20 160c0-22 14-34 32-34s32 12 32 34v96H36c-10 0-16-6-16-16z"
        fill="#34437f"
      />
      <path
        d="M20 160c0-22 14-34 32-34h4c-16 4-24 16-24 34v80c0 8 2 13 6 16h-2c-10 0-16-6-16-16z"
        fill="#7f8bbd"
      />
      <path
        d="M320 160c0-22-14-34-32-34s-32 12-32 34v96h48c10 0 16-6 16-16z"
        fill="#34437f"
      />
      <path
        d="M320 160c0-22-14-34-32-34 10 6 14 18 14 34v96h2c10 0 16-6 16-16z"
        fill="#232f5e"
      />
      <path d="M84 212h172v44H84z" fill="#34437f" />
    </svg>
  );
}

export function FloorLamp(props: Art) {
  return (
    <svg viewBox="0 0 180 460" aria-hidden="true" {...props}>
      <path className="beam" d="M34 118h112l34 332H0z" fill="#fff1c9" />
      <ellipse cx="90" cy="450" rx="52" ry="7" fill="#762319" opacity=".22" />
      <path d="M86 110h8v328h-8z" fill="#3a1030" />
      <path d="M50 450c0-12 16-18 40-18s40 6 40 18z" fill="#3a1030" />
      <ellipse
        className="bulb"
        cx="90"
        cy="118"
        rx="22"
        ry="16"
        fill="#ffd98a"
      />
      <path d="M58 14h64l34 104H24z" fill="#c8452f" />
      <path d="M58 14h14L42 118H24z" fill="#e07f69" />
      <path d="M108 14h14l34 104h-26z" fill="#a33524" />
      <path d="M118 118v52" stroke="#3a1030" strokeWidth="3" />
      <circle cx="118" cy="174" r="6" fill="#f5a83a" />
    </svg>
  );
}

export function Pendant(props: Art) {
  return (
    <svg viewBox="0 0 300 230" aria-hidden="true" {...props}>
      <path d="M138 0h24v34h-24z" fill="#762319" />
      <path d="M126 28h48l8 26h-64z" fill="#a33524" />
      <ellipse cx="150" cy="184" rx="40" ry="34" fill="#ffd98a" />
      <path
        d="M112 50h76c60 14 100 62 104 126 0 8-4 12-12 12H20c-8 0-12-4-12-12C12 112 52 64 112 50z"
        fill="#c8452f"
      />
      <path
        d="M112 50h26C82 68 50 118 46 188H20c-8 0-12-4-12-12C12 112 52 64 112 50z"
        fill="#e07f69"
      />
      <path
        d="M176 50h12c60 14 100 62 104 126 0 8-4 12-12 12h-32c-2-66-26-116-72-138z"
        fill="#a33524"
      />
      <path d="M8 174h284c1 10-3 14-12 14H20c-9 0-13-4-12-14z" fill="#762319" />
    </svg>
  );
}

export function Monitor(props: Art) {
  return (
    <svg viewBox="0 0 340 270" aria-hidden="true" {...props}>
      <ellipse cx="170" cy="262" rx="110" ry="7" fill="#762319" opacity=".22" />
      <path d="M148 204h44l8 44h-60z" fill="#54304f" />
      <path d="M176 204h16l8 44h-20z" fill="#3a1030" />
      <rect x="98" y="244" width="144" height="16" rx="8" fill="#3a1030" />
      <rect x="6" y="4" width="328" height="206" rx="20" fill="#3a1030" />
      <path d="M22 20h296v160H22z" fill="#cfe0ec" />
      <circle cx="232" cy="92" r="44" fill="#fff1c9" />
      <path
        d="M22 120c60-30 110-24 150 2 50-34 100-32 146-6v64H22z"
        fill="#e3a297"
      />
      <path d="M22 152c90-20 210-22 296-4v32H22z" fill="#a9627a" />
      <circle cx="170" cy="195" r="5" fill="#e07f69" />
    </svg>
  );
}

export function Plant(props: Art) {
  return (
    <svg viewBox="0 0 160 240" aria-hidden="true" {...props}>
      <ellipse cx="80" cy="232" rx="58" ry="6" fill="#762319" opacity=".22" />
      <path
        d="M80 168C78 120 82 80 78 40M80 160c10-34 28-50 40-76M80 160c-12-30-26-44-42-62"
        stroke="#14664d"
        strokeWidth="6"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M78 62C52 50 50 22 76 2c26 18 28 46 2 60zM112 104c-8-26 6-48 40-50 4 32-12 52-40 50zM46 118C16 120 2 102 6 72c30 2 46 18 40 46z"
        fill="#17835f"
      />
      <path
        d="M78 62V2c26 18 26 46 0 60zM112 104l40-50c4 32-12 52-40 50zM46 118L6 72c30 2 46 18 40 46z"
        fill="#0f5e45"
      />
      <path d="M36 178h88l-12 54H48z" fill="#c98a3c" />
      <path d="M98 178h26l-12 54H92z" fill="#a86d28" />
      <path d="M28 160h104v22H28z" fill="#e0a653" />
    </svg>
  );
}

export function Parcel(props: Art) {
  return (
    <svg viewBox="0 0 280 230" aria-hidden="true" {...props}>
      <ellipse cx="140" cy="222" rx="134" ry="7" fill="#762319" opacity=".22" />
      <path d="M12 58h256v162H12z" fill="#d9a066" />
      <path d="M12 58h20v162H12z" fill="#efc592" />
      <path d="M226 58h42v162h-42z" fill="#b97f45" />
      <path d="M34 8h212l22 50H12z" fill="#efc592" />
      <path d="M112 8h56l6 50h-68z" fill="#e07f69" />
      <path d="M106 58h68v58l-12-9-11 9-11-9-11 9-11-9-12 9z" fill="#c8452f" />
      <path d="M44 162h78v40H44z" fill="#fff" />
      <path
        d="M54 174h48M54 188h34"
        stroke="#3a1030"
        strokeWidth="5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Stall(props: Art) {
  const stripes = ["#c8452f", "#fff1c9", "#c8452f", "#fff1c9", "#c8452f"];
  return (
    <svg viewBox="0 0 340 300" aria-hidden="true" {...props}>
      <ellipse cx="170" cy="292" rx="160" ry="7" fill="#762319" opacity=".22" />
      <path d="M34 70h14v220H34zM292 70h14v220h-14z" fill="#6b2148" />
      <path d="M48 92h244v104H48z" fill="#ffd98a" />
      <path d="M78 148h54v48H78z" fill="#34437f" />
      <path d="M118 148h14v48h-14z" fill="#232f5e" />
      <path d="M150 128h38v68h-38z" fill="#c8452f" />
      <path d="M178 128h10v68h-10z" fill="#a33524" />
      <path d="M206 160h54v36h-54z" fill="#d9a066" />
      <path d="M246 160h14v36h-14z" fill="#b97f45" />
      <path d="M22 194h296v22H22z" fill="#dcb88f" />
      <path d="M34 216h272v74H34z" fill="#8a3348" />
      <path d="M262 216h44v74h-44z" fill="#6b2148" />
      {stripes.map((fill, index) => {
        const top = 40 + index * 52;
        const low = 14 + index * 62.4;
        return (
          <path
            key={index}
            d={`M${top} 14h52L${low + 62.4} 84v10a31.2 26 0 0 1 -62.4 0V84z`}
            fill={fill}
          />
        );
      })}
    </svg>
  );
}

const props: Partial<Record<string, () => React.JSX.Element>> = {
  shop: () => (
    <>
      <Parcel height={112} />
      <Plant height={150} />
      <Tower height={196} />
    </>
  ),
  pc: () => (
    <>
      <Monitor height={150} />
      <Tower height={200} />
    </>
  ),
  home: () => (
    <>
      <FloorLamp height={236} />
      <Armchair height={168} />
      <Plant height={130} />
    </>
  ),
  discover: () => (
    <>
      <Plant height={140} />
      <Monitor height={176} />
    </>
  ),
  mission: () => (
    <>
      <FloorLamp height={226} />
      <Monitor height={150} />
      <Parcel height={96} />
    </>
  ),
  order: () => (
    <>
      <Parcel height={96} />
      <Parcel height={150} />
    </>
  ),
  stall: () => (
    <>
      <Plant height={124} />
      <Stall height={206} />
    </>
  ),
};

/** Chooses the palette and the objects for a page from its address. */
export function sceneFor(
  path: string,
  search = "",
): { scene: Scene; art: string } {
  const params = new URLSearchParams(search);
  const domain = params.get("domain");
  if (/^\/(seller|admin)/.test(path)) return { scene: "home", art: "none" };
  if (/^\/sellers\//.test(path)) return { scene: "home", art: "stall" };
  if (/^\/(cart|checkout|orders)/.test(path))
    return {
      scene: "basket",
      art: /^\/orders\/./.test(path) ? "none" : "order",
    };
  if (/^\/missions/.test(path))
    return {
      scene: "saved",
      // a mission's own page opens with a full-width sheet, so nothing stands there
      art: /^\/missions\/(?!new$)[^/]+$/.test(path) ? "none" : "mission",
    };
  if (/^\/saved/.test(path)) return { scene: "saved", art: "home" };
  if (/^\/(discover|dependency)/.test(path))
    return { scene: "day", art: "discover" };
  if (/^\/builder\/room|^\/(harmony|owned|furniture)/.test(path))
    return { scene: "home", art: "home" };
  if (/^\/(builder|bundles|build|fit|pcs)/.test(path))
    return { scene: "pc", art: "pc" };
  if (/^\/shop\//.test(path)) return { scene: "day", art: "none" };
  if (/^\/shop/.test(path))
    return {
      scene: domain === "home" ? "home" : domain === "pc" ? "pc" : "day",
      art: domain === "pc" ? "pc" : domain === "home" ? "home" : "shop",
    };
  if (/^\/(help|support|compare)/.test(path))
    return { scene: "day", art: "none" };
  return { scene: "saved", art: "home" };
}

export function SceneBand({ scene, art }: { scene: Scene; art: string }) {
  const Props = props[art];
  return (
    <div className="scene-band" data-scene={scene} aria-hidden="true">
      <LowHills />
      {Props && (
        <div className="props">
          <Props />
        </div>
      )}
    </div>
  );
}
