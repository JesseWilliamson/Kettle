// The signs for the options of a drawing. The arrowheads, fills and sloppiness are
// Excalidraw's (MIT, vendor/excalidraw/LICENSE).
import { useId, type ReactNode } from "react";

const Svg = ({ box = 20, wide, className, children }: { box?: number; wide?: boolean; className?: string; children: ReactNode }) => (
  <svg
    viewBox={`0 0 ${wide ? 40 : box} ${box}`}
    className={className ?? (wide ? "size-8" : "size-5")}
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const LineIcon = ({ width, dash }: { width: number; dash?: string }) => (
  <Svg>
    <path d="M3 10h14" strokeWidth={width} strokeDasharray={dash} />
  </Svg>
);

const box = "M5.9 2.6h8.2a3.3 3.3 0 0 1 3.3 3.3v8.2a3.3 3.3 0 0 1-3.3 3.3H5.9a3.3 3.3 0 0 1-3.3-3.3V5.9a3.3 3.3 0 0 1 3.3-3.3Z";
export function FillIcon({ fill }: { fill: "hachure" | "cross-hatch" | "solid" }) {
  const id = useId();
  return (
    <Svg>
      <clipPath id={id}>
        <path d={box} />
      </clipPath>
      <path d={box} strokeWidth={1.25} fill={fill === "solid" ? "currentColor" : "none"} />
      {fill !== "solid" && (
        <g clipPath={`url(#${id})`} strokeWidth={1.25}>
          <path d="M2.3 15.2 15.2 2.3M7.3 20.2 20.2 7.3M-.2 12.7 12.7-.2M4.5 18.1 17.4 5.2" />
          {fill === "cross-hatch" && <path d="M15 17.6 2.4 5M20 12.6 7.4 0M12.6 20 0 7.4M17.9 15.4 5.3 2.7" />}
        </g>
      )}
    </Svg>
  );
}

const sloppy = [
  "M2.5 12.038c1.655-.885 5.9-3.292 8.568-4.354 2.668-1.063.101 2.821 1.32 3.104 1.218.283 5.112-1.814 5.112-1.814",
  "M2.5 12.563c1.655-.886 5.9-3.293 8.568-4.355 2.668-1.062.101 2.822 1.32 3.105 1.218.283 5.112-1.814 5.112-1.814m-13.469 2.23c2.963-1.586 6.13-5.62 7.468-4.998 1.338.623-1.153 4.11-.132 5.595 1.02 1.487 6.133-1.43 6.133-1.43",
  "M2.5 11.936c1.737-.879 8.627-5.346 10.42-5.268 1.795.078-.418 5.138.345 5.736.763.598 3.53-1.789 4.235-2.147M2.929 9.788c1.164-.519 5.47-3.28 6.987-3.114 1.519.165 1 3.827 2.121 4.109 1.122.281 3.839-2.016 4.606-2.42",
];
export const SloppyIcon = ({ level }: { level: number }) => (
  <Svg>
    <path d={sloppy[level]} strokeWidth={1.25} />
  </Svg>
);

export const EdgeIcon = ({ round }: { round: boolean }) => (
  <Svg>
    <path d={round ? "M3.3 10V8a4.7 4.7 0 0 1 4.7-4.7h2" : "M3.3 10V3.3H10"} strokeWidth={1.5} />
    <path d="M13.3 3.3h0M16.7 3.3h0M16.7 6.7h0M16.7 10h0M3.3 13.3h0M16.7 13.3h0M3.3 16.7h0M6.7 16.7h0M10 16.7h0M13.3 16.7h0M16.7 16.7h0" strokeWidth={1.5} />
  </Svg>
);

const arrows = {
  sharp: ["M6 18 18 6", "M18 10V6h-4"],
  round: ["m16 12 4-3-4-3", "M6 20C6 13.9 10.9 9 17 9h3"],
  elbow: ["M4 19h6a2 2 0 0 0 2-2V9a2 2 0 0 1 2-2h7", "m18 4 3 3-3 3"],
};
export const ArrowIcon = ({ type }: { type: keyof typeof arrows }) => (
  <Svg box={24}>
    {arrows[type].map((d) => (
      <path key={d} d={d} strokeWidth={1.6} />
    ))}
  </Svg>
);

const triangle = "M27 5l7.5 5-7.5 5Z";
const diamond = "M27 5l7 5-7 5-7-5Z";
const heads: Record<string, ReactNode> = {
  none: <path d="M6 10h28" />,
  arrow: <path d="M6 10h28m-7-5 7 5-7 5" />,
  triangle: <path d={"M6 10h21" + triangle} fill="currentColor" />,
  triangle_outline: <path d={"M6 10h21" + triangle} />,
  circle: (
    <>
      <path d="M6 10h20" />
      <circle cx="30" cy="10" r="4" fill="currentColor" />
    </>
  ),
  circle_outline: (
    <>
      <path d="M6 10h20" />
      <circle cx="30" cy="10" r="4" />
    </>
  ),
  diamond: <path d={"M6 10h14" + diamond} fill="currentColor" />,
  diamond_outline: <path d={"M6 10h14" + diamond} />,
  bar: <path d="M6 10h28m0-5v10" />,
  crowfoot_one: <path d="M6 10h28m-9-5v10" />,
  crowfoot_many: <path d="M6 10h28m-9 0 8-5m-8 5 8 5" />,
  crowfoot_one_or_many: <path d="M6 10h28m-9-6v12m0-6 8-5m-8 5 8 5" />,
};
/** The end of an arrow, or its start. */
export const HeadIcon = ({ head, start }: { head: string | null; start?: boolean }) => (
  <Svg wide>
    <g strokeWidth={2} transform={start ? "matrix(-1 0 0 1 40 0)" : undefined}>
      {heads[head ?? "none"] ?? heads.circle}
    </g>
  </Svg>
);
