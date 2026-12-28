// How an idea fades and is brought back, worked out by the app's own model of
// memory (lib/server/memory.ts): asked again each time the chance of still
// having it is down to 90 %, and never again.
import { cn } from "cn";
import { scheduler } from "@/lib/server/memory";
import { Seen } from "./near";

const DAYS = 150;
const LOW = 0.6;
const RIGHT = 3;
type Point = [day: number, chance: number];

async function curves() {
  const { model } = await scheduler();
  type State = Parameters<typeof model.forgettingCurve>[0];
  const step = (state: State | null, days: number) => model.step({ memoryState: state, elapsedDays: days, rating: RIGHT }) as State;
  const fall = (state: State, from: number, to: number): Point[] => Array.from({ length: 49 }, (_, i) => ((to - from) * (i / 48) ** 1.6) as number).map((t) => [from + t, model.forgettingCurve(state, t)]);
  let state = step(null, 0);
  const once = fall(state, 0, DAYS);
  const pieces: Point[][] = [];
  const asked: number[] = [];
  for (let day = 0; ; ) {
    const until = day + model.nextInterval(state, 0.9);
    pieces.push(fall(state, day, Math.min(until, DAYS)));
    if (until >= DAYS) break;
    asked.push(until);
    state = step(state, until - day);
    day = until;
  }
  return { once, pieces, asked };
}
let made: ReturnType<typeof curves> | undefined;

const x = (day: number) => (100 * day) / DAYS;
const y = (chance: number) => (100 * (1 - chance)) / (1 - LOW);
const path = (points: Point[]) => points.map(([d, c], i) => (i ? "L" : "M") + x(d).toFixed(2) + " " + y(c).toFixed(2)).join("");

export async function Forgetting() {
  const { once, pieces, asked } = await (made ??= curves());
  const percent = (points: Point[]) => Math.round(points.at(-1)![1] * 100);
  const [kept, left] = [pieces.at(-1)!, once];
  const words = asked.map((d) => Math.round(d));
  return (
    <Seen className="forgetting">
      <div className="forgetting-plot" role="img" aria-label={`Asked again on days ${words.join(", ")}, an idea is still there with a chance of ${percent(kept)} % after ${DAYS} days. Never asked again, ${percent(left)} %.`}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {[1, 0.9, 0.8, 0.7, 0.6].map((c) => (
            <line key={c} x1="0" x2="100" y1={y(c)} y2={y(c)} className={cn("stroke-foreground", c === 0.9 ? "opacity-35" : "opacity-10")} strokeDasharray={c === 0.9 ? "3 4" : undefined} />
          ))}
        </svg>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="forgetting-lines">
          <path d={path(once)} className="forgetting-once" />
          {pieces.map((points, i) => (
            <path key={i} d={path(points)} className="forgetting-kept" />
          ))}
          {asked.map((d) => (
            <line key={d} x1={x(d)} x2={x(d)} y1={y(0.9)} y2={y(1)} className="forgetting-asked" />
          ))}
        </svg>
        {[1, 0.9, 0.8, 0.7, 0.6].map((c) => (
          <span key={c} className="forgetting-chance" style={{ top: y(c) + "%" }}>
            {Math.round(c * 100)} %
          </span>
        ))}
        {asked.map((d) => (
          <i key={d} className="forgetting-dot" style={{ left: x(d) + "%", top: y(1) + "%", "--when": 0.45 + 1.7 * (d / DAYS) + "s" } as object} />
        ))}
        {words.map((d) => (
          <span key={d} className="forgetting-day" style={{ left: x(d) + "%" }}>
            {d === words[0] ? "day " : ""}
            {d}
          </span>
        ))}
        <span className="forgetting-label" style={{ top: y(kept.at(-1)![1]) + "%" }}>
          asked again
        </span>
        <span className="forgetting-label text-faint" style={{ top: y(left.at(-1)![1]) + "%" }}>
          never asked again
        </span>
      </div>
    </Seen>
  );
}
