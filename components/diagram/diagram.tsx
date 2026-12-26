"use client";

// An interactive diagram in a reply (cloud/DIAGRAMS.md): the drawing, what it
// says in words and formulas, and its controls.
import { memo, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { cn } from "cn";
import { Maximize2, Minimize2, Pause, Play, RotateCcw } from "lucide-react";
import { useLarge } from "@/components/interactive/enlarge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { frameOf } from "@/lib/diagram/frame";
import { createModel, Problems, settle, type Edits, type Model, type State } from "@/lib/diagram/model";
import { typeset, type Filled } from "@/lib/diagram/text";
import { noteUse } from "@/lib/interactive/used";
import type { Control, DiagramRef } from "@/lib/schema/diagram";
import { Figure } from "./figure";
import { useStyle, varsOf } from "@/lib/figures/use-style";
import "katex/dist/katex.min.css";
import "@/components/interactive/interactive.css";
import "@/components/questions/question-card.css";
import "./diagram.css";

/** How each diagram was left, for as long as the app is open. */
const left = new Map<string, { state: State; edits: Edits }>();
const PLAY_MS = 6000;

function attempt(diagram: DiagramRef["diagram"], edits: Edits): { model?: Model; problem?: string } {
  try {
    return { model: createModel(diagram, edits) };
  } catch (e) {
    return { problem: e instanceof Problems ? e.list[0].replace(/^[^:]*: /, "") : "This can’t be worked out." };
  }
}

/** `session` is the chat it is in, which hears how it was left. */
export const DiagramCard = memo(function DiagramCard({ data, session }: { data: DiagramRef; session?: { view: { chatId?: string } } }) {
  const { id, version, title, diagram } = data;
  const key = id + "@" + version;
  const card = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { large, place, toggle, close } = useLarge(card);
  const { live } = useStyle();
  const [edits, setEdits] = useState<Edits>(() => left.get(key)?.edits ?? {});
  const [changed, setState] = useState<State | undefined>(() => left.get(key)?.state);
  // Starting over also empties the formulas' fields.
  const [run, setRun] = useState(0);
  const { model } = useMemo(() => attempt(diagram, edits), [diagram, edits]);
  const bounds = useMemo(() => model && frameOf(model), [model]);
  const state = changed ?? model?.start ?? {};
  const latest = useRef(state);
  latest.current = state;
  const notesId = useId();

  const keep = (next: State, formulas = edits) => {
    latest.current = next;
    setState(next);
    left.set(key, { state: next, edits: formulas });
    if (session?.view.chatId) noteUse(session.view.chatId, { id, version }, { ...next, ...formulas });
  };
  const [playing, setPlaying] = useState<string>();
  useEffect(() => {
    const c = diagram.controls.find((c) => c.name === playing);
    if (!c) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let from = latest.current[c.name];
    if (from >= c.max) from = c.min;
    const began = performance.now();
    let frame = 0;
    let shown = NaN;
    const tick = (now: number) => {
      let value = from + ((c.max - c.min) * Math.max(0, now - began)) / PLAY_MS;
      // In a few still steps, for someone who asked for less motion.
      if (calm) value = from + Math.floor((value - from) / ((c.max - c.min) / 8)) * ((c.max - c.min) / 8);
      const next = settle(c, value);
      if (next !== shown) keep({ ...latest.current, [c.name]: (shown = next) });
      if (value >= c.max) setPlaying(undefined);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  const change = (next: State) => {
    setPlaying(undefined);
    keep(next);
  };
  const reset = () => {
    setPlaying(undefined);
    setEdits({});
    setRun((n) => n + 1);
    keep({ ...attempt(diagram, {}).model!.start }, {});
  };

  if (!model || !bounds) return <p className="ia-gone">{diagram.alt}</p>;
  const { notes } = model.evaluate(state);
  const sliders = diagram.controls.filter((c) => c.label);
  const formulas = diagram.values.filter((v) => v.edit);
  const said = notes.map((n) => n?.plain).filter(Boolean).join(". ");
  const touched = JSON.stringify(state) !== JSON.stringify(model.start) || !!Object.keys(edits).length;
  /** A drawing takes no more than a screen, with its controls. */
  const tallest = (width: number) => {
    if (!large) return Math.min(live.height, Math.max(240, width * 0.95), window.innerHeight * 0.62);
    const around = (card.current?.querySelector<HTMLElement>(".ia-head")?.offsetHeight ?? 0) + (panel.current?.offsetHeight ?? 0);
    return Math.max(220, window.innerHeight - around - (window.innerWidth < 640 ? 2 : 52));
  };

  return (
    <div className="flow-root" style={large ? { height: place } : undefined}>
      <dialog
        open
        className="ia-card dg-card"
        style={varsOf(live)}
        ref={card}
        role={large ? "dialog" : "figure"}
        aria-label={title}
        data-large={large || undefined}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => large && e.target === card.current && close()}
      >
        <header className="ia-head">
          <strong>{title}</strong>
          <Button variant="ghost" size="sm" className={touched ? undefined : "invisible"} onClick={reset}>
            <RotateCcw aria-hidden /> <span>Reset</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={toggle}>
            {large ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />} <span>{large ? "Close" : "Enlarge"}</span>
          </Button>
        </header>
        <div className="ia-frame dg-body">
          <Figure model={model} bounds={bounds} state={state} alt={diagram.alt} tallest={tallest} describedBy={notesId} onChange={change} />
          <div ref={panel} className={cn("dg-panel", !notes.some(Boolean) && !sliders.length && !formulas.length && "hidden")}>
            {diagram.notes.length > 0 && (
              <div className="dg-notes" aria-hidden="true">
                {notes.map((n, i) => n && <p key={i} dangerouslySetInnerHTML={{ __html: n.html }} />)}
              </div>
            )}
            {formulas.map((f) => (
              <Formula key={f.name + run} name={f.name} of={f.of!} value={edits[f.name] ?? f.expr} check={(expr) => tryFormula(diagram, { ...edits, [f.name]: expr }, f.name, bounds.x, state)} onChange={(expr) => {
                const next = { ...edits, [f.name]: expr };
                if (expr === f.expr) delete next[f.name];
                setEdits(next);
                keep(state, next);
              }} />
            ))}
            {sliders.map((c) => (
              <ControlRow key={c.name} control={c} value={state[c.name]} playing={playing === c.name} onPlay={() => setPlaying(playing === c.name ? undefined : c.name)} onChange={(v) => change({ ...state, [c.name]: v })} />
            ))}
          </div>
          <Said id={notesId} text={said} />
        </div>
      </dialog>
    </div>
  );
});

/** The notes for a screen reader: read when something has settled, not at each step. */
function Said({ id, text }: { id: string; text: string }) {
  const [quiet, setQuiet] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setQuiet(text), 700);
    return () => clearTimeout(t);
  }, [text]);
  return (
    <p id={id} className="sr-only" role="status">
      {quiet}
    </p>
  );
}

