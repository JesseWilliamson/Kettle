"use client";

// The graph of mathematics on the home page, and beside it what the chosen idea
// says. Every idea can also be reached by the buttons there, without the canvas.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { chain as steps, statements } from "../statements";
import { Tex } from "../tex";
import data from "./graph.json";
import keys from "./keys.json";
import { hueOf, plate, type Data } from "./plate";

const graph = data as unknown as Data;
const stepOf = new Map(graph.chain.map((i, n) => [i, n]));
const over: number[][] = graph.ideas.map(() => []);
graph.ideas.forEach(([, , , , needs], i) => needs.forEach((d) => over[d].push(i)));
/** The best known first: those that most rests on. */
over.forEach((list) => list.sort((a, b) => over[b].length - over[a].length));
const MOST = 5;

const isLight = () => document.documentElement.dataset.theme === "light";

export function GraphFigure() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ReturnType<typeof plate>>(null);
  const [chosen, choose] = useState(graph.chain[0]);
  const [light, setLight] = useState(isLight);

  useEffect(() => {
    const el = canvas.current!;
    const it = plate(el, under.current!, graph, { still: matchMedia("(prefers-reduced-motion: reduce)").matches });
    engine.current = it;
    const paint = () => {
      setLight(isLight());
      it.paint(it.colours(isLight(), getComputedStyle(document.documentElement)));
    };
    paint();
    const size = new ResizeObserver(() => it.fit(el.clientWidth, el.clientHeight, el.clientWidth >= 640));
    size.observe(el);
    const theme = new MutationObserver(paint);
    theme.observe(document.documentElement, { attributeFilter: ["data-theme"] });
    const seen = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && it.begin(), { threshold: 0.35 });
    seen.observe(el);
    void document.fonts.load("450 13px 'Inter Variable'").then(paint);
    return () => {
      it.stop();
      size.disconnect();
      theme.disconnect();
      seen.disconnect();
    };
  }, []);
  useEffect(() => engine.current?.choose(chosen), [chosen]);

  const at = (e: { clientX: number; clientY: number; pointerType?: string }, reach: number) => {
    const box = canvas.current!.getBoundingClientRect();
    return engine.current?.at(e.clientX - box.left, e.clientY - box.top, reach);
  };
  return (
    <div className="graph-plate">
      <canvas ref={under} aria-hidden="true" className="graph-canvas" />
      <canvas
        ref={canvas}
        aria-hidden="true"
        className="graph-canvas graph-lit"
        onPointerMove={(e) => {
          if (e.pointerType === "touch") return;
          const i = at(e, 12);
          engine.current?.point(i);
          e.currentTarget.style.cursor = i === undefined ? "" : "pointer";
        }}
        onPointerLeave={() => engine.current?.point(undefined)}
        onClick={(e) => {
          const i = at(e, matchMedia("(pointer: coarse)").matches ? 24 : 12);
          if (i !== undefined) choose(i);
        }}
      />
      <Idea at={chosen} light={light} onChoose={choose} onPoint={(i) => engine.current?.point(i)} />
    </div>
  );
}

type To = { onChoose: (i: number) => void; onPoint: (i?: number) => void };
function Idea({ at, light, onChoose, onPoint }: { at: number; light: boolean } & To) {
  const [name, field, , , needs] = graph.ideas[at];
  const step = stepOf.get(at);
  const link = step === undefined ? undefined : steps[step];
  // The button that was pressed goes: the focus moves to the name it brought.
  const title = useRef<HTMLHeadingElement>(null);
  const says = link?.says ?? statements[(keys as string[])[at]];
  const typeset = useMemo(() => says && <Tex>{says}</Tex>, [says]);
  const why = useMemo(() => link && <Tex>{link.on}</Tex>, [link]);
  const next = step === undefined ? undefined : graph.chain[step + 1];
  const names = (list: number[]) =>
    list.slice(0, MOST).map((i, n) => (
      <Fragment key={i}>
      {n > 0 && ", "}
      <button type="button" className="graph-link" onClick={() => (onPoint(undefined), onChoose(i), title.current?.focus({ preventScroll: true }))} onPointerEnter={(e) => e.pointerType !== "touch" && onPoint(i)} onPointerLeave={() => onPoint(undefined)}>
        {graph.ideas[i][0]}
      </button>
      </Fragment>
    ));
  return (
    <div className="graph-idea" role="group" aria-label="The chosen idea">
      <div aria-live="polite">
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <i className="size-2 rounded-full" style={{ background: hueOf(graph.fields[field], light) }} aria-hidden="true" />
          {graph.fields[field]}
        </p>
        <h3 ref={title} tabIndex={-1} className="mt-1.5 font-serif text-[25px] leading-[1.15] tracking-[-0.012em] text-balance outline-none">{name}</h3>
        {typeset && <div className="graph-says">{typeset}</div>}
      </div>
      {needs.length > 0 && (
        <p className="graph-row">
          <span>Rests on</span> {names(needs)}
        </p>
      )}
      {why && <div className="graph-why">{why}</div>}
      {over[at].length > 0 && step === undefined && (
        <p className="graph-row">
          <span>Carries</span> {names(over[at])}
          {over[at].length > MOST && ` and ${over[at].length - MOST} more`}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        {step === undefined ? (
          <Button variant="outline" size="sm" onClick={() => (onChoose(graph.chain[0]), title.current?.focus({ preventScroll: true }))}>
            Back to the line
          </Button>
        ) : (
          <>
            <Button variant="outline" size="sm" aria-disabled={next === undefined} className="aria-disabled:opacity-50" onClick={() => next !== undefined && onChoose(next)}>
              <ArrowDown aria-hidden="true" /> Down
            </Button>
            <Button variant="ghost" size="sm" aria-disabled={!step} className="aria-disabled:opacity-50" onClick={() => step > 0 && onChoose(graph.chain[step - 1])}>
              <ArrowUp aria-hidden="true" /> Up
            </Button>
            <span className="ml-auto self-center text-[13px] text-faint tabular-nums">
              {step + 1} of {graph.chain.length}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
