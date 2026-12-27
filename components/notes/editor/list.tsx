"use client";

// A list to choose from, by keys and by touch. The keys come from the editor,
// where the cursor stays, or from a field above the list.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "cn";
import type { Choice } from "./ui";

export function useChoice(choices: Choice[], query: string) {
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [query]);
  const current = Math.min(at, choices.length - 1);
  /** True when the key was for the list. */
  const key = (e: { key: string; shiftKey: boolean }) => {
    if (!choices.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      setAt((current + (e.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length);
      return true;
    }
    if (e.key === "Home" || e.key === "End") return setAt(e.key === "Home" ? 0 : choices.length - 1), true;
    if (e.key !== "Enter" && !(e.key === "Tab" && !e.shiftKey)) return false;
    choices[current]?.run();
    return true;
  };
  return { current, setAt, key };
}
export const optionId = (id: string, i: number) => `${id}-${i}`;
export function Choices({ id, label, choices, current, onHover, chosen, wide }: { id: string; label: string; choices: Choice[]; current: number; onHover: (i: number) => void; chosen?: string; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useLayoutEffect(() => {
    const list = box.current;
    const row = list?.querySelector<HTMLElement>("[aria-selected=true]");
    if (!list || !row) return;
    if (!current) list.scrollTop = 0;
    else if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop - 28;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight + 6;
  }, [current, choices]);
  return (
    <div ref={box} id={id} role="listbox" aria-label={label} className={cn("relative max-h-[min(var(--room,340px),340px)] overflow-y-auto overscroll-contain p-1.5", wide ? "w-[320px]" : "w-[264px]", "max-w-[calc(100vw-18px)]")} onPointerMove={() => void (moved.current = true)}>
      {choices.map((choice, i) => (
        <div key={choice.id} role="presentation">
          {choice.group && choice.group !== choices[i - 1]?.group && (
            <p role="presentation" className={cn("px-2 pb-1 text-[11.5px] font-medium text-faint", i ? "pt-2.5" : "pt-1")}>
              {choice.group}
            </p>
          )}
          <div
            id={optionId(id, i)}
            role="option"
            aria-selected={i === current}
            className="flex min-h-[34px] cursor-pointer items-center gap-2.5 rounded-md px-2 text-[13.5px] aria-selected:bg-accent pointer-coarse:min-h-11"
            onPointerDown={(e) => e.preventDefault()}
            onPointerEnter={() => moved.current && onHover(i)}
            onClick={choice.run}
          >
            {choice.icon && <span className="grid size-5 flex-none place-items-center text-[15px] leading-none text-muted-foreground [&_svg]:size-[17px]">{choice.icon}</span>}
            <span className="min-w-0 flex-1 truncate">{choice.label}</span>
            {choice.id === chosen ? <span className="size-1.5 rounded-full bg-brand" /> : choice.hint && <span className="flex-none font-mono text-[11.5px] text-faint">{choice.hint}</span>}
          </div>
        </div>
      ))}
    </div>
  );
}
/** The best first: what begins with the words, then what has them. */
export function narrow(choices: Choice[], query: string): Choice[] {
  const q = query.trim().toLowerCase();
  if (!q) return choices;
  const score = ({ label, words = "" }: Choice) => {
    const [l, w] = [label.toLowerCase(), words.toLowerCase()];
    return l.startsWith(q) ? 0 : l.includes(" " + q) ? 1 : w.split(" ").some((x) => x.startsWith(q)) ? 2 : l.includes(q) ? 3 : 9;
  };
  return choices
    .map((c) => [score(c), c] as const)
    .filter(([n]) => n < 9)
    .sort((a, b) => a[0] - b[0])
    .map(([, c]) => ({ ...c, group: undefined }));
}
