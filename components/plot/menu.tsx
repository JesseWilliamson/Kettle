"use client";

// The plot's menu, the axes in detail, and its shortcuts.
import { useLayoutEffect, useState, type ReactNode } from "react";
import { GraduationCap, PanelRightClose, Settings, SlidersHorizontal } from "lucide-react";
import { ExportImageIcon, HelpIcon, PngIcon, TrashIcon } from "@/components/draw/excalidraw-icons";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { closePad } from "@/lib/draw/panel";
import { isTeachers, withoutTeachers } from "@/lib/plot/hand";
import { minus, stepFrom, told, written } from "@/lib/plot/numbers";
import { copyImage, saveImage } from "@/lib/plot/render";
import type { Stage } from "@/lib/plot/stage";
import { isEmpty, type Axis, type AxisName, type Grid, type Plot, type Settings as Set, type Span } from "@/lib/plot/state";
import { logsOf, numberAt } from "@/lib/plot/view";
import { Check, Entry, Item, keysOf, mac, numberOf, REDO, Tap, usePadState, usePlot } from "./parts";

const refused = (e: unknown) => {
  console.error("plot", e);
  toast("The picture couldn’t be made.", { tone: "error" });
};
export const copyAsImage = (plot: Plot) => {
  if (!isEmpty(plot)) copyImage(plot).then(() => toast("Copied as an image"), refused);
};

export function Menu({ onAxes, onHelp, className }: { onAxes: () => void; onHelp: () => void; className?: string }) {
  const { pad, toGraph } = usePlot();
  const settings = usePadState((s) => s.plot.settings);
  const space = usePadState((s) => s.plot.space);
  const empty = usePadState((s) => isEmpty(s.plot));
  const taught = usePadState((s) => s.plot.rows.some(isTeachers));
  const now = () => pad.store.getState().plot;
  const set = (next: Partial<Set>) => pad.change({ settings: { ...settings, ...next } });
  const grid = (kind: Grid) => (on: boolean) => set({ grid: on ? kind : "none" });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Tap aria-label="Menu" title="Menu" className={className}>
          <Settings />
        </Tap>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-plot-part
        side="left"
        align="start"
        sideOffset={8}
        collisionPadding={8}
        className="min-w-[230px]"
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          // A dialog that this opened has the focus by now.
          if (document.activeElement === document.body) toGraph();
        }}
      >
        <Item icon={ExportImageIcon} disabled={empty} onSelect={() => void saveImage(now()).catch(refused)}>
          Save as image
        </Item>
        <Item icon={PngIcon} shortcut="Shift+Alt+C" disabled={empty} onSelect={() => copyAsImage(now())}>
          Copy as image
        </Item>
        <DropdownMenuSeparator />
        <Check checked={space ? settings.grid !== "none" : settings.grid === "square"} onCheckedChange={grid("square")}>
          Grid
        </Check>
        {!space && (
          <Check checked={settings.grid === "polar"} onCheckedChange={grid("polar")}>
            Polar grid
          </Check>
        )}
        <Check checked={settings.axes} onCheckedChange={(axes) => set({ axes })}>
          Axes
        </Check>
        <Check checked={settings.numbers} onCheckedChange={(numbers) => set({ numbers })}>
          Numbers
        </Check>
        <Check checked={settings.degrees} onCheckedChange={(degrees) => set({ degrees })}>
          Angles in degrees
        </Check>
        {space && (
          <Check checked={!!settings.clear} onCheckedChange={(clear) => set({ clear: clear || undefined })}>
            See-through surfaces
          </Check>
        )}
        <Item icon={<SlidersHorizontal />} onSelect={onAxes}>
          Axes in detail…
        </Item>
        <DropdownMenuSeparator />
        <Item icon={HelpIcon} shortcut="?" onSelect={onHelp}>
          Shortcuts
        </Item>
        {taught && (
          <Item icon={<GraduationCap />} onSelect={() => pad.change({ rows: withoutTeachers(now().rows) })}>
            Remove the teacher’s rows
          </Item>
        )}
        <Item icon={TrashIcon} disabled={empty} onSelect={() => pad.clear()}>
          Clear
        </Item>
        <Item icon={<PanelRightClose />} onSelect={closePad}>
          Hide
        </Item>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const Window = ({ title, about, onClose, className, children }: { title: string; about?: string; onClose: () => void; className: string; children: ReactNode }) => {
  const { toGraph } = usePlot();
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className={"flex max-h-[min(720px,calc(100dvh-2rem))] flex-col gap-0 rounded-[16px] border-input bg-popover p-0 shadow-pop " + className}
        {...(about ? {} : { "aria-describedby": undefined })}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          toGraph();
        }}
      >
        <DialogTitle className="px-5 pt-5 pb-1 text-base">{title}</DialogTitle>
        {about && <DialogDescription className="px-5 pb-3 text-[13px]">{about}</DialogDescription>}
        {children}
      </DialogContent>
    </Dialog>
  );
};

