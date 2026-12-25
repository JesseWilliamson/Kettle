import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { Card } from "@/components/page";
import { accents, setAppearance, useAppearance, type Theme } from "@/lib/appearance";

const themes: [Theme, string][] = [
  ["dark", "Dark"],
  ["light", "Light"],
  ["system", "Match system"],
];
const row = "flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-[18px] py-4 max-sm:p-3.5";

export function Appearance() {
  const { theme, accent } = useAppearance();
  return (
    <Card className="divide-y">
      <div className={row}>
        <span id="theme-label" className="text-sm font-[550]">
          Theme
        </span>
        <RadioGroup.Root
          className="inline-flex gap-0.5 rounded-[10px] border bg-background p-[3px]"
          aria-labelledby="theme-label"
          value={theme}
          onValueChange={(value) => setAppearance({ theme: value as Theme })}
        >
          {themes.map(([value, label]) => (
            <RadioGroup.Item
              key={value}
              value={value}
              className="rounded-[7px] px-[13px] py-1.5 text-[13px] font-[550] whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=checked]:bg-raised data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_3px_rgb(0_0_0/0.12),0_0_0_1px_var(--border)] dark:data-[state=checked]:bg-secondary dark:data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/0.2)]"
            >
              {label}
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      </div>
      <div className={row}>
        <span id="accent-label" className="text-sm font-[550]">
          Accent colour
        </span>
        <RadioGroup.Root
          className="flex flex-wrap gap-2.5"
          aria-labelledby="accent-label"
          value={accent.toLowerCase()}
          onValueChange={(accent) => setAppearance({ accent })}
        >
          {accents.map(([name, color]) => (
            <RadioGroup.Item
              key={color}
              value={color}
              title={name}
              aria-label={name}
              style={{ "--swatch": color } as CSSProperties}
              className="grid size-7 place-items-center rounded-full bg-(--swatch) text-[#111] data-[state=checked]:shadow-[0_0_0_2px_var(--raised),0_0_0_4px_var(--swatch)]"
            >
              <RadioGroup.Indicator>
                <Check className="size-[15px] stroke-3" />
              </RadioGroup.Indicator>
            </RadioGroup.Item>
          ))}
        </RadioGroup.Root>
      </div>
    </Card>
  );
}
