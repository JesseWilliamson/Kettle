import * as React from "react"
import { cn } from "cn"

const Textarea = ({ className, ...props }: React.ComponentProps<"textarea">) => (
  <textarea
    data-slot="textarea"
    className={cn(
      "block w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm placeholder:text-faint disabled:opacity-50",
      className
    )}
    {...props}
  />
)

export { Textarea }
