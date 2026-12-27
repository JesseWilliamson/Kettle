import type { ReactNode } from "react";
import { ChevronDown, Pause, Play, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { Topic } from "@/lib/api";
import { plural } from "@/lib/format";
import { defaults, type GraphSettings as Settings } from "@/lib/graph-data";
import { add, edit, find, remove, save } from "@/lib/groups";
import { GraphButton } from "./graph-button";

/** Filters, groups, display and forces. `compact` is inside a sheet. */
export function GraphSettings({
  o,
  groups,
  busy,
  patch,
  reset,
  sections,
  expand,
  playing,
  animate,
  compact,
  legend,
  close,
}: {
  o: Settings;
  /** With how many propositions each has now. */
  groups: (Topic & { count: number })[];
  /** Groups are being looked for, or propositions sorted into them. */
  busy?: "finding" | "sorting";
  patch: (changes: Partial<Settings>) => void;
  reset: () => void;
  sections: Record<string, boolean>;
  expand: (sections: Record<string, boolean>) => void;
  playing: boolean;
  animate?: () => void;
  compact: boolean;
  /** What the dots say, where there is no room for it beside the graph. */
  legend?: ReactNode;
  close: () => void;
}) {
  const icon = compact ? "size-[19px]" : "size-[15px]";
  const button = compact && "min-h-11 min-w-11 touch-manipulation";
  const row = cn(
    "flex items-center justify-between py-1.5",
    compact ? "min-h-11 gap-3 text-[15px]" : "min-h-[30px] gap-[5px] text-[12.5px]",
  );
  const field = cn(
    "my-[5px] block border-(--graph-hair) placeholder:text-[#757575] bg-(--graph-bg) outline-none focus:border-(--graph-accent) focus:shadow-[0_0_0_1px_var(--graph-accent)]",
    compact ? "h-11 rounded-md px-2.5 py-[9px] text-base" : "h-auto rounded-[5px] px-2 py-1.5 text-[13px]",
  );
  const ring = "focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-(--graph-accent)";
  const action = cn(
    "my-[5px] w-full bg-(--graph-hover) px-2.5 py-1.5 text-(--graph-ink) hover:not-disabled:bg-(--graph-sel)",
    compact ? "text-sm" : "text-xs leading-[normal]",
    button,
  );
  const toggle = (name: string, on: boolean, change: (on: boolean) => Partial<Settings>) => (
    <label className={row}>
      {name}
      <Switch
        checked={on}
        onCheckedChange={(on) => patch(change(on))}
        className={cn(
          "border-0 p-[3px] shadow-none duration-[140ms] focus-visible:ring-0 data-[state=checked]:bg-(--graph-accent) data-[state=unchecked]:bg-[color-mix(in_srgb,var(--graph-dim)_50%,transparent)] dark:data-[state=unchecked]:bg-[color-mix(in_srgb,var(--graph-dim)_50%,transparent)] [&>span]:bg-white! [&>span]:shadow-[0_1px_2px_#0003] [&>span]:duration-[140ms]",
          "focus-visible:outline-solid",
          ring,
          compact
            ? "data-[size=default]:h-6 data-[size=default]:w-10 [&>span]:size-[18px]! data-[state=checked]:[&>span]:translate-x-4!"
            : "data-[size=default]:h-[18px] data-[size=default]:w-[31px] [&>span]:size-3! data-[state=checked]:[&>span]:translate-x-[13px]!",
        )}
      />
    </label>
  );
  // The browser's own slider: it steps smoothly ("any") and looks as before.
  const slider = (
    name: string,
    k: "fade" | "size" | "thickness" | "center" | "repel" | "link" | "distance" | "rise",
    min: number,
    max: number,
    step: number | "any",
  ) => (
    <label className={row}>
      <span>{name}</span>
      <input
        type="range"
        className={cn(
          "min-w-[45px] cursor-pointer accent-(--graph-accent)",
          ring,
          compact ? "h-[35px] w-[46%] touch-pan-y" : "w-[43%]",
        )}
        aria-label={name}
        title={String(o[k])}
        value={o[k]}
        min={min}
        max={max}
        step={step}
        onChange={(e) => patch({ [k]: +e.target.value })}
        onDoubleClick={() => patch({ [k]: defaults[k] })}
      />
    </label>
  );
  const section = (label: string, content: ReactNode) => (
    <section className="group/section not-first:border-t not-first:border-(--graph-hair)">
      <GraphButton
        className={cn(
          "w-full justify-start gap-1.5 px-px py-2.5 font-semibold text-(--graph-ink) hover:not-disabled:bg-transparent hover:not-disabled:text-(--graph-accent)",
          compact ? "text-[15px]" : "group-first/section:w-[calc(100%-56px)]",
          button,
        )}
        aria-expanded={!!sections[label]}
        onClick={() => expand({ ...sections, [label]: !sections[label] })}
      >
        <ChevronDown
          className={cn(icon, "text-(--graph-dim) transition-transform duration-120", !sections[label] && "-rotate-90")}
        />
        {label}
      </GraphButton>
      {sections[label] && <div className={compact ? "pb-[9px]" : "px-0.5 pb-2.5"}>{content}</div>}
    </section>
  );
  return (
    <div
      className={cn(
        "overflow-auto",
        compact
          ? "min-h-0 overscroll-contain"
          : "min-h-0 w-60 rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) px-3 shadow-(--graph-shadow)",
      )}
      role={compact ? undefined : "region"}
      aria-label={compact ? undefined : "Graph settings"}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      {section(
        "Filters",
        <>
          <Input
            type="text"
            className={field}
            aria-label="Filter propositions"
            placeholder="Filter propositions…"
            value={o.search}
            onChange={(e) => patch({ search: e.target.value })}
          />
          {toggle("Notes", o.notes, (notes) => ({ notes }))}
          {toggle("Orphans", o.orphans, (orphans) => ({ orphans }))}
        </>,
      )}
      {section(
        "Groups",
        <>
          {groups.map((g, i) => (
            <div className="flex items-center gap-1" key={g.id}>
              <input
                type="color"
                className={cn("graph-swatch flex-none cursor-pointer", ring, compact ? "size-8" : "size-[18px]")}
                aria-label={"Group " + (i + 1) + " color"}
                value={g.color}
                onChange={(e) => edit(g.id, { color: e.target.value })}
              />
              <Input
                type="text"
                className={cn(field, "min-w-0 flex-1")}
                aria-label={"Group " + (i + 1)}
                aria-describedby={"count-" + g.id}
                placeholder="A topic, such as optics"
                maxLength={80}
                autoFocus={!g.name}
                value={g.name}
                onChange={(e) => edit(g.id, { name: e.target.value })}
                onBlur={() => void save(g.id)}
                onKeyDown={(e) => e.key === "Enter" && void save(g.id)}
              />
              <span id={"count-" + g.id} className="min-w-5 text-right text-[11.5px] text-(--graph-dim) tabular-nums" title={plural(g.count, "proposition")}>
                {busy && !g.sorted && g.name.trim() ? <Spinner className="ml-auto size-3" /> : g.name.trim() ? g.count : ""}
              </span>
              <GraphButton className={cn(button)} title="Remove group" aria-label={"Remove group " + (g.name.trim() || i + 1)} onClick={() => remove(g.id)}>
                <X className={icon} />
              </GraphButton>
            </div>
          ))}
          <div className="flex gap-1.5">
            <GraphButton className={cn(action, "w-auto min-w-0 flex-1 px-1")} onClick={add}>
              <Plus className={icon} />
              New group
            </GraphButton>
            <GraphButton className={cn(action, "w-auto min-w-0 flex-1 px-1 disabled:opacity-100")} disabled={busy === "finding"} onClick={() => void find()}>
              {busy === "finding" ? <Spinner className={icon} /> : <Sparkles className={icon} />}
              {busy === "finding" ? "Finding…" : "Find groups"}
            </GraphButton>
          </div>
          {/* Only one of them can be on: a dot has one colour. */}
          {toggle("Lightness by recall", o.recall === "lightness", (on) => ({ recall: on ? "lightness" : "off" }))}
          {toggle("Colour by recall", o.recall === "colour", (on) => ({ recall: on ? "colour" : "off" }))}
          {legend}
        </>,
      )}
      {section(
        "Display",
        <>
          {toggle("Arrows", o.arrows, (arrows) => ({ arrows }))}
          {slider("Text fade threshold", "fade", -3, 3, 0.1)}
          {slider("Node size", "size", 0.1, 5, "any")}
          {slider("Link thickness", "thickness", 0.1, 5, "any")}
          <GraphButton className={cn(action, "disabled:opacity-100")} onClick={animate} disabled={!animate}>
            {playing ? <Pause className={icon} /> : <Play className={icon} />}
            {playing ? "Pause" : "Animate"}
          </GraphButton>
        </>,
      )}
      {section(
        "Forces",
        <>
          {slider("Center force", "center", 0, 1, "any")}
          {slider("Repel force", "repel", 0, 20, "any")}
          {slider("Link force", "link", 0, 1, "any")}
          {slider("Link distance", "distance", 30, 500, 1)}
          {slider("Upward force", "rise", 0, 1, "any")}
        </>,
      )}
      <div
        className={cn(
          "flex items-center gap-0.5",
          compact ? "border-t border-(--graph-hair) pt-2" : "absolute top-[5px] right-2",
        )}
      >
        <GraphButton
          className={cn(compact && "w-full text-sm", button)}
          title="Restore default settings"
          aria-label="Restore default settings"
          onClick={reset}
        >
          <RotateCcw className={icon} />
          {compact && "Restore default settings"}
        </GraphButton>
        {!compact && (
          <GraphButton aria-label="Close graph settings" onClick={close}>
            <X className={icon} />
          </GraphButton>
        )}
      </div>
    </div>
  );
}
