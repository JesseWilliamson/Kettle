"use client";

// What the plot's controls are made of: those of the whiteboard
// (components/draw/parts.tsx), which can't be used here as they come with its engine.
import { createContext, useContext, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { useStore } from "zustand";
import { RedoIcon, UndoIcon } from "@/components/draw/excalidraw-icons";
import { Button } from "@/components/ui/button";
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuShortcut } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Pad, PadState } from "@/lib/plot/pad";

export const mac = /Mac|iPhone|iPad/.test(navigator.platform);
/** Keys written as "Ctrl+Shift+Z", as this computer writes them. */
export const keysOf = (keys: string) => (mac ? keys.replaceAll("Ctrl+", "⌘").replaceAll("Alt+", "⌥").replace(/Shift\+(?!click|drag)/g, "⇧") : keys);
export const REDO = /^Win/.test(navigator.platform) ? "Ctrl+Y" : "Ctrl+Shift+Z";
export const titled = (name: string, keys?: string) => (keys ? `${name} — ${keysOf(keys)}` : name);

const coarse = matchMedia("(pointer: coarse)");
export const useTouch = () =>
  useSyncExternalStore(
    (changed) => {
      coarse.addEventListener("change", changed);
      return () => coarse.removeEventListener("change", changed);
    },
    () => coarse.matches,
  );

export type Plotting = {
  pad: Pad;
  touch: boolean;
  /** The keys for maths are shown. */
  keypad: boolean;
  setKeypad: (on: boolean) => void;
  /** Gives the keys to the graph. */
  toGraph: () => void;
};
export const PadContext = createContext<Plotting | null>(null);
export const usePlot = () => useContext(PadContext)!;
export const usePadState = <T,>(of: (state: PadState) => T) => useStore(usePlot().pad.store, of);

export const bar = "pointer-events-auto rounded-[12px] border border-input bg-popover shadow-soft";

export const Tap = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button
    type="button"
    variant="ghost"
    size="icon"
    className={cn(
      "relative size-8 rounded-[7px] disabled:opacity-35 aria-pressed:bg-brand-soft! aria-pressed:text-brand-ink! pointer-coarse:size-11 pointer-coarse:rounded-[9px]",
      className,
    )}
    {...props}
  />
);
/** A button with a name and its keys. */
export const Act = ({ name, hint, ...props }: { name: string; hint?: string } & Omit<ComponentProps<typeof Tap>, "name">) => <Tap aria-label={name} title={titled(name, hint)} {...props} />;

export function History() {
  const { pad } = usePlot();
  const back = usePadState((s) => s.canUndo);
  const on = usePadState((s) => s.canRedo);
  return (
    <div className="flex gap-0.5" role="group" aria-label="History">
      <Act name="Undo" hint="Ctrl+Z" disabled={!back} onClick={pad.undo}>
        {UndoIcon}
      </Act>
      <Act name="Redo" hint={REDO} disabled={!on} onClick={pad.redo}>
        {RedoIcon}
      </Act>
    </div>
  );
}
export const Section = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <div role="group" aria-label={label}>
    <p className="mb-1 text-xs text-muted-foreground" aria-hidden="true">
      {label}
    </p>
    <div className={cn("flex flex-wrap gap-0.5", className)}>{children}</div>
  </div>
);
export type Choice<T> = { value: T; name: string; icon: ReactNode };
/** One of a few. */
export const Choices = <T,>({ label, options, value, onChoose }: { label: string; options: readonly Choice<T>[]; value: T; onChoose: (value: T) => void }) => (
  <Section label={label}>
    {options.map((o) => (
      <Act key={o.name} name={o.name} aria-pressed={value === o.value} onClick={() => onChoose(o.value)}>
        {o.icon}
      </Act>
    ))}
  </Section>
);

/** A button that opens something small. */
export function Pop({ name, trigger, side = "bottom", align = "end", className, children }: {
  name: string;
  trigger: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        data-plot-part
        side={side}
        align={align}
        sideOffset={6}
        collisionPadding={8}
        aria-label={name}
        className={cn("flex max-h-(--radix-popover-content-available-height) w-max max-w-[calc(100vw-16px)] flex-col gap-3 overflow-y-auto p-3 select-none", className)}
      >
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

export const Item = ({ icon, shortcut, children, ...props }: { icon?: ReactNode; shortcut?: string } & ComponentProps<typeof DropdownMenuItem>) => (
  <DropdownMenuItem className="data-[inset]:pl-9 pointer-coarse:h-11" {...props}>
    {icon}
    {children}
    {shortcut && <DropdownMenuShortcut className="pointer-coarse:hidden">{keysOf(shortcut)}</DropdownMenuShortcut>}
  </DropdownMenuItem>
);
export const Check = ({ children, ...props }: ComponentProps<typeof DropdownMenuCheckboxItem>) => (
  <DropdownMenuCheckboxItem className="h-[34px] rounded-[7px] pl-9 text-[13.5px] pointer-coarse:h-11 [&>span:first-child]:left-2.5" {...props}>
    {children}
  </DropdownMenuCheckboxItem>
);

/** A short text to fill in. It is taken over with Enter, or on leaving it. */
export function Entry({ label, value, onChange, className, valid = () => true, ...props }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  valid?: (value: string) => boolean;
} & Omit<ComponentProps<"input">, "value" | "onChange">) {
  const [typed, setTyped] = useState<string>();
  const settle = () => {
    if (typed !== undefined && typed !== value && valid(typed)) onChange(typed);
    setTyped(undefined);
  };
  return (
    <input
      className={cn(
        "h-8 min-w-0 rounded-[8px] border border-input bg-transparent px-2 text-[13px] outline-none select-text placeholder:text-faint focus-visible:border-brand aria-invalid:border-danger pointer-coarse:h-11 pointer-coarse:text-base",
        className,
      )}
      aria-label={label}
      aria-invalid={(typed !== undefined && !valid(typed)) || undefined}
      autoComplete="off"
      spellCheck={false}
      value={typed ?? value}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={settle}
      onKeyDown={(e) => {
        if (e.key === "Enter") settle();
        if (e.key === "Escape" && typed !== undefined) {
          e.stopPropagation();
          setTyped(undefined);
        }
      }}
      {...props}
    />
  );
}
/** A number as people type it: with a comma or a long minus too. */
export const numberOf = (text: string) => {
  const plain = text.trim().replace(/[−–]/g, "-").replace(",", ".");
  return plain && Number.isFinite(Number(plain)) ? Number(plain) : undefined;
};
