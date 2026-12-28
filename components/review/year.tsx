"use client";

// The last year on the start page as a grid of days, darker or lighter by how
// many questions were answered (cloud/PRACTICE.md), with a dot on those whose
// review was done. Where there is less room, the weeks that fit. Pointing at a
// day, tapping it or going to it with the arrow keys says how many.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "cn";
import { plural } from "@/lib/format";
import { calendar, firstWeekday, levelOf, type Day } from "@/lib/review/days";
import "./year.css";

const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" });
const monthName = utc({ month: "short" });
const dayName = utc({ weekday: "short" });
const date = new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const at = (day: string) => new Date(day + "T00:00Z");
const answers = (n: number) => (n ? plural(n, "answer") : "No answers");

const NAMES = 32;

export function Year({ answers: times, closed, now = Date.now() }: { answers: number[]; /** The days whose review was done. */ closed: string[]; now?: number }) {
  const all = useMemo(
    () => calendar(times.map((m) => m * 60_000), { now, first: firstWeekday(navigator.language) }),
    // A new day begins at midnight, not with every render.
    [times, new Date(now).toDateString()],
  );
  const { total, active, most } = all;
  const done = useMemo(() => new Set(closed), [closed]);
  /** How many weeks there is room for. */
  const [room, setRoom] = useState(0);
  const weeks = all.weeks.slice(-Math.max(1, room));
  const before = all.weeks.length - weeks.length;
  const months = all.months.flatMap(({ week, month }, i) => ((all.months[i + 1]?.week ?? all.weeks.length) > before ? [{ week: Math.max(0, week - before), month }] : []));
  const root = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const last = { week: weeks.length - 1, day: weeks.at(-1)!.length - 1 };
  /** The day that has the figures, and the one Tab goes to. */
  const [shown, setShown] = useState<{ week: number; day: number }>();
  const [chosen, setStop] = useState<{ week: number; day: number }>();
  const stop = chosen && weeks[chosen.week]?.[chosen.day] ? chosen : last;
  const day: Day | undefined = shown && weeks[shown.week]?.[shown.day];

  useLayoutEffect(() => {
    const el = root.current!;
    const measure = () => {
      const day = parseFloat(getComputedStyle(el.querySelector(".review-day")!).width);
      setRoom(Math.floor((el.clientWidth - NAMES) / day));
      setShown(undefined);
      setStop(undefined);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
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
    cell.focus();
  }

  return (
    <div className="@container w-full">
      <div ref={root} className="review-year relative">
        <div className="flex justify-center">
          <div
            role="grid"
            aria-label="Answers on each day of the last year"
            aria-readonly="true"
            className="grid w-max"
            style={{ gridTemplateColumns: `${NAMES}px repeat(${weeks.length}, var(--day))` }}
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
                <span role="rowheader" className="pr-2 text-[11.5px] leading-(--day) text-faint" style={{ gridRow: d + 2 }}>
                  <span className={cn([1, 3, 5].includes(at(first).getUTCDay()) || "sr-only")}>{dayName.format(at(first))}</span>
                </span>
                {weeks.map((week, w) =>
                  week[d] ? (
                    <span
                      key={w}
                      role="gridcell"
                      tabIndex={stop.week === w && stop.day === d ? 0 : -1}
                      className="review-day outline-none"
                      style={{ gridRow: d + 2, gridColumn: w + 2 }}
                      data-at={`${w}.${d}`}
                      data-level={levelOf(week[d].count)}
                      data-closed={done.has(week[d].date) || undefined}
                      data-on={(shown?.week === w && shown.day === d) || undefined}
                      aria-label={`${answers(week[d].count)} on ${date.format(at(week[d].date))}${done.has(week[d].date) ? ", review done" : ""}`}
                    />
                  ) : null,
                )}
              </div>
            ))}
          </div>
        </div>
        {total > 0 && (
          <p className="sr-only">
            {plural(total, "answer")} in the last year, on {plural(active, "day")}, most of them on {date.format(at(most.date))}: {most.count}.
          </p>
        )}
        {day && (
          <div ref={tip} className="pointer-events-none absolute top-0 left-0 z-10 rounded-md border border-input bg-popover px-2.5 py-1 text-[12.5px] leading-snug whitespace-nowrap text-popover-foreground tabular-nums shadow-soft" aria-hidden="true">
            <strong className="font-semibold">{answers(day.count)}</strong> · {date.format(at(day.date))}
            {done.has(day.date) && " · review done"}
          </div>
        )}
      </div>
    </div>
  );
}
