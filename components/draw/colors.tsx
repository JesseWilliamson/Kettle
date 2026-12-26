"use client";

// The colours to choose from, laid out as in Excalidraw: five at hand, then the
// one in use, which opens all of them. Any of them can be dragged onto the five.
import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";
import { keepPicks, onPicks, PICKS, pinned, readPicks, type Kind } from "@/lib/draw/options";
import { colors, contrast, fromHex, fromScreen, hexOf, isCustom, known, paint, painted, parts, SHADES, SURFACE, TRANSPARENT, type Shade } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import { EyeDropperIcon, RetryIcon } from "./excalidraw-icons";
import { Act, Pop, Section, useActions } from "./parts";

/** In the order of the keys that choose them. */
const names: Record<string, string> = {
  [TRANSPARENT]: "Transparent", [SURFACE]: "Paper", $accent: "Accent", $ink: "Ink", $brown: "Brown",
  $cyan: "Cyan", $blue: "Blue", $purple: "Purple", $grape: "Grape", $pink: "Pink",
  $green: "Green", $teal: "Teal", $yellow: "Yellow", $orange: "Orange", $red: "Red",
};
const KEYS = "qwertasdfgzxcvb";
const hues = Object.keys(names);
const shades: Record<Shade, string> = { "-faint": "Faint", "-soft": "Soft", "-half": "Half", "-strong": "Strong", "": "Full" };
const steps = Object.keys(SHADES) as Shade[];
const title = { stroke: "Colour", background: "Background" };

const shaded = (color: string) => parts(color)[0] in names && color !== TRANSPARENT && color !== SURFACE;
const nameOf = (color: string) => {
  const [hue, shade] = parts(color);
  return isCustom(color) ? color.slice(1) : names[hue] + (shade && shaded(color) ? `, ${shades[shade].toLowerCase()}` : "");
};
const squares = "repeating-conic-gradient(#c9c9c9 0 25%, #fff 0 50%) 0 0 / 10px 10px";

/** The colour on the closed strip of icons: a ring for lines. Two colours at once are shown as none. */
export const Swatch = ({ color, line }: { color: string | undefined; line?: boolean }) => (
  <span
    aria-hidden="true"
    className={cn(
      "pointer-events-none grid size-[20px] place-items-center rounded-[5px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_18%,transparent)]",
      line && "rounded-full",
    )}
    style={!color ? undefined : color === TRANSPARENT ? { background: squares } : line ? { boxShadow: `inset 0 0 0 3.5px ${paint(color)}` } : { background: paint(color) }}
  >
    {!color && <span className="h-px w-2 bg-current" />}
  </span>
);

// Dragging a colour onto the five. ------------------------------------------------
type Dragged = { color: string; from?: number; x: number; y: number; size: number; over?: number };
const Drag = createContext<{ kind: Kind; drag?: Dragged; hold: (e: PointerEvent<HTMLElement>, color: string, from?: number) => void }>({ kind: "stroke", hold: () => {} });

