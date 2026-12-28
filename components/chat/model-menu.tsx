"use client";

import { useState, type KeyboardEvent } from "react";
import { Check, ChevronRight, RotateCcw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ViewLink } from "@/components/view-link";
import { offered, setMind, useMind, usual } from "@/lib/mind";
import { effortName, effortsOf, modelName } from "@/lib/schema/models";

/** The handle's width (px). */
const HANDLE = 24;

/** The levels the model has, as stops on a track. The browser's own slider lies
    over the drawing of it, unseen, with a handle of the same size. */
function EffortSlider({ onDone }: { onDone: () => void }) {
  const { model, effort } = useMind();
  const levels = effortsOf(model);
  const at = levels.findIndex((e) => e.id === effort);
  // Some models of one's own can't be told how hard to think.
  if (levels.length < 2) return null;
  const place = (i: number) => `calc(${HANDLE / 2}px + (100% - ${HANDLE}px) * ${i / (levels.length - 1)})`;
  return (
    <div className="relative h-6">
      <div className="absolute inset-x-0 inset-y-0.5 overflow-hidden rounded-full bg-foreground/12" aria-hidden="true">
        <div className="absolute inset-y-0 left-0 bg-brand transition-[width] duration-200 ease-out" style={{ width: place(at) }} />
        {levels.map((e, i) => (
          <i key={e.id} className={`absolute top-1/2 size-1 -translate-1/2 rounded-full ${i < at ? "bg-white/50" : "bg-foreground/35"}`} style={{ left: place(i) }} />
        ))}
      </div>
      <input
        type="range"
        autoFocus
        className="peer absolute inset-0 m-0 h-full w-full cursor-pointer appearance-none opacity-0 [&::-moz-range-thumb]:size-6 [&::-moz-range-thumb]:border-0 [&::-webkit-slider-thumb]:size-6 [&::-webkit-slider-thumb]:appearance-none"
        aria-label="Thinking"
        aria-valuetext={effortName(effort)}
        min={0}
        max={levels.length - 1}
        value={at}
        onChange={(e) => setMind({ effort: levels[e.target.valueAsNumber].id })}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          onDone();
        }}
      />
      <i
        className="pointer-events-none absolute top-0 size-6 -translate-x-1/2 rounded-full bg-white shadow-[0_1px_4px_rgb(0_0_0/0.35)] transition-[left] duration-200 ease-out peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand"
        style={{ left: place(at) }}
        aria-hidden="true"
      />
    </div>
  );
}

function ModelList({ onPicked }: { onPicked: () => void }) {
  const { model } = useMind();
  function move(e: KeyboardEvent<HTMLElement>) {
    const items = [...e.currentTarget.querySelectorAll("button")];
    const now = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = { ArrowDown: now + 1, ArrowUp: now - 1, Home: 0, End: items.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    items[(next + items.length) % items.length].focus();
  }
  return (
    <>
      <p className="px-3 pt-1.5 pb-1 text-[13px] text-muted-foreground">Select model</p>
      <div role="group" aria-label="Select model" className="min-h-0 overflow-y-auto" onKeyDown={move}>
        {offered.map((m) => (
          <button
            key={m.id}
            type="button"
            autoFocus={m.id === model}
            aria-pressed={m.id === model}
            className="flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-[7px] text-left text-sm outline-hidden hover:bg-accent focus-visible:bg-accent max-sm:py-2.5"
            onClick={() => {
              setMind({ model: m.id });
              onPicked();
            }}
          >
            <span>
              {m.name}
              {m.id.startsWith("own:") && offered.some((o) => o.maker !== m.maker) && <span className="block text-xs text-muted-foreground">{m.maker}</span>}
              {m.id === usual.model && <span className="block text-xs text-muted-foreground">Default</span>}
            </span>
            {m.id === model && <Check className="size-4 text-muted-foreground" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </>
  );
}

/** How hard the model thinks and which one it is, from the next message on. It
    opens on the slider; the model's name leads to the list, and a choice there
    back to the slider. */
export function ModelMenu({ disabled, onClosed }: { disabled?: boolean; onClosed: () => void }) {
  const { model, effort } = useMind();
  const [open, setOpen] = useState<"effort" | "models" | null>(null);
  // In the app on one's own computer, before anything is connected there.
  if (!offered.length)
    return (
      <ViewLink to={{ view: "settings", section: "models" }} className="rounded-full px-3 py-1.5 text-sm text-brand-ink hover:bg-accent">
        Connect a model
      </ViewLink>
    );
  const changed = model !== usual.model || effort !== usual.effort;
  const levels = effortsOf(model).length > 1;
  return (
    <Popover open={!!open} onOpenChange={(o) => setOpen(o ? "effort" : null)}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={`Model: ${modelName(model)}${levels ? `, thinking: ${effortName(effort)}` : ""}`}
          title="Model and thinking"
          className="h-[34px] min-w-0 truncate rounded-full px-3 text-sm transition-[background-color] duration-120 hover:not-disabled:bg-accent disabled:opacity-50 data-[state=open]:bg-accent max-sm:h-[38px] max-sm:px-2"
        >
          {open === "effort" && levels ? (
            <span className="text-muted-foreground">Select effort</span>
          ) : (
            <>
              {modelName(model)}
              {levels && <span className="text-muted-foreground max-sm:hidden"> {effortName(effort)}</span>}
            </>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={6}
        collisionPadding={10}
        aria-label="Model and thinking"
        className="flex max-h-(--radix-popover-content-available-height) w-[230px] flex-col overflow-hidden rounded-[18px] p-1.5"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          onClosed();
        }}
      >
        {open === "models" ? (
          <ModelList onPicked={() => setOpen("effort")} />
        ) : (
          <div className="relative p-1 pt-0.5">
            <div className="mb-3 flex flex-col items-center">
              <span className="text-[15px] leading-6 text-brand-ink" aria-hidden="true">
                {levels ? effortName(effort) : " "}
              </span>
              <button
                type="button"
                className="flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[13px] text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground"
                aria-label={`Change model, now ${modelName(model)}`}
                onClick={() => setOpen("models")}
              >
                {modelName(model)}
                <ChevronRight className="size-3.5" aria-hidden="true" />
              </button>
            </div>
            {changed && (
              <button
                type="button"
                className="absolute top-0 right-0 grid size-8 place-items-center rounded-full text-muted-foreground transition-colors duration-120 hover:bg-accent hover:text-foreground"
                aria-label="Back to the default"
                title={`Back to the default: ${modelName(usual.model)}, ${effortName(usual.effort)}`}
                onClick={(e) => {
                  // This button goes; the slider stays.
                  e.currentTarget.closest("[data-slot=popover-content]")?.querySelector<HTMLElement>("input[type=range]")?.focus();
                  setMind(usual);
                }}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </button>
            )}
            <EffortSlider onDone={() => setOpen(null)} />
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
