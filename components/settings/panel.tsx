import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { RadioGroup } from "radix-ui";
import { Card } from "@/components/page";
import { Button } from "@/components/ui/button";

/** The card a section of the settings is on. */
export const Panel = ({ className, ...props }: ComponentProps<"section">) => (
  <Card className={cn("px-5 py-[18px] text-sm leading-[1.55] max-sm:p-4", className)} {...props} />
);
export const PanelButton = ({ className, ...props }: ComponentProps<typeof Button>) => (
  <Button
    variant="outline"
    className={cn(
      "h-[34px] gap-[7px] rounded-[9px] bg-secondary px-[13px] hover:not-disabled:border-muted-foreground hover:not-disabled:bg-accent [&_svg:not([class*='size-'])]:size-[15px]",
      className,
    )}
    {...props}
  />
);
/** One thing to set, on a card of several: what it is, what it does, and the choice. */
export const SettingRow = ({ id, label, about, children }: { /** For what names or describes the choice: `id` + "-label", `id` + "-about". */ id?: string; label: string; about?: ReactNode; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 px-[18px] py-4 max-sm:p-3.5">
    <div className="min-w-0 flex-[1_1_240px] max-sm:basis-[200px]">
      <p id={id && id + "-label"} className="text-sm font-[550]">
        {label}
      </p>
      {about && (
        <p id={id && id + "-about"} className="mt-0.5 text-[13px] text-pretty text-muted-foreground">
          {about}
        </p>
      )}
    </div>
    {children}
  </div>
);
/** A choice between a few things, all in sight. */
export const Segments = <T extends string>({ options, onValueChange, wide, className, ...props }: Omit<ComponentProps<typeof RadioGroup.Root>, "onValueChange"> & { options: readonly (readonly [T, string])[]; onValueChange: (value: T) => void; /** On a phone it takes the whole row. */ wide?: boolean }) => (
  <RadioGroup.Root className={cn("inline-flex gap-0.5 rounded-[10px] border bg-background p-[3px]", wide && "max-sm:flex max-sm:w-full", className)} onValueChange={(value) => onValueChange(value as T)} {...props}>
    {options.map(([value, label]) => (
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
export const Problem = ({ children }: { children: string }) => (
  <p className="mt-2.5 text-danger" role="alert">
    {children}
  </p>
);
