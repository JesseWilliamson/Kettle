"use client";

// The last year as a grid of days, darker or lighter by how many questions were
// answered (cloud/PRACTICE.md). Pointing at a day, tapping it or going to it
// with the arrow keys says how many.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "cn";
import { plural } from "@/lib/format";
import { calendar, firstWeekday, levelOf, steps, type Day } from "@/lib/practice/days";
import "./year.css";

const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" });
const monthName = utc({ month: "short" });
const dayName = utc({ weekday: "short" });
const date = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const at = (day: string) => new Date(day + "T00:00Z");
const answers = (n: number) => (n ? plural(n, "answer") : "No answers");

export function Year({ answers: times, now = Date.now() }: { answers: number[]; now?: number }) {
  const { weeks, months, total, active, most } = useMemo(
    () => calendar(times.map((m) => m * 60_000), { now, first: firstWeekday(navigator.language) }),
    // A new day begins at midnight, not with every render.
    [times, new Date(now).toDateString()],
  );
  const recent = weeks.flat().slice(-7).filter((d) => d.count).length;
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const last = { week: weeks.length - 1, day: weeks.at(-1)!.length - 1 };
  /** The day that has the figures, and the one Tab goes to. */
  const [shown, setShown] = useState<{ week: number; day: number }>();
  const [stop, setStop] = useState(last);
  const day: Day | undefined = shown && weeks[shown.week]?.[shown.day];

  // Today is at the right end.
  useLayoutEffect(() => {
    const el = scroller.current!;
    el.scrollLeft = el.scrollWidth;
  }, []);
  // Above its day, as far as the edges allow.
  useLayoutEffect(() => {
    const [el, box] = [tip.current, root.current];
    const cell = shown && box?.querySelector<HTMLElement>(`[data-at="${shown.week}.${shown.day}"]`);
    if (!el || !box || !cell) return;
    const [c, r] = [cell.getBoundingClientRect(), box.getBoundingClientRect()];
    const left = Math.max(0, Math.min(c.left + c.width / 2 - el.offsetWidth / 2 - r.left, r.width - el.offsetWidth));
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(c.top - r.top - el.offsetHeight - 5)}px)`;
  }, [shown, day]);

  // On touch it stays until something else is tapped.
  useEffect(() => {
    if (!shown) return;
    const away = (e: globalThis.PointerEvent) => !root.current?.contains(e.target as Node) && setShown(undefined);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [!shown]);

  const under = (e: PointerEvent) => {
    const [week, day] = (e.target as HTMLElement).dataset.at?.split(".").map(Number) ?? [];
    setShown(week === undefined ? undefined : { week, day });
  };
  function move(e: KeyboardEvent) {
    const by = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }[e.key];
    const end = { Home: 0, End: last.week * 7 + last.day }[e.key];
    if (by === undefined && end === undefined) return;
    e.preventDefault();
    const to = Math.max(0, Math.min(end ?? stop.week * 7 + stop.day + by!, last.week * 7 + last.day));
    const next = { week: Math.floor(to / 7), day: to % 7 };
    setStop(next);
    const cell = root.current!.querySelector<HTMLElement>(`[data-at="${next.week}.${next.day}"]`)!;
    cell.focus({ preventScroll: true });
    cell.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return (
    <div className="@container">
      <div ref={root} className="practice-year relative">
        <p className="mb-3 text-[14px] text-muted-foreground tabular-nums">
          <strong className="font-semibold text-foreground">{total ? plural(total, "answer") : "No answers"}</strong> in the last year
          {active > 0 && (
            <>
              , <span className="whitespace-nowrap">on {plural(active, "day")}</span>
            </>
          )}
          {recent > 0 && recent < active && <span className="whitespace-nowrap">{` · ${recent} of the last 7 days`}</span>}
        </p>
        <div
          ref={scroller}
          className="overflow-x-auto overscroll-x-contain [scrollbar-width:none]"
          onScroll={() => setShown(undefined)}
        >
          <div
            role="grid"
            aria-label="Answers on each day of the last year"
            aria-readonly="true"
            className="grid w-max touch-pan-x"
            style={{ gridTemplateColumns: `32px repeat(${weeks.length}, var(--day))` }}
            onKeyDown={move}
            onPointerOver={(e) => e.pointerType !== "touch" && under(e)}
            onPointerLeave={(e) => e.pointerType !== "touch" && setShown(undefined)}
            onPointerUp={(e) => e.pointerType === "touch" && under(e)}
            onFocus={(e) => {
              const [week, day] = e.target.dataset.at?.split(".").map(Number) ?? [];
              if (week !== undefined && e.target.matches(":focus-visible")) setShown({ week, day });
            }}
            onBlur={() => setShown(undefined)}
          >
            <div className="contents" aria-hidden="true">
              <span className="sticky left-0 z-1 bg-background" style={{ gridRow: 1, gridColumn: 1 }} />
              {months.map(({ week, month }, i) => {
                const until = months[i + 1]?.week ?? weeks.length;
                return (
                  <span key={month} className="overflow-hidden pb-1 pl-[1.5px] text-[11.5px] leading-4 whitespace-nowrap text-faint" style={{ gridRow: 1, gridColumn: `${week + 2} / ${until + 2}` }}>
                    {until - week > 1 && monthName.format(at(month + "-01"))}
                  </span>
                );
              })}
            </div>
            {weeks[0].map(({ date: first }, d) => (
              <div key={d} role="row" className="contents">
                <span role="rowheader" className="sticky left-0 z-1 bg-background pr-2 text-[11.5px] leading-(--day) text-faint" style={{ gridRow: d + 2 }}>
                  <span className={cn([1, 3, 5].includes(at(first).getUTCDay()) || "sr-only")}>{dayName.format(at(first))}</span>
                </span>
                {weeks.map((week, w) =>
                  week[d] ? (
                    <span
                      key={w}
                      role="gridcell"
                      tabIndex={stop.week === w && stop.day === d ? 0 : -1}
                      className="practice-day outline-none"
                      style={{ gridRow: d + 2, gridColumn: w + 2 }}
                      data-at={`${w}.${d}`}
                      data-level={levelOf(week[d].count)}
                      data-on={(shown?.week === w && shown.day === d) || undefined}
                      aria-label={`${answers(week[d].count)} on ${date.format(at(week[d].date))}`}
                    />
                  ) : null,
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-2.5 flex justify-end text-[12px] text-faint">
          <span className="flex items-center gap-[5px]" role="img" aria-label={`Lighter or darker by the number of answers, from ${steps[0]} to ${steps.at(-1)} and more`}>
            Less
            <span className="flex">
              {[0, 1, 2, 3, 4].map((level) => (
                <i key={level} className="practice-day" data-level={level} />
              ))}
            </span>
            More
          </span>
        </div>
        {total > 0 && (
          <p className="sr-only">
            {plural(total, "answer")} in the last year, on {plural(active, "day")}, most of them on {date.format(at(most.date))}: {most.count}.
          </p>
        )}
        {day && (
          <div ref={tip} className="pointer-events-none absolute top-0 left-0 z-10 rounded-md bg-foreground px-2.5 py-1 text-[12.5px] leading-snug whitespace-nowrap text-background tabular-nums" aria-hidden="true">
            <strong className="font-semibold">{answers(day.count)}</strong> · {date.format(at(day.date))}
          </div>
        )}
      </div>
    </div>
  );
}
