import type { ReactNode } from "react";
import {
  Armchair,
  FanBlades,
  FloorLamp,
  Monitor,
  Plant,
  Tower,
} from "./scenery";

/* A flat drawing for every catalogue category, shown when a listing has no
   photo. All of them stand on the bottom edge of a 240 by 160 box. */

const plum = "#3a1030";
const red = "#c8452f";
const redLight = "#e07f69";
const redDeep = "#a33524";
const blue = "#34437f";
const blueLight = "#7f8bbd";
const blueDeep = "#232f5e";
const cream = "#fff1c9";
const wood = "#d9a066";
const woodLight = "#efc592";
const woodDeep = "#b97f45";
const steel = "#ccd3de";
const steelDeep = "#a4aebd";

const pins = (count: number, y: number) =>
  Array.from({ length: count }, (_, i) => (
    <path key={`${y}-${i}`} d={`M${76 + i * 13} ${y}h7v14h-7z`} fill={wood} />
  ));

const fan = (x: number, y: number, scale: number) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`}>
    <circle r="118" fill={plum} />
    <circle r="108" fill={cream} />
    <FanBlades fill="#54304f" />
  </g>
);

const drawings: Record<string, ReactNode> = {
  processors: (
    <>
      {pins(7, 22)}
      {pins(7, 140)}
      <path d="M58 34h124v108H58z" fill="#1f7a5c" />
      <path d="M168 34h14v108h-14z" fill="#14664d" />
      <path d="M80 52h80v72H80z" fill={steel} />
      <path d="M146 52h14v72h-14z" fill={steelDeep} />
      <path d="M92 70h38M92 84h26" stroke={plum} strokeWidth="6" />
      <circle cx="68" cy="132" r="4" fill={cream} />
    </>
  ),
  "graphics-cards": (
    <>
      <path d="M12 42h10v112H12z" fill={steelDeep} />
      <path d="M22 50h206v80H22z" fill={red} />
      <path d="M22 50h206v10H22z" fill={redLight} />
      <path d="M210 60h18v70h-18z" fill={redDeep} />
      <path d="M52 130h92v14H52z" fill={wood} />
      {fan(74, 94, 0.27)}
      {fan(154, 94, 0.27)}
    </>
  ),
  motherboards: (
    <>
      <path d="M46 10h148v146H46z" fill={blue} />
      <path d="M180 10h14v146h-14z" fill={blueDeep} />
      <path d="M46 10h8v146h-8z" fill={blueLight} />
      <path d="M74 28h48v48H74z" fill={cream} />
      <path d="M84 38h28v28H84z" fill={steelDeep} />
      <path d="M136 26h8v58h-8zM152 26h8v58h-8z" fill={redLight} />
      <path d="M70 98h92v9H70zM70 118h92v9H70z" fill={plum} />
      <circle cx="82" cy="142" r="5" fill="#f5a83a" />
      <circle cx="98" cy="142" r="5" fill="#f5a83a" />
    </>
  ),
  ram: (
    <>
      <path d="M22 28h196v62H22z" fill={red} />
      <path d="M22 28h196v12H22z" fill={redLight} />
      <path d="M200 40h18v50h-18z" fill={redDeep} />
      <path
        d="M44 54h28v20H44zM84 54h28v20H84zM124 54h28v20h-28z"
        fill={plum}
      />
      <path d="M12 86h208v52H12z" fill={blue} />
      <path d="M12 86h208v10H12z" fill={blueLight} />
      <path d="M202 96h18v42h-18z" fill={blueDeep} />
      <path
        d="M36 106h28v18H36zM76 106h28v18H76zM116 106h28v18h-28z"
        fill={cream}
      />
      <path d="M20 138h192v16H20z" fill={wood} />
      <path d="M112 138h10v16h-10z" fill={plum} />
    </>
  ),
  storage: (
    <>
      <path d="M52 34h136v120H52z" fill={plum} />
      <path d="M52 34h12v120H52z" fill="#54304f" />
      <path d="M78 52h84v52H78z" fill={cream} />
      <path d="M88 66h44M88 80h28" stroke={red} strokeWidth="7" />
      <path d="M78 122h22v14H78z" fill={redLight} />
      <circle cx="172" cy="140" r="5" fill="#7de0a0" />
    </>
  ),
  "power-supplies": (
    <>
      <path d="M40 38h160v116H40z" fill="#54304f" />
      <path d="M182 38h18v116h-18z" fill={plum} />
      <path d="M40 38h12v116H40z" fill="#7a5674" />
      {fan(106, 96, 0.38)}
      <path d="M164 60h12v24h-12zM164 98h12v24h-12z" fill={red} />
      <path
        d="M200 128c26 0 8 24 32 24"
        fill="none"
        stroke={redDeep}
        strokeWidth="8"
        strokeLinecap="round"
      />
    </>
  ),
  cabinets: <Tower x="50" y="0" width="140" height="160" />,
  "cooling-systems": (
    <>
      <path d="M52 22h22v132H52zM166 22h22v132h-22z" fill={steelDeep} />
      <path
        d="M52 30h136M52 44h136M52 132h136M52 146h136"
        stroke={steel}
        strokeWidth="6"
      />
      {fan(120, 88, 0.56)}
    </>
  ),
  monitors: <Monitor x="20" y="0" width="200" height="160" />,
  peripherals: (
    <>
      <path d="M8 104h166l8 50H0z" fill={plum} />
      <path d="M8 104h166l2 12H6z" fill="#54304f" />
      {Array.from({ length: 24 }, (_, i) => (
        <path
          key={i}
          d={`M${16 + (i % 8) * 19} ${112 + Math.floor(i / 8) * 13}h14v9h-14z`}
          fill={i === 7 ? red : i === 16 ? "#f5a83a" : cream}
        />
      ))}
      <path d="M194 154v-26c0-28 40-28 40 0v26z" fill={red} />
      <path d="M222 154v-44c8 3 12 9 12 18v26z" fill={redDeep} />
      <path d="M214 112v18" stroke={plum} strokeWidth="5" />
    </>
  ),
  beds: (
    <>
      <path d="M14 26h20v128H14zM214 78h14v76h-14z" fill={woodDeep} />
      <path d="M34 96h180v34H34z" fill={wood} />
      <path d="M34 72h180v30H34z" fill={cream} />
      <path d="M42 52h48c8 0 10 24 0 24H42z" fill="#fff" />
      <path d="M96 66h118v44H96z" fill={red} />
      <path d="M96 66h118v12H96z" fill={redLight} />
      <path d="M196 78h18v32h-18z" fill={redDeep} />
    </>
  ),
  sofas: (
    <>
      <path d="M34 146h10v10H34zM196 146h10v10h-10z" fill={woodDeep} />
      <path d="M36 42c0-12 8-18 18-18h132c10 0 18 6 18 18v66H36z" fill={blue} />
      <path
        d="M36 42c0-12 8-18 18-18h8c-8 4-10 10-10 18v66H36z"
        fill={blueLight}
      />
      <path d="M118 30h4v72h-4z" fill={blueDeep} />
      <path d="M36 94h168v34H36z" fill="#4c5da3" />
      <path d="M62 62l34-8 8 34-34 8z" fill="#f5a83a" />
      <path
        d="M12 84c0-20 32-20 32 0v64H18c-4 0-6-2-6-6zM228 84c0-20-32-20-32 0v64h26c4 0 6-2 6-6z"
        fill={blue}
      />
      <path d="M44 124h152v24H44z" fill={blueDeep} />
    </>
  ),
  tables: (
    <>
      <path d="M36 66h14v90H36zM190 66h14v90h-14z" fill={woodDeep} />
      <path d="M10 48h220v20H10z" fill={wood} />
      <path d="M10 48h220v7H10z" fill={woodLight} />
      <path d="M96 48l-6-34h34l-6 34z" fill={red} />
      <path d="M112 14h12l-6 34h-10z" fill={redDeep} />
      <path
        d="M106 14c-4-10-10-12-16-14M108 14c2-8 8-12 14-14"
        stroke="#17835f"
        strokeWidth="4"
      />
    </>
  ),
  chairs: <Armchair x="28" y="0" width="184" height="160" />,
  wardrobes: (
    <>
      <path d="M56 146h12v10H56zM172 146h12v10h-12z" fill={plum} />
      <path d="M46 4h148v144H46z" fill={wood} />
      <path d="M46 4h148v10H46z" fill={woodLight} />
      <path d="M180 14h14v134h-14z" fill={woodDeep} />
      <path d="M58 24h54v112H58zM120 24h54v112h-54z" fill={woodLight} />
      <path
        d="M104 76v14M128 76v14"
        stroke={plum}
        strokeWidth="6"
        strokeLinecap="round"
      />
    </>
  ),
  rugs: (
    <>
      <path d="M40 74h160l34 72H6z" fill={red} />
      <path d="M58 84h124l22 50H36z" fill={cream} />
      <path d="M78 94h84l10 30H68z" fill={blue} />
      <path d="M104 101h32l4 15h-40z" fill="#f5a83a" />
      <path
        d="M6 146v10M30 146v10M54 146v10M78 146v10M102 146v10M126 146v10M150 146v10M174 146v10M198 146v10M222 146v10M234 146v10"
        stroke={redDeep}
        strokeWidth="4"
      />
    </>
  ),
  lighting: <FloorLamp x="80" y="0" width="80" height="160" />,
  shelves: (
    <>
      <path d="M36 4h12v152H36zM192 4h12v152h-12z" fill={woodDeep} />
      <path
        d="M36 4h168v10H36zM36 52h168v10H36zM36 100h168v10H36zM36 146h168v10H36z"
        fill={wood}
      />
      <path d="M58 24h10v28H58zM84 20h10v32H84z" fill={red} />
      <path d="M71 18h10v34H71z" fill={blue} />
      <circle cx="162" cy="38" r="14" fill="#f5a83a" />
      <path d="M60 76h46v24H60z" fill={blueLight} />
      <path d="M150 72h12v28h-12zM166 78h10v22h-10z" fill="#17835f" />
      <path d="M126 122h48v24h-48z" fill={redLight} />
    </>
  ),
  "decorative-accessories": <Plant x="64" y="0" width="112" height="160" />,
};

export function PartArt({
  category,
  domain,
}: {
  category: string;
  domain: "pc" | "home" | null;
}) {
  return (
    <svg viewBox="0 0 240 160" aria-hidden="true">
      {drawings[category] ??
        drawings[domain === "home" ? "decorative-accessories" : "cabinets"]}
    </svg>
  );
}
