// The same ideas twice: as somebody's notes have them, and as they have them.
import { cn } from "cn";

type Place = "left" | "right" | "above" | "below";
/** `have`: 1 is in their head, less is fading, 0 isn't there. */
const ideas: Record<string, { name: string; x: number; y: number; name_at: Place; have: number; needs: string[] }> = {
  dct: { name: "Dominated convergence", x: 214, y: 34, name_at: "above", have: 1, needs: ["fatou"] },
  fatou: { name: "Fatou’s lemma", x: 206, y: 104, name_at: "left", have: 0, needs: ["mct", "limsup"] },
  limsup: { name: "Limit inferior", x: 74, y: 172, name_at: "below", have: 0.45, needs: [] },
  mct: { name: "Monotone convergence", x: 226, y: 178, name_at: "right", have: 0, needs: ["integral"] },
  lp: { name: "Lp spaces", x: 346, y: 62, name_at: "above", have: 0.45, needs: ["holder"] },
  holder: { name: "Hölder’s inequality", x: 334, y: 128, name_at: "right", have: 0, needs: ["integral"] },
  integral: { name: "Lebesgue integral", x: 236, y: 252, name_at: "left", have: 1, needs: ["simple", "measure"] },
  simple: { name: "Simple functions", x: 146, y: 320, name_at: "left", have: 1, needs: ["algebra"] },
  measure: { name: "Measure", x: 314, y: 316, name_at: "right", have: 1, needs: ["algebra"] },
  algebra: { name: "σ-algebra", x: 230, y: 382, name_at: "below", have: 0.45, needs: [] },
};
const places: Record<Place, { dx: number; dy: number; anchor: "start" | "middle" | "end" }> = {
  left: { dx: -13, dy: 4.5, anchor: "end" },
  right: { dx: 13, dy: 4.5, anchor: "start" },
  above: { dx: 0, dy: -15, anchor: "middle" },
  below: { dx: 0, dy: 24, anchor: "middle" },
};

function Half({ head, title }: { head?: boolean; title: string }) {
  const list = Object.values(ideas);
  const has = (i: { have: number }) => (head ? i.have : 1);
  return (
    <figure>
      <svg viewBox="0 0 484 412" className="block h-auto w-full" role="img" aria-label={title + ": " + (list.filter((i) => has(i) > 0).map((i) => i.name + (has(i) < 1 ? " (fading)" : "")).join(", "))}>
        {list.flatMap((i) =>
          i.needs.map((key) => {
            const d = ideas[key];
            const both = has(i) && has(d);
            return <line key={i.name + key} x1={i.x} y1={i.y} x2={d.x} y2={d.y} className="stroke-foreground" strokeWidth="1.1" opacity={both ? 0.5 : 0.16} strokeDasharray={both ? undefined : "2 5"} />;
          }),
        )}
        {list.map((i) => {
          const { dx, dy, anchor } = places[i.name_at];
          return (
            <g key={i.name}>
              <circle cx={i.x} cy={i.y} r="9" className="fill-background" />
              <circle cx={i.x} cy={i.y} r={has(i) ? 6 : 5.2} className={has(i) ? "fill-(--two)" : "fill-background stroke-faint"} strokeWidth="1.2" opacity={has(i) || 0.7} />
              <text x={i.x + dx} y={i.y + dy} textAnchor={anchor} className={cn("fill-foreground text-[14px]", !has(i) && "fill-faint")} opacity={has(i) === 1 ? 1 : 0.62}>
                {!has(i) ? (
                  "?"
                ) : i === ideas.lp ? (
                  <>
                    L<tspan dy="-5" fontSize="10">p</tspan>
                    <tspan dy="5"> spaces</tspan>
                  </>
                ) : (
                  i.name
                )}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-5 border-t pt-3 text-[15px] text-muted-foreground">{title}</figcaption>
    </figure>
  );
}
export const TwoGraphs = () => (
  <div className="grid grid-cols-2 gap-x-[clamp(24px,3.4vw,72px)] gap-y-12 [--two:#ecae68] max-sm:grid-cols-1 [[data-theme=light]_&]:[--two:#a97228]">
    <Half title="What is in the notes" />
    <Half head title="What you could prove tomorrow" />
  </div>
);
