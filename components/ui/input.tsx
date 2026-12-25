import * as React from "react"
import { cn } from "cn"

const Input = ({ className, ...props }: React.ComponentProps<"input">) => (
  <input
    data-slot="input"
    className={cn(
      "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm placeholder:text-faint disabled:opacity-50",
      className
    )}
    {...props}
  />
)

export { Input }
