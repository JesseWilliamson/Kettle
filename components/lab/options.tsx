import { useId, type CSSProperties } from "react";
import { Undo2 } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { toast } from "@/components/toaster";
import { failure } from "@/lib/api";
import { GROUPS, optionsOf, type Group, type Option } from "@/lib/figures/style";
import { change, keepStyle, undoAll, useLab } from "@/lib/lab";
import { Segments } from "./segments";
import "@/components/questions/question-card.css";

type Values = Record<string, unknown>;
const written = (v: number) => String(Number(v.toFixed(2))).replace("-", "−");

export function Options({ groups }: { groups: Group[] }) {
  const style = useLab((s) => s.style);
  const kept = useLab((s) => s.kept);
  return (
    <div className="grid gap-6 px-5 py-4">
      {GROUPS.filter((g) => groups.includes(g.id)).map(({ id, label, about }) => (
        <section key={id} aria-label={label}>
          <h2 className="text-[13px] font-[600]">{label}</h2>
          <p className="mb-2 text-[12px] text-muted-foreground">{about}</p>
          {optionsOf(id).map(([name, option]) => (
            <Row key={name} option={option} value={(style[id] as Values)[name]} was={(kept[id] as Values)[name]} onChange={(value) => change(id, name, value)} />
          ))}
        </section>
      ))}
    </div>
  );
}

/** The app's own, with a smaller thumb. */
const slider =
  "confidence h-7 w-full cursor-pointer [--fill:calc(7px+(100%-14px)*var(--value))]! [&::-moz-range-thumb]:size-3.5! [&::-webkit-slider-runnable-track]:h-1! [&::-webkit-slider-thumb]:mt-[-5px]! [&::-webkit-slider-thumb]:size-3.5!";
function Row({ option, value, was, onChange }: { option: Option; value: unknown; was: unknown; onChange: (value: unknown) => void }) {
  const id = useId();
  const changed = value !== was;
  // The button isn't in the label, whose words are the slider's name.
  const name = (
    <div className={cn("flex min-w-0 items-center gap-1.5 py-1 leading-[1.3]", changed ? "font-[550]" : "text-muted-foreground")}>
      <label htmlFor={option.kind === "choice" ? undefined : id} title={option.about}>
        {option.label}
      </label>
      {changed && (
        <button type="button" className="grid size-5 flex-none place-items-center rounded text-brand-ink hover:bg-accent" aria-label={"Undo " + option.label} title="Undo" onClick={() => onChange(was)}>
          <Undo2 className="size-3.5" />
        </button>
      )}
    </div>
  );
  if (option.kind === "choice")
    return (
      <div className="py-1 text-[13px]">
        {name}
        <Segments wide label={option.label} value={String(value)} choices={option.choices} onChange={onChange} />
      </div>
    );
  return (
    <div className="grid min-h-8 grid-cols-[minmax(0,1fr)_104px_54px] items-center gap-x-3 text-[13px]">
      {name}
      {option.kind === "switch" ? (
        <Switch id={id} className="col-span-2 justify-self-end data-[state=checked]:bg-brand [&>span]:bg-white!" checked={value === true} onCheckedChange={onChange} />
      ) : (
        <>
          <input
            id={id}
            type="range"
            className={slider}
            style={{ "--value": (Number(value) - option.min) / (option.max - option.min) } as CSSProperties}
            min={option.min}
            max={option.max}
            step={option.step}
            value={Number(value)}
            onChange={(e) => onChange(Number(e.target.value))}
            onDoubleClick={() => onChange(was)}
          />
          <output htmlFor={id} className="text-right text-[12.5px] tabular-nums">
            {written(Number(value))}
            {option.unit && <span className="ml-0.5 text-faint">{option.unit}</span>}
          </output>
        </>
      )}
    </div>
  );
}

/** What is being tried, and the way to have the app draw like this. */
export function Trying() {
  const style = useLab((s) => s.style);
  const kept = useLab((s) => s.kept);
  const n = GROUPS.reduce((sum, { id }) => sum + optionsOf(id).filter(([name]) => (style[id] as Values)[name] !== (kept[id] as Values)[name]).length, 0);
  if (!n) return null;
  return (
    <footer className="flex items-center gap-2 border-t bg-raised px-5 py-3 text-[13px]">
      <span className="flex-1">{n === 1 ? "1 change" : `${n} changes`} only seen here</span>
      <Button variant="ghost" size="sm" onClick={undoAll}>
        Undo
      </Button>
      <Button
        size="sm"
        title="Writes lib/figures/style.json"
        onClick={() =>
          keepStyle().then(
            () => toast("Kept. The teacher’s drawings look like this from now on."),
            (e) => toast(failure(e), { tone: "error" }),
          )
        }
      >
        Keep for the app
      </Button>
    </footer>
  );
}
