import { RadioGroup } from "radix-ui";
import { cn } from "cn";

/** A choice of a few, side by side. */
export const Segments = <T extends string>({ label, value, choices, wide, onChange }: { label: string; value: T; choices: Partial<Record<T, string>>; wide?: boolean; onChange: (value: T) => void }) => (
  <RadioGroup.Root className={cn("inline-flex gap-0.5 rounded-lg border bg-background p-0.5", wide && "flex w-full")} aria-label={label} value={value} onValueChange={(v) => onChange(v as T)}>
    {(Object.entries(choices) as [T, string][]).map(([id, name]) => (
      <RadioGroup.Item
        key={id}
        value={id}
        className={cn(
          "h-[26px] rounded-md px-2.5 text-[12.5px] font-[550] whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=checked]:bg-secondary data-[state=checked]:text-foreground",
          wide && "flex-1 px-1",
        )}
      >
        {name}
      </RadioGroup.Item>
    ))}
  </RadioGroup.Root>
);