const html = (text: Filled) => (
  <>
    <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: text.html }} />
    <span className="sr-only">{text.plain}</span>
  </>
);
const written = (c: Control, v: number) => {
  const places = [0, 1, 2, 3, 4].find((d) => Math.abs(Number(c.step.toFixed(d)) - c.step) < 1e-9 && Math.abs(Number(c.value.toFixed(d)) - c.value) < 1e-9) ?? 2;
  return v.toFixed(places).replace("-", "−");
};

function ControlRow({ control: c, value, playing, onPlay, onChange }: { control: Control; value: number; playing: boolean; onPlay: () => void; onChange: (value: number) => void }) {
  const id = useId();
  const label = useMemo(() => typeset(c.label!), [c]);
  const unit = useMemo(() => c.unit && typeset(c.unit), [c]);
  if (c.kind === "switch")
    return (
      <div className="dg-row" data-kind="switch">
        <label htmlFor={id}>{html(label)}</label>
        <Switch id={id} checked={value === 1} onCheckedChange={(on) => onChange(Number(on))} />
      </div>
    );
  if (c.kind === "choice")
    return (
      <fieldset className="dg-row" data-kind="choice">
        <legend>{html(label)}</legend>
        <div className="dg-options">
          {c.options!.map((o, i) => (
            <label key={i}>
              <input type="radio" name={id} checked={value === i} onChange={() => onChange(i)} />
              <span>{html(typeset(o))}</span>
            </label>
          ))}
        </div>
      </fieldset>
    );
  const shown = written(c, value) + (unit ? (/^[°%]$/.test(unit.plain) ? "" : " ") + unit.plain : "");
  return (
    <div className="dg-row">
      <label htmlFor={id}>{html(label)}</label>
      <input
        id={id}
        className="confidence dg-slider"
        type="range"
        min={c.min}
        max={c.max}
        step="any"
        value={value}
        aria-valuetext={shown}
        style={{ "--value": (value - c.min) / (c.max - c.min) } as CSSProperties}
        onChange={(e) => onChange(settle(c, Number(e.target.value)))}
        onKeyDown={(e) => {
          const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
          if (!by || e.metaKey || e.ctrlKey || e.altKey) return;
          e.preventDefault();
          onChange(settle(c, value + by * c.step * (e.shiftKey ? 10 : 1)));
        }}
      />
      {/* As wide as its longest value, so the slider keeps its length. */}
      <output htmlFor={id} aria-hidden="true" style={{ minWidth: Math.max(written(c, c.min).length, written(c, c.max).length) + (unit ? unit.plain.length + 0.6 : 0) + "ch" }}>
        {written(c, value)}
        {unit && <span dangerouslySetInnerHTML={{ __html: (/^[°%]$/.test(unit.plain) ? "" : " ") + unit.html }} />}
      </output>
      {c.play && (
        <Button variant="ghost" size="icon" aria-label={(playing ? "Pause " : "Play ") + label.plain} title={playing ? "Pause" : "Play"} onClick={onPlay}>
          {playing ? <Pause aria-hidden /> : <Play aria-hidden />}
        </Button>
      )}
    </div>
  );
}

