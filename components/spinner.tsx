import { cn } from "cn";

export const Spinner = ({ label, className }: { label?: string; className?: string }) => (
  <span
    role={label ? "status" : undefined}
    aria-label={label}
    className={cn(
      "animate-spinner inline-block size-3.5 flex-none rounded-full border-2 border-current border-r-transparent align-[-2px] opacity-85",
      className,
    )}
  />
);