function Dragging({ kind, children }: { kind: Kind; children: ReactNode }) {
  const [drag, setDrag] = useState<Dragged>();
  const stop = useRef<() => void>(undefined);
  useEffect(() => () => stop.current?.(), []);
  const hold = (e: PointerEvent<HTMLElement>, color: string, from?: number) => {
    if (e.button || stop.current) return;
    const { pointerId, clientX, clientY } = e;
    const size = e.currentTarget.offsetWidth;
    let now: Dragged | undefined;
    const move = (to: globalThis.PointerEvent) => {
      if (to.pointerId !== pointerId) return;
      if (!now && Math.hypot(to.clientX - clientX, to.clientY - clientY) < 6) return;
      const place = document.elementFromPoint(to.clientX, to.clientY)?.closest<HTMLElement>(`[data-picks="${kind}"] [data-pick]`);
      now = { color, from, size, x: to.clientX, y: to.clientY, over: place ? Number(place.dataset.pick) : undefined };
      setDrag(now);
    };
    const end = (to: globalThis.PointerEvent) => {
      if (to.pointerId !== pointerId) return;
      stop.current?.();
      if (!now) return;
      if (to.type === "pointerup" && now.over !== undefined) keepPicks(kind, pinned(readPicks(kind), color, now.over));
      // Letting go isn't a click on what is under it.
      const swallow = (click: Event) => (click.stopPropagation(), click.preventDefault());
      addEventListener("click", swallow, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", swallow, true));
    };
    stop.current = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
      stop.current = undefined;
      setDrag(undefined);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
  };
  return (
    <Drag value={{ kind, drag, hold }}>
      {children}
      {drag &&
        createPortal(
          <span
            aria-hidden="true"
            className="pointer-events-none fixed z-[100] rounded-[6px] shadow-pop"
            style={{ left: drag.x, top: drag.y, width: drag.size, height: drag.size, translate: "-50% -50%", background: drag.color === TRANSPARENT ? squares : paint(drag.color) }}
          />,
          document.body,
        )}
    </Drag>
  );
}

/** A colour as a button filled with it. */
function Chip({ color, on, label, from, className, ...props }: { color: string; on: boolean; label?: string; from?: number } & ComponentProps<typeof Act>) {
  const { hold } = useContext(Drag);
  const clear = color === TRANSPARENT;
  const seen = clear ? "#ffffff" : paint(color);
  return (
    <Act
      aria-pressed={on}
      className={cn(
        "size-[30px] touch-none rounded-[6px] outline-offset-2 aria-pressed:outline-[1.5px] aria-pressed:outline-brand aria-pressed:outline-solid pointer-coarse:size-10 pointer-coarse:rounded-[8px]",
        className,
      )}
      onPointerDown={(e) => hold(e, color, from)}
      {...props}
    >
      {/* Its own layer, as a button that is on has a colour too. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_16%,transparent)]"
        style={{ background: clear ? squares : seen }}
      />
      {label && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-[3px] bottom-[2px] font-mono text-[10px] leading-none font-medium pointer-coarse:hidden"
          style={{ color: contrast(seen, "#000000") > contrast(seen, "#ffffff") ? "#000" : "#fff" }}
        >
          {label}
        </span>
      )}
    </Act>
  );
}

export type ColorsProps = { kind: Kind; value: string | undefined; onChoose: (color: string) => void };

/** The five at hand. */
function Picks({ kind, value, onChoose, className }: ColorsProps & { className?: string }) {
  const picks = useSyncExternalStore(onPicks, () => readPicks(kind));
  const { drag } = useContext(Drag);
  return (
    <div data-picks={kind} className={cn("flex gap-[5px] rounded-[5px]", drag && "outline-1 outline-offset-4 outline-brand outline-dashed", className)}>
      {picks.map((color, i) => (
        <Chip
          key={i}
          data-pick={i}
          name={nameOf(color)}
          color={color}
          from={i}
          on={value === color}
          className={cn("size-[22px] rounded-[4px] transition-[scale,opacity] duration-100", drag?.over === i && "scale-120", drag?.from === i && "opacity-40")}
          onClick={() => onChoose(color)}
        />
      ))}
    </div>
  );
}

type Dropper = new () => { open: () => Promise<{ sRGBHex: string }> };
const EyeDropper = (globalThis as { EyeDropper?: Dropper }).EyeDropper;
/** Lets somebody take a colour from the screen. Undefined where the browser can't. */
export const pickFromScreen =
  EyeDropper &&
  (async (accent: string) => {
    try {
      const { sRGBHex } = await new EyeDropper().open();
      // Some give it as rgb(1, 2, 3).
      const seen = sRGBHex[0] === "#" ? sRGBHex : "#" + (sRGBHex.match(/\d+/g) ?? []).slice(0, 3).map((v) => Number(v).toString(16).padStart(2, "0")).join("");
      return fromScreen(seen, painted(), colors({ dark: false, accent }));
    } catch {
      // Escape.
    }
  });

/** The colour as it is written, on white paper. */
function Hex({ value, onChoose }: Pick<ColorsProps, "value" | "onChoose">) {
  const { accent } = useLook();
  const light = colors({ dark: false, accent });
  const now = !value ? "" : value === TRANSPARENT ? TRANSPARENT : (hexOf(value, light) ?? "").replace("#", "");
  const [typed, setTyped] = useState<string>();
  const text = typed ?? now;
  const read = (t: string) => (t.trim().toLowerCase() === TRANSPARENT ? TRANSPARENT : fromHex(t, light));
  const settle = () => {
    const color = typed !== undefined && read(typed);
    if (color && color !== value) onChoose(color);
    setTyped(undefined);
  };
  return (
    <Section label="Hex code">
      <div className="flex h-9 w-full items-center rounded-[8px] border border-input pl-2.5 text-[13px] focus-within:border-brand has-aria-invalid:border-danger pointer-coarse:h-11">
        <span className="text-muted-foreground" aria-hidden="true">#</span>
        <input
          className="h-full w-0 min-w-0 flex-1 bg-transparent px-1.5 outline-none select-text pointer-coarse:text-base"
          aria-label="Hex code"
          aria-invalid={(typed !== undefined && /[^#0-9a-f\s]/i.test(typed) && !TRANSPARENT.startsWith(typed.toLowerCase())) || undefined}
          spellCheck={false}
          autoComplete="off"
          maxLength={11}
          value={text}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setTyped(e.target.value);
            // Three digits could be the start of six.
            const color = e.target.value.replace("#", "").trim().length === 6 && read(e.target.value);
            if (color) onChoose(color);
          }}
          onBlur={settle}
          onKeyDown={(e) => {
            if (e.key !== "Escape") e.stopPropagation();
            if (e.key === "Enter") settle();
          }}
        />
        {pickFromScreen && (
          <Act name="Pick a colour from the screen" className="mr-0.5 border-l pointer-coarse:size-10" onClick={() => void pickFromScreen!(accent).then((color) => color && onChoose(color))}>
            {EyeDropperIcon}
          </Act>
        )}
      </div>
    </Section>
  );
}

/** The drawing's own colours, the most used first. */
function useOwn(kind: Kind) {
  const { app } = useActions();
  const [own] = useState(() => {
    const count = new Map<string, number>();
    for (const e of app.scene.getNonDeletedElements()) {
      const color = kind === "stroke" ? e.strokeColor : e.backgroundColor;
      if (isCustom(color)) count.set(color, (count.get(color) ?? 0) + 1);
    }
    return [...count.keys()].sort((a, b) => count.get(b)! - count.get(a)!).slice(0, 5);
  });
  return own;
}

/** Every colour, for a popover. */
function All({ picks, ...props }: ColorsProps & { picks: boolean }) {
  const { kind, value, onChoose } = props;
  const own = useOwn(kind);
  const changed = useSyncExternalStore(onPicks, () => readPicks(kind)) !== PICKS[kind];
  const [hue, shade] = parts(value ?? "");
  const has = !!value && shaded(value);
  // Another colour keeps the shade; from none, a background starts soft, as its lines stay legible on that.
  const of = (name: string) => (!shaded(name) ? name : name + (has ? shade : kind === "background" ? "-soft" : ""));
  // A colour chosen by its letter has the focus too.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = document.activeElement;
    if (at instanceof HTMLButtonElement && root.current?.contains(at)) root.current.querySelector<HTMLElement>('[data-hues] [aria-pressed="true"]')?.focus();
  }, [hue]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -5, ArrowDown: 5 }[e.key];
    const grid = arrow && (e.target as HTMLElement).closest("[data-grid]");
    if (grid) {
      const all = [...grid.querySelectorAll<HTMLElement>("button")];
      const to = all[(all.indexOf(e.target as HTMLElement) + arrow + all.length) % all.length];
      e.preventDefault();
      to.focus();
      return to.click();
    }
    const to = hues[KEYS.indexOf(e.key.toLowerCase())];
    const digit = Number(/^Digit([1-5])$/.exec(e.code)?.[1]) - 1;
    if (to) onChoose(of(to));
    else if (digit >= 0 && e.shiftKey && has) onChoose(hue + steps[digit]);
    else if (digit >= 0 && !e.shiftKey && own[digit]) onChoose(own[digit]);
    else return;
    // The tools have the same letters.
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div ref={root} className="flex w-[174px] flex-col gap-3 pointer-coarse:w-[224px]" onKeyDown={onKeyDown}>
      {picks && <Picks {...props} className="justify-between" />}
      {own.length > 0 && (
        <Section label="Colours of your own" className="gap-1.5">
          {own.map((color, i) => (
            <Chip key={color} name={nameOf(color)} hint={String(i + 1)} label={String(i + 1)} color={color} on={value === color} onClick={() => onChoose(color)} />
          ))}
        </Section>
      )}
      <Section label="Colours">
        <div data-grid data-hues className="grid grid-cols-5 gap-1.5">
          {hues.map((name, i) => (
            <Chip
              key={name}
              name={names[name]}
              hint={KEYS[i].toUpperCase()}
              label={KEYS[i]}
              autoFocus={hue === name}
              on={hue === name}
              color={of(name)}
              onClick={() => onChoose(of(name))}
            />
          ))}
        </div>
      </Section>
      <Section label="Shades">
        {has ? (
          <div data-grid className="grid grid-cols-5 gap-1.5">
            {steps.map((s, i) => (
              <Chip key={s} name={shades[s]} hint={`Shift+${i + 1}`} label={`⇧${i + 1}`} color={hue + s} on={shade === s} onClick={() => onChoose(hue + s)} />
            ))}
          </div>
        ) : (
          <p className="flex h-[30px] items-center text-xs text-faint pointer-coarse:h-10">This colour has no shades</p>
        )}
      </Section>
      <Hex {...props} />
      <div className="flex items-center gap-1 text-[11.5px] leading-[1.35] text-muted-foreground">
        <p className="flex-1">Drag any colour onto your top picks to pin it</p>
        {changed && (
          <Act name="Reset the top picks" className="size-7" onClick={() => keepPicks(kind)}>
            {RetryIcon}
          </Act>
        )}
      </div>
    </div>
  );
}

const labelOf = (kind: Kind, value: string | undefined) => `${title[kind]}: ${value && (value === TRANSPARENT || known(value)) ? nameOf(value) : "several"}`;

/** The button that shows the colour and opens all of them, on the strip of icons. */
export const ColorPop = (props: ColorsProps) => (
  <Dragging kind={props.kind}>
    <Pop id={props.kind} name={labelOf(props.kind, props.value)} icon={<Swatch color={props.value} line={props.kind === "stroke"} />}>
      <All {...props} picks />
    </Pop>
  </Dragging>
);

/** The same with the five beside it, on the panel. */
export const Colors = (props: ColorsProps) => {
  const { kind, value } = props;
  return (
    <Dragging kind={kind}>
      <Section label={title[kind]} className="flex-nowrap items-center justify-between gap-0">
        <Picks {...props} />
        <i className="mx-1.5 h-5 w-px flex-none bg-border" />
        <Pop
          id={kind}
          name={labelOf(kind, value)}
          className="size-[26px] rounded-[5px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_16%,transparent)] pointer-coarse:size-10"
          style={value ? { background: value === TRANSPARENT ? squares : paint(value) } : undefined}
          icon={value ? null : <span className="h-px w-2.5 bg-current" />}
        >
          <All {...props} picks={false} />
        </Pop>
      </Section>
    </Dragging>
  );
};
