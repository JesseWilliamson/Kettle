"use client";

// What the controls on the canvas are made of.
import { createContext, useContext, useRef, useState, useSyncExternalStore, type ComponentProps, type MouseEvent, type ReactNode } from "react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { DropdownMenuCheckboxItem, DropdownMenuItem, DropdownMenuShortcut } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useApp, useExcalidrawAppState } from "@excalidraw/excalidraw";

export const mac = /Mac|iPhone|iPad/.test(navigator.platform);
/** Keys written as "Ctrl+Shift+Z", as this computer writes them. */
export const keysOf = (keys: string) =>
  mac ? keys.replaceAll("Ctrl+", "⌘").replaceAll("Alt+", "⌥").replace(/Shift\+(?!click|drag)/g, "⇧").replace(/^Del$/, "⌫") : keys;
const all = (of: "[" | "]") => (mac ? "Ctrl+Alt+" : "Ctrl+Shift+") + of;
export const TO_BACK = all("[");
export const TO_FRONT = all("]");
/** Excalidraw's keys for Redo; the first is the one to name. */
export const REDO = /^Win/.test(navigator.platform) ? ["Ctrl+Y", "Ctrl+Shift+Z"] : ["Ctrl+Shift+Z"];
/** The name of a button with its keys, as Excalidraw writes it. */
export const titled = (name: string, keys?: string) => (keys ? `${name} — ${keysOf(keys)}` : name);
export type Engine = ReturnType<typeof useApp>;
type Action = Parameters<Engine["actionManager"]["executeAction"]>[0];

/** Runs an action of the engine, and says whether it applies now. */
export function useActions() {
  const app = useApp();
  const state = useExcalidrawAppState();
  return {
    app,
    state,
    run: (action: Action, value?: unknown) => app.actionManager.executeAction(action, "ui", value),
    can: (action: Action) => action.predicate?.(app.scene.getNonDeletedElements(), state, app.props, app) !== false,
  };
}

const coarse = matchMedia("(pointer: coarse)");
export const useTouch = () =>
  useSyncExternalStore(
    (changed) => {
      coarse.addEventListener("change", changed);
      return () => coarse.removeEventListener("change", changed);
    },
    () => coarse.matches,
  );

export const bar = "pointer-events-auto rounded-[12px] border border-input bg-popover shadow-soft";

/** Gives the keys back to the canvas after a click with a mouse or finger; from the keyboard you stay where you are. */
export function useBack() {
  const app = useApp();
  return (e: MouseEvent<HTMLElement>) => {
    if (e.detail && e.currentTarget.closest(".excalidraw") && !app.state.editingTextElement) app.focusContainer();
  };
}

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

/** A button that does something at once. */
export function Act({ name, hint, onClick, ...props }: { name: string; hint?: string; onClick: () => void } & Omit<ComponentProps<typeof Tap>, "onClick">) {
  const back = useBack();
  return (
    <Tap
      aria-label={name}
      title={titled(name, hint)}
      onClick={(e) => {
        onClick();
        back(e);
      }}
      {...props}
    />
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
/** One of a few. Nothing is on where the selected things differ. */
export function Choices<T>({ label, options, value, onChoose, className }: {
  label: string;
  options: readonly Choice<T>[];
  value: T | undefined;
  onChoose: (value: T) => void;
  className?: string;
}) {
  return (
    <Section label={label} className={className}>
      {options.map((o) => (
        <Act key={o.name} name={o.name} aria-pressed={value === o.value} onClick={() => onChoose(o.value)}>
          {o.icon}
        </Act>
      ))}
    </Section>
  );
}

// Popovers. A key can open one too (S and G for the colours), so which is open is kept here.
export type Panel = "help" | "stroke" | "background" | "font" | "pick-stroke" | "pick-background" | "clear";
export const Popups = createContext<{
  open: string | null;
  setOpen: (id: string | null) => void;
  /** Where popovers open. */
  side: "top" | "right";
  /** Whether the last thing used was the keyboard. */
  keys: { current: boolean };
}>({ open: null, setOpen: () => {}, side: "right", keys: { current: false } });

export function Pop({ id, name, icon, className, children, ...props }: { id?: string; name: string; icon: ReactNode; children: ReactNode | ((close: () => void) => ReactNode) } & Omit<ComponentProps<typeof Tap>, "id" | "name" | "children">) {
  const app = useApp();
  const { open, setOpen, side, keys } = useContext(Popups);
  /** One without an id can be inside another, and is open beside it. */
  const [inner, setInner] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  /** It was opened from its button with the keyboard, so that is where the focus goes back to. */
  const stay = useRef(false);
  const show = (next: boolean) => (id ? setOpen(next ? id : null) : setInner(next));
  return (
    <Popover
      open={id ? open === id : inner}
      onOpenChange={(next) => {
        if (next) stay.current = keys.current;
        show(next);
      }}
    >
      <PopoverTrigger asChild>
        {/* The engine keeps a text open while a properties-trigger is used, which has to be what is clicked itself. */}
        <Tap ref={trigger} className={cn("properties-trigger aria-expanded:bg-accent [&>*]:pointer-events-none", className)} aria-label={name} title={name} {...props}>
          {icon}
        </Tap>
      </PopoverTrigger>
      <PopoverContent
        side={side}
        align={side === "top" ? "center" : "start"}
        sideOffset={10}
        collisionPadding={8}
        aria-label={name}
        className="App-menu__left properties-content flex max-h-(--radix-popover-content-available-height) w-max max-w-[calc(100vw-16px)] flex-col gap-3 overflow-y-auto p-3 select-none"
        onCloseAutoFocus={(e) => {
          if (stay.current || !trigger.current?.closest(".excalidraw")) return void (stay.current = false);
          e.preventDefault();
          const typing = app.excalidrawContainerValue.container?.querySelector<HTMLElement>(".excalidraw-wysiwyg");
          const on = document.activeElement;
          // Somebody who went on to the message box stays there.
          if (typing) typing.focus();
          else if (!on || on === document.body || on === trigger.current) app.focusContainer();
        }}
      >
        {typeof children === "function" ? children(() => show(false)) : children}
      </PopoverContent>
    </Popover>
  );
}

// Menus.
export const Item = ({ icon, shortcut, children, ...props }: { icon?: ReactNode; shortcut?: string } & ComponentProps<typeof DropdownMenuItem>) => (
  <DropdownMenuItem className="data-[inset]:pl-9 pointer-coarse:h-11" {...props}>
    {icon}
    {children}
    {shortcut && <DropdownMenuShortcut className="pointer-coarse:hidden">{keysOf(shortcut)}</DropdownMenuShortcut>}
  </DropdownMenuItem>
);
export const Check = ({ shortcut, children, ...props }: { shortcut?: string } & ComponentProps<typeof DropdownMenuCheckboxItem>) => (
  <DropdownMenuCheckboxItem className="h-[34px] rounded-[7px] pl-9 text-[13.5px] pointer-coarse:h-11 [&>span:first-child]:left-2.5" {...props}>
    {children}
    {shortcut && <DropdownMenuShortcut className="pointer-coarse:hidden">{keysOf(shortcut)}</DropdownMenuShortcut>}
  </DropdownMenuCheckboxItem>
);
