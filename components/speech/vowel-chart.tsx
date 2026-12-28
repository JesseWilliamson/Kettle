// Where the tongue is for a vowel, the way phoneticians draw it: the lips on the
// left, the mouth closed at the top. English words stand around it to go by.
import { cn } from "cn";
import { vowel } from "@/lib/speech/sounds/features";
import { signs } from "./signs";

const WIDTH = 196;
const HEIGHT = 132;
const TOP = 20;
const BOTTOM = 112;
const RIGHT = 188;
/** The further the mouth opens, the less far forward the tongue gets. */
const left = (open: number) => 38 + (open / 3) * 62;
const place = (sign: string): [x: number, y: number] => {
  const { open, back } = vowel(sign)!;
  return [left(open) + (back / 2) * (RIGHT - left(open)), TOP + (open / 3) * (BOTTOM - TOP)];
};
/** Only words that Britain and America say nearly alike. */
const ENGLISH: [sign: string, word: string][] = [["i", "see"], ["ɛ", "bed"], ["æ", "cat"], ["ɑ", "father"], ["u", "rule"], ["ə", "about"]];

/** `vowels`: one, or several that it glides through. `other`: what it's mixed up with. */
export function VowelChart({ vowels, other, className }: { vowels: string[]; other?: string; className?: string }) {
  const at = vowels.map(place);
  const [x, y] = at[0];
  const [toX, toY] = at.at(-1)!;
  const wrong = other && place(other);
  // On the same spot there's nothing to see: such vowels differ in the lips, or in length.
  const apart = wrong && Math.hypot(wrong[0] - x, wrong[1] - y) > 12 ? wrong : undefined;
  const near = (x2: number, y2: number) => [...at, ...(apart ? [apart] : [])].some(([a, b]) => Math.hypot(a - x2, (b - y2) * 1.6) < 17);
  const line = at.map(([a, b]) => a.toFixed(1) + " " + b.toFixed(1)).join("L");
  const angle = Math.atan2(toY - at.at(-2)?.[1]!, toX - at.at(-2)?.[0]!);
  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} aria-hidden="true" className={cn("block text-[9.5px] select-none", className)}>
      <path d={`M${left(0)} ${TOP}H${RIGHT}V${BOTTOM}H${left(3)}Z`} className="fill-foreground/[0.03] stroke-foreground/20" strokeWidth="1" strokeLinejoin="round" />
      <g className="fill-faint">
        <text x={left(0)} y={TOP - 7}>
          front
        </text>
        <text x={RIGHT} y={TOP - 7} textAnchor="end">
          back
        </text>
        <text x="0" y={TOP + 3}>
          closed
        </text>
        <text x="0" y={BOTTOM + 3}>
          open
        </text>
        {ENGLISH.filter(([sign]) => !near(...place(sign))).map(([sign, word]) => {
          const [a, b] = place(sign);
          const inside = a > RIGHT - 30;
          return (
            <g key={sign}>
              <circle cx={a} cy={b} r="1.7" className="fill-foreground/35" />
              <text x={a + (inside ? -5 : b === TOP ? 10 : 5)} y={b + (b === TOP ? 11 : b === BOTTOM ? -5 : 3.2)} textAnchor={inside ? "end" : "start"}>
                {word}
              </text>
            </g>
          );
        })}
      </g>
      {apart && (
        <g className="fill-muted-foreground">
          <circle cx={apart[0]} cy={apart[1]} r="3.5" className="fill-none stroke-muted-foreground" strokeWidth="1.5" />
          <text x={apart[0] + (apart[0] > RIGHT - 30 ? -8 : 8)} y={apart[1] + 4} textAnchor={apart[0] > RIGHT - 30 ? "end" : "start"} className={cn("text-[12px]", signs(other!))}>
            {other}
          </text>
        </g>
      )}
      {at.length > 1 && (
        <>
          <path d={"M" + line} className="fill-none stroke-brand" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M-8 -5L0 0L-8 5" transform={`translate(${toX} ${toY}) rotate(${(angle * 180) / Math.PI})`} className="fill-none stroke-brand" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
      <circle cx={x} cy={y} r="5" className="fill-brand" />
    </svg>
  );
}
