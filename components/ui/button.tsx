import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-transparent text-[13.5px] font-[550] whitespace-nowrap transition-[background-color,border-color,color,opacity] duration-120 disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /** The main action of a view. */
        default:
          "bg-primary text-primary-foreground hover:not-disabled:bg-[color-mix(in_srgb,var(--primary)_86%,var(--background))]",
        outline: "border-input bg-raised text-foreground hover:not-disabled:bg-secondary",
        destructive:
          "bg-destructive text-white hover:not-disabled:bg-[color-mix(in_srgb,var(--destructive)_86%,black)]",
        "ghost-destructive":
          "text-danger hover:not-disabled:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]",
        /** Icons in headers and rows. */
        ghost: "text-muted-foreground hover:not-disabled:bg-accent hover:not-disabled:text-foreground disabled:opacity-100",
        /** Small actions under a message. */
        chip: "rounded-full border-input text-foreground hover:bg-accent",
        link: "text-brand-ink hover:underline",
      },
      size: {
        default: "h-9 px-3.5",
        sm: "h-[30px] rounded-md px-2.5 text-[12.5px] [&_svg:not([class*='size-'])]:size-3.5",
        chip: "h-7 gap-1.5 px-[11px] text-[12.5px] [&_svg:not([class*='size-'])]:size-3.5",
        icon: "size-[34px] rounded-md border-0 max-sm:size-[38px] [&_svg:not([class*='size-'])]:size-[17px]",
        text: "h-auto gap-[5px] rounded-none border-0 text-sm [&_svg:not([class*='size-'])]:size-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
  }) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
