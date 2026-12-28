import type { ComponentProps } from "react";
import { cn } from "cn";
import { RadioGroup } from "radix-ui";

/** One of a few, side by side. On a phone it can take the whole `wide` row. */
export const Segments = <T extends string>({ choices, wide, onChange, ...props }: { choices: readonly (readonly [T, string])[]; wide?: boolean; onChange: (value: T) => void } & Omit<ComponentProps<typeof RadioGroup.Root>, "onChange">) => (
  <RadioGroup.Root className={cn("inline-flex gap-0.5 rounded-[10px] border bg-background p-[3px]", wide && "max-sm:flex max-sm:w-full")} onValueChange={(value) => onChange(value as T)} {...props}>
    {choices.map(([value, label]) => (
      <RadioGroup.Item
        key={value}
        value={value}
        className={cn(
          "rounded-[7px] px-[13px] py-1.5 text-[13px] font-[550] whitespace-nowrap text-muted-foreground hover:text-foreground data-[state=checked]:bg-raised data-[state=checked]:text-foreground data-[state=checked]:shadow-[0_1px_3px_rgb(0_0_0/0.12),0_0_0_1px_var(--border)] dark:data-[state=checked]:bg-secondary dark:data-[state=checked]:shadow-[0_1px_2px_rgb(0_0_0/0.2)]",
          wide && "max-sm:flex-1 max-sm:px-1 pointer-coarse:py-2.5",
        )}
      >
        {label}
      </RadioGroup.Item>
    ))}
  </RadioGroup.Root>
);