const KINDS = [
  { name: "Plain numbers", shown: "1", of: {} },
  { name: "In parts of π", shown: "π", of: { pi: true } },
  { name: "Powers of ten", shown: "10ⁿ", of: { log: true } },
] as const;
/** A number that may be in parts of π. */
const ending = (text: string) => {
  const part = stepFrom(text.trim().replace(/^[-−–]/, ""));
  return numberOf(text) ?? (part?.step && (/^[-−–]/.test(text.trim()) ? -part.step : part.step));
};
/** What the axes run over, the numbers along them, and what they are called. */
export function Axes({ stage, onClose }: { stage?: Stage; onClose: () => void }) {
  const { pad } = usePlot();
  const { space, box, view, settings } = usePadState((s) => s.plot);
  void view;
  // A zoom that still glides would change the numbers under the cursor.
  useLayoutEffect(() => pad.halt?.(), [pad]);
  const logs = space ? { x: false, y: false } : logsOf(settings);
  const isLog = (axis: AxisName) => axis !== "z" && logs[axis];
  const seen = space || !stage ? box : { ...box, ...stage.seen() };
  const [sizes, setSizes] = useState<Partial<Record<AxisName, [string, string]>>>({});
  const axes = space ? (["x", "y", "z"] as const) : (["x", "y"] as const);
  const shown = (axis: AxisName) => seen[axis].map((v) => minus(written(numberAt(isLog(axis), v), isLog(axis) ? 3 : 5))) as [string, string];
  const spanOf = (axis: AxisName): Span | undefined => {
    if (!sizes[axis]) return seen[axis];
    const [a, b] = sizes[axis].map(ending);
    if (a === undefined || b === undefined || !(b > a)) return;
    if (isLog(axis)) return a > 0 ? [Math.log10(a), Math.log10(b)] : undefined;
    return b - a > Math.max(Math.abs(a), Math.abs(b)) * 1e-9 && Math.abs(a) < 1e12 && Math.abs(b) < 1e12 ? [a, b] : undefined;
  };
  const right = axes.every(spanOf);
  const done = () => {
    if (!right) return;
    if (Object.keys(sizes).length) {
      if (space) pad.look({ box: { ...box, x: spanOf("x")!, y: spanOf("y")!, z: spanOf("z")! } });
      else if (!sizes.y) stage?.fit(spanOf("x")!, view.ratio === 1 ? undefined : spanOf("y"));
      else stage?.fit(spanOf("x")!, spanOf("y"));
    }
    onClose();
  };
  return (
    <Window title="Axes" onClose={onClose} className="sm:max-w-[420px]">
      <form
        className="flex flex-col gap-2.5 overflow-y-auto px-5 pt-3 pb-5"
        onSubmit={(e) => {
          e.preventDefault();
          done();
        }}
      >
        <div className="grid grid-cols-[auto_1fr_1fr_1fr] items-center gap-2 text-[13px]">
          <span />
          {["From", "To", "Step"].map((head) => (
            <span key={head} className="text-xs text-muted-foreground">
              {head}
            </span>
          ))}
          {axes.map((axis, i) => {
            const own = settings.axis?.[axis] ?? {};
            const kind = KINDS.findLast((k) => (Object.keys(k.of) as (keyof Axis)[]).every((key) => own[key] && (key !== "log" || !space)))!;
            return (
              <AxisLines
                key={axis}
                axis={axis}
                wrong={!spanOf(axis)}
                size={sizes[axis] ?? shown(axis)}
                onSize={(size) => setSizes({ ...sizes, [axis]: size })}
                step={isLog(axis) ? undefined : own.step ? told(own.step, own.step, own) : ""}
                onStep={(text) => pad.axis(axis, text.trim() ? { ...stepFrom(text)!, ...(own.pi ? { pi: true } : {}) } : { step: undefined })}
                name={settings.names[i]}
                onName={(name) => {
                  const names = [...settings.names] as Set["names"];
                  names[i] = name.trim();
                  pad.change({ settings: { ...settings, names } });
                }}
              >
                <div role="group" aria-label={`Numbers along ${axis}`} className="flex justify-end gap-0.5">
                  {KINDS.filter((k) => !space || !("log" in k.of)).map((k) => (
                    <Tap
                      key={k.name}
                      className="w-auto min-w-8 px-1.5 text-[13px] pointer-coarse:w-auto pointer-coarse:min-w-9"
                      aria-label={k.name}
                      title={k.name}
                      aria-pressed={kind === k}
                      onClick={() => {
                        const { [axis]: _, ...others } = sizes;
                        setSizes(others);
                        pad.axis(axis, { pi: undefined, log: undefined, step: undefined, ...k.of });
                      }}
                    >
                      {k.shown}
                    </Tap>
                  ))}
                </div>
              </AxisLines>
            );
          })}
        </div>
        {!right && (
          <p className="text-[13px] text-warn" role="alert">
            {axes.some((a) => !spanOf(a) && isLog(a)) ? "“From” has to be above 0, and below “To”." : "“From” has to be a number below “To”."}
          </p>
        )}
        <div className="mt-2 flex items-center justify-between gap-2">
          {space || logs.x !== logs.y ? (
            <span />
          ) : (
            <Button
              variant="outline"
              className="pointer-coarse:h-11"
              disabled={Math.abs(view.ratio - 1) < 1e-9 && !sizes.y}
              onClick={() => {
                const x = spanOf("x");
                if (x) stage?.fit(x);
                setSizes({});
              }}
              type="button"
            >
              Same scale on both
            </Button>
          )}
          <Button type="submit" className="pointer-coarse:h-11" disabled={!right}>
            Done
          </Button>
        </div>
      </form>
    </Window>
  );
}
const field =
  "h-9 w-full min-w-0 rounded-[8px] border border-input bg-transparent px-2.5 text-[13.5px] tabular-nums outline-none focus-visible:border-brand aria-invalid:border-warn pointer-coarse:h-11 pointer-coarse:text-base";