/** What is wrong with a formula, if anything. */
function tryFormula(diagram: DiagramRef["diagram"], edits: Edits, name: string, [from, to]: [number, number], state: State) {
  // One place where it can be asked for: a point on a hidden curve of its own.
  const probe = { type: "curve" as const, of: "probe_x", from: String(from), to: String(to), y: `${name}(probe_x)` };
  const { model, problem } = attempt({ ...diagram, shapes: [...diagram.shapes, probe] }, edits);
  if (!model) return problem;
  const curve = model.evaluate(state).shapes.at(-1)!;
  if (curve.type === "curve" && !Array.from({ length: 60 }, (_, i) => curve.at(from + ((to - from) * (i + 0.5)) / 60)[1]).some(Number.isFinite)) return "It has no value anywhere in view.";
}
function Formula({ name, of, value, check, onChange }: { name: string; of: string; value: string; check: (expr: string) => string | undefined; onChange: (expr: string) => void }) {
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string>();
  const id = useId();
  return (
    <div className="dg-formula">
      <label htmlFor={id}>{html(typeset(`$${name}(${of}) =$`))}</label>
      <input
        id={id}
        value={text}
        maxLength={300}
        spellCheck={false}
        autoCapitalize="off"
        autoComplete="off"
        autoCorrect="off"
        aria-invalid={!!problem}
        aria-describedby={id + "p"}
        onChange={(e) => {
          const next = e.target.value;
          setText(next);
          const wrong = check(next);
          setProblem(wrong);
          if (!wrong) onChange(next.trim());
        }}
      />
      <p id={id + "p"} role="status">
        {problem}
      </p>
    </div>
  );
}
