"use client";

// The home page's ideas on the graph's own canvas (lib/graph-engine.ts). They
// arrive one by one once it is seen, as they do in the app.
import { useEffect, useMemo, useRef, useState } from "react";
import { NodeCard, placeCard } from "@/components/graph/node-card";
import { accents, resolvedTheme, useAppearance } from "@/lib/appearance";
import { colouring, defaults, network, withNotes } from "@/lib/graph-data";
import { graphEngine, type GraphEngine, type Spot } from "@/lib/graph-engine";
import { shows, useLesson } from "./answer";
import { chains, COIN, FEW, nodes, recall } from "./ideas";
import "./look";
import "@/components/graph/graph.css";

const ARRIVES_MS = 160;
const FIRST = 3;
/** Closer together than in a large graph, and names that stay when it is small. */
const forces = (center: number, repel: number, link: number, distance: number, rise: number) => ({ ...defaults, recall: "lightness" as const, fade: -0.8, center, repel, link, distance, rise });
const [large, small] = [forces(0.774, 13.7, 0.9, 104, 0.77), forces(0.856, 14.9, 0.966, 111, 0.845)];
/** A phone's window, as max-sm: in the page's classes. */
const onPhone = () => matchMedia("(max-width: 639px)").matches;

/** The graph once so many ideas have arrived. */
function first(count: number, known: typeof recall) {
  const here = nodes.slice(0, count);
  const ids = new Set(here.map((n) => n.id));
  const joined = chains.filter((c) => ids.has(c.conclusion) && c.premises.every((p) => ids.has(p)));
  const snapshot = { nodes: here, chains: joined, sources: [], jobs: [], notes: [], recall: known, disputes: {}, checks: {} };
  return withNotes(network(here, joined, () => ""), snapshot);
}

export function Graph() {
  const answer = useLesson((s) => s.answer);
  const [count, setCount] = useState(FIRST);
  // Not when the window changes: the graph is moving on from what it was.
  const [phone] = useState(onPhone);
  const [chosen, choose] = useState<string>();
  const [over, setOver] = useState<string>();
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GraphEngine>(null);
  const card = useRef<HTMLDivElement>(null);
  const spot = useRef<Spot>(undefined);
  const appearance = useAppearance();
  // As in the graph view: thin lines need more contrast on white.
  const theme = resolvedTheme(appearance);
  const deep = theme === "light" && appearance.accent === accents[0][1];
  const settings = useMemo(() => colouring(phone ? small : large, theme), [phone, theme]);

  const known = useMemo(() => {
    if (!answer) return recall;
    return { ...recall, [COIN]: shows(answer) ? { now: 0.97, answers: 1 } : { now: 0, unshown: "gap" as const, answers: 1 } };
  }, [answer]);
  const data = useMemo(() => first(count, known), [count, known]);

  useEffect(() => {
    const stands = (at?: Spot) => {
      spot.current = at;
      setOver(at?.key);
      placeCard(card.current, at);
    };
    // Nothing floats over it here.
    const e = graphEngine(canvas.current!, choose, choose, stands, () => ({ top: 0, right: 0, bottom: 0 }));
    engine.current = e;
    const most = phone ? FEW : nodes.length;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let timer = 0;
    const watch = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        watch.disconnect();
        let n = FIRST;
        if (!calm)
          return void (timer = window.setInterval(() => {
            setCount(++n);
            if (n === most) clearInterval(timer);
          }, ARRIVES_MS));
        // One after another all the same: each is put beside what it follows from.
        while (++n < most) e.update(first(n, recall), settings, "");
        setCount(most);
      },
      { threshold: 0.35 },
    );
    watch.observe(canvas.current!);
    return () => {
      watch.disconnect();
      clearInterval(timer);
      e.dispose();
    };
  }, []);
  useEffect(() => engine.current!.update(data, settings, chosen ?? ""), [data, settings, chosen]);
  // Keeps all of it in view as it grows.
  useEffect(() => engine.current!.fit(), [count]);

  const node = nodes.find((n) => n.id === over);
  return (
    <div
      className="graph-theme graph-surface absolute inset-0 text-[13px] leading-[normal] text-(--graph-ink) select-none"
      data-deep-accent={deep || undefined}
      // Scrolling past it scrolls the page.
      onWheelCapture={(e) => e.stopPropagation()}
    >
      <canvas ref={canvas} data-nodes={count} className="absolute inset-0 block size-full touch-pan-y" aria-hidden="true" />
      {node && <NodeCard node={node} recall={known[node.id]} greys={settings.greys} card={card} spot={spot} />}
    </div>
  );
}