type AxisLine = { axis: string; size: [string, string]; onSize: (size: [string, string]) => void; /** None on an axis of powers. */ step?: string; onStep: (step: string) => void; name: string; onName: (name: string) => void; wrong: boolean; children: ReactNode };
function AxisLines({ axis, size, onSize, step, onStep, name, onName, wrong, children }: AxisLine) {
  return (
    <>
      <i className="w-4 font-serif text-[17px]">{axis}</i>
      <input className={field} aria-label={`${axis} from`} aria-invalid={wrong || undefined} autoComplete="off" value={size[0]} onChange={(e) => onSize([e.target.value, size[1]])} />
      <input className={field} aria-label={`${axis} to`} aria-invalid={wrong || undefined} autoComplete="off" value={size[1]} onChange={(e) => onSize([size[0], e.target.value])} />
      <Entry
        label={`Step of ${axis}`}
        className="h-9 w-full text-[13.5px] tabular-nums disabled:opacity-50"
        maxLength={30}
        disabled={step === undefined}
        placeholder={step === undefined ? "× 10" : "Any"}
        value={step ?? ""}
        valid={(text) => !text.trim() || !!stepFrom(text)}
        onChange={onStep}
      />
      <span />
      <Entry label={`Name of the ${axis} axis`} className="col-span-2 h-9 w-full text-[13.5px]" maxLength={60} placeholder="Name" value={name} onChange={onName} />
      <div className="mb-2">{children}</div>
    </>
  );
}

const groups: [string, [string, ...string[]][]][] = [
  ["In a formula", [
    ["Next row", "Enter"],
    ["Row above or below", "↑", "↓"],
    ["Move the row", "Alt+↑", "Alt+↓"],
    ["Delete an empty row", "Backspace"],
    ["Fraction", "/"],
    ["Power", "^"],
    ["Index", "_"],
    ["Square root", "sqrt"],
    ["Greek letters", "pi", "theta"],
    ["≤ and ≥", "<=", ">="],
    ["Only where", "{ }"],
    ["Note", "\" in an empty row"],
    ["Best fit", "~"],
    ["With a value of its own", "with a = 3"],
    ["An action", "a -> a + 1"],
    ["A function by itself", "f(0) = 1", "f(n) = n f(n-1)"],
    ["One for each", "[n^2 for n = [1...5]]"],
    ["Leave the formula", "Esc"],
  ]],
  ["On the plot", [
    ["Zoom", "Wheel", "+", "−"],
    ["Stretch an axis", "Shift+drag it"],
    ["Move around", "Drag", "Arrows"],
    ["Back to the start", "0"],
    ["Read off a curve", "Press on it"],
    ["Follow it", "←", "→"],
    ["Keep a label open", "Click the point"],
    ["Delete the row", "Delete", "Backspace"],
  ]],
  ["Anywhere", [
    ["Undo", "Ctrl+Z"],
    ["Redo", REDO],
    ["2D or 3D", "Alt+3"],
    ["Show or hide the row", "Shift+Alt+H"],
    ["Duplicate the row", "Shift+Alt+D"],
    ["New table", "Shift+Alt+T"],
    ["Copy as image", "Shift+Alt+C"],
    ["Shortcuts", mac ? "⌘/" : "Ctrl+/", "?"],
  ]],
];
export const Help = ({ onClose }: { onClose: () => void }) => (
  <Window title="Shortcuts for plotting" about="You type maths as you would write it: x^2, 1/x, sin x." onClose={onClose} className="sm:max-w-[760px]">
    <div className="grid items-start gap-x-6 gap-y-4 overflow-y-auto px-5 pb-5 outline-none sm:grid-cols-2" tabIndex={0}>
      {groups.map(([title, rows], i) => (
        <section key={title} className={i ? undefined : "sm:row-span-2"}>
          <h3 className="mb-1 text-[13px] font-semibold">{title}</h3>
          <dl className="rounded-[12px] border text-[13px]">
            {rows.map(([name, ...keys]) => (
              <div key={name} className="flex min-h-8 items-center justify-between gap-3 border-b px-2.5 py-1 last:border-b-0">
                <dt>{name}</dt>
                <dd className="flex flex-wrap justify-end gap-1">
                  {keys.map((key) => (
                    <kbd key={key} className="rounded-[5px] border bg-secondary px-1.5 font-sans text-[11.5px] leading-[1.6] whitespace-nowrap text-muted-foreground">
                      {keysOf(key)}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  </Window>
);
