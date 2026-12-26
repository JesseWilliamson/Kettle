import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DiagramCard } from "@/components/diagram/diagram";
import { SketchFigure } from "@/components/sketch/sketch";
import { isSame, KINDS, shownOf, type Issue, type Layout } from "@/lib/figures/issues";
import { useLab } from "@/lib/lab";
import type { LabDrawing } from "@/lib/schema/lab";

/** A drawing as a reply shows it in this layout, with its issues outlined. */
export function Shown({ drawing: { id, alt }, layout }: { drawing: LabDrawing; layout: Layout }) {
  const drawn = useLab((s) => s.drawn[id]);
  const outlines = useLab((s) => s.outlines);
  const look = useLab((s) => (s.look?.id === id && s.look.layout === layout ? s.look : undefined));
  const posed = look?.posed ? look.issue.state : undefined;
  const pictures = drawn?.type === "still" ? drawn.pictures : undefined;
  const sketch = useMemo(() => pictures && { id: "s_lab", version: 1, alt, ...pictures }, [pictures, alt]);
  const live = drawn?.type === "live" ? drawn : undefined;
  const diagram = useMemo(() => {
    if (!live) return;
    const controls = live.diagram.controls.map((c) => ({ ...c, value: posed?.[c.name] ?? c.value }));
    return { id: `d_lab_${id}_${layout}_${JSON.stringify(posed ?? "")}`, version: 1, title: live.title, diagram: { ...live.diagram, controls } };
  }, [live, posed, id, layout]);
  if (!drawn) return <div className="h-40" role="status" aria-label="Drawing it" />;
  if (drawn.type === "wrong")
    return (
      <div className="rounded-xl border px-4 py-3.5 text-sm">
        <p className="font-[550]">This can’t be drawn.</p>
        <ul className="mt-1.5 grid list-disc gap-1 pl-4 text-muted-foreground">
          {drawn.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
    );
  const picture = pictures && shownOf(pictures, layout);
  const size = picture ?? live!.size[layout];
  // Where a control has to be moved first, there is nothing to see yet.
  const here = drawn.issues[layout].filter((i) => i.at && (posed ? i.when === look!.issue.when : !i.when));
  return (
    <Outlined find={picture ? ".sk-sheet" : ".dg-stage"} size={size} issues={here.filter((i) => outlines || (look && isSame(i, look.issue)))} looked={look?.issue}>
      {sketch ? <SketchFigure data={sketch} /> : <DiagramCard key={diagram!.id} data={diagram!} />}
    </Outlined>
  );
}

/** Where an element lies in one around it, also when both are shown smaller. */
function within(el: HTMLElement, around: HTMLElement) {
  let [x, y] = [0, 0];
  for (let e: HTMLElement | null = el; e && e !== around; e = e.offsetParent as HTMLElement | null) {
    x += e.offsetLeft + (e === el ? 0 : e.clientLeft);
    y += e.offsetTop + (e === el ? 0 : e.clientTop);
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}
/** A little more than the words themselves. */
const over = ({ x, y, w, h }: NonNullable<Issue["at"]>, size: { w: number; h: number }) => ({
  left: `calc(${(100 * x) / size.w}% - 3px)`,
  top: `calc(${(100 * y) / size.h}% - 3px)`,
  width: `calc(${(100 * w) / size.w}% + 6px)`,
  height: `calc(${(100 * h) / size.h}% + 6px)`,
});
function Outlined({ find, size, issues, looked, children }: { find: string; size: { w: number; h: number }; issues: Issue[]; looked?: Issue; children: ReactNode }) {
  const around = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ x: 0, y: 0, w: 0, h: 0 });
  const measure = () => {
    const el = around.current?.querySelector<HTMLElement>(find);
    if (!el) return;
    const next = within(el, around.current!);
    setBox((was) => (was.x === next.x && was.y === next.y && was.w === next.w && was.h === next.h ? was : next));
  };
  useLayoutEffect(measure);
  useEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(around.current!);
    const el = around.current!.querySelector(find);
    if (el) watch.observe(el);
    return () => watch.disconnect();
  }, [find]);
  return (
    <div ref={around} className="relative">
      {children}
      {box.w > 0 && (
        <div className="pointer-events-none absolute" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
          {issues.map((issue) => (
            <span
              key={issue.kind + issue.what}
              title={KINDS[issue.kind]}
              data-looked={(looked && isSame(issue, looked)) || undefined}
              className="absolute rounded-[5px] bg-warn/10 outline-[1.5px] outline-warn/80 transition-[background-color,outline-color] data-looked:bg-warn/25 data-looked:outline-[2.5px] data-looked:outline-warn"
              style={over(issue.at!, size)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
