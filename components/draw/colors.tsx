"use client";

// The colours to choose from: a few at hand and all of them, in five shades,
// behind the last one, which shows the colour in use.
import { useEffect, useRef, type KeyboardEvent } from "react";
import { cn } from "cn";
import { known, paint, parts, SHADES, SURFACE, TRANSPARENT, type Shade } from "@/lib/draw/palette";
import { Act, Pop, Section } from "./parts";

const names: Record<string, string> = {
  [TRANSPARENT]: "Transparent", [SURFACE]: "Paper", $ink: "Ink", $accent: "Accent", $brown: "Brown",
  $red: "Red", $pink: "Pink", $grape: "Grape", $purple: "Purple", $blue: "Blue",
  $cyan: "Cyan", $teal: "Teal", $green: "Green", $yellow: "Yellow", $orange: "Orange",
};
const shades: Record<Shade, string> = { "-faint": "Faint", "-soft": "Soft", "-half": "Half", "-strong": "Strong", "": "Full" };
const KEYS = "qwertasdfgzxcvb";

const picks = {
  stroke: ["$ink", "$accent", "$red", "$green", "$orange"],
  background: [TRANSPARENT, "$accent-soft", "$red-soft", "$green-soft", "$orange-soft"],
};
const title = { stroke: "Colour", background: "Background" };
export type Kind = keyof typeof picks;

const plain = (color: string) => color === TRANSPARENT || color === SURFACE;
const nameOf = (color: string) => {
  const [hue, shade] = parts(color);
  return names[hue] + (shade && !plain(color) ? `, ${shades[shade].toLowerCase()}` : "");
};

/** A colour, or how nothing looks. Two colours at once are shown as none. */
export const Swatch = ({ color, line, className }: { color: string | undefined; line?: boolean; className?: string }) => (
  <span
    aria-hidden="true"
    className={cn(
      "pointer-events-none grid size-[20px] place-items-center rounded-[5px] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--foreground)_18%,transparent)]",
      (!color || color === TRANSPARENT) &&
        "bg-[linear-gradient(to_top_right,transparent_46%,var(--danger)_46%,var(--danger)_54%,transparent_54%)]",
      !color && "bg-none",
      className,
    )}
    style={!color || color === TRANSPARENT ? undefined : line ? { boxShadow: `inset 0 0 0 3.5px ${paint(color)}` } : { background: paint(color) }}
  >
    {!color && <span className="h-px w-2 bg-current" />}
  </span>
);

const chip = "size-7 pointer-coarse:size-11 aria-pressed:bg-transparent! aria-pressed:shadow-[inset_0_0_0_1.5px_var(--brand)]";

export type ColorsProps = { kind: Kind; value: string | undefined; onChoose: (color: string) => void };

/** Every colour, for a popover. */
function All({ kind, value, onChoose }: ColorsProps) {
  const [hue, shade] = parts(value ?? "");
  const hues = Object.keys(names).filter((n) => kind === "background" || n !== TRANSPARENT);
  const none = !value || plain(value);
  // Another colour keeps the shade; from none, a background starts soft, as its lines stay legible on that.
  const of = (name: string) => (plain(name) ? name : name + (none ? (kind === "background" ? "-soft" : "") : shade));
  // A colour chosen by its letter has the focus too.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (root.current?.contains(document.activeElement)) on?.focus();
  }, [hue]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const to = Object.keys(names)[KEYS.indexOf(e.key.toLowerCase())];
    const step = Object.keys(SHADES)[Number(e.key) - 1];
    if (to && hues.includes(to)) onChoose(of(to));
    else if (step !== undefined && !none) onChoose(hue + step);
  };
  return (
    <div ref={root} className="flex flex-col gap-3" onKeyDown={onKeyDown}>
      <Section label={kind === "stroke" ? "Colours" : "Backgrounds"} className="grid grid-cols-5 gap-1">
        {Object.keys(names).map((name, i) =>
          hues.includes(name) ? (
            <Act
              key={name}
              name={names[name]}
              hint={KEYS[i].toUpperCase()}
              autoFocus={hue === name}
              aria-pressed={hue === name}
              className={cn(chip, "size-8")}
              onClick={() => onChoose(of(name))}
            >
              <Swatch color={of(name)} className="size-6 pointer-coarse:size-8" />
            </Act>
          ) : (
            <span key={name} />
          ),
        )}
      </Section>
      <Section label="Shades" className="grid grid-cols-5 gap-1">
        {(Object.keys(SHADES) as Shade[]).map((s, i) => (
          <Act
            key={s}
            name={shades[s]}
            hint={String(i + 1)}
            disabled={none}
            aria-pressed={!none && shade === s}
            className={cn(chip, "size-8")}
            onClick={() => onChoose(hue + s)}
          >
            <Swatch color={none ? "$ink" + s : hue + s} className="size-6 pointer-coarse:size-8" />
          </Act>
        ))}
      </Section>
    </div>
  );
}

/** The button that shows the colour and opens all of them. */
export const ColorPop = ({ className, ...props }: ColorsProps & { className?: string }) => {
  const { kind, value } = props;
  return (
    <Pop
      id={kind}
      className={className}
      name={`${title[kind]}: ${value && (plain(value) || known(value)) ? nameOf(value) : "several"}`}
      icon={<Swatch color={value} line={kind === "stroke"} className={kind === "stroke" ? "rounded-full" : undefined} />}
    >
      <All {...props} />
    </Pop>
  );
};

/** With the usual ones beside it. */
export const Colors = (props: ColorsProps) => (
  <Section label={title[props.kind]} className="flex-nowrap items-center">
    {picks[props.kind].map((color) => (
      <Act key={color} name={nameOf(color)} aria-pressed={props.value === color} className={chip} onClick={() => props.onChoose(color)}>
        <Swatch color={color} />
      </Act>
    ))}
    <i className="mx-1 h-[15px] w-px flex-none bg-border" />
    <ColorPop className="size-7" {...props} />
  </Section>
);
