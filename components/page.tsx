import type { ComponentProps, ReactNode } from "react";
import { cn } from "cn";
import { ViewHeader } from "@/components/shell/view-header";

/** A view that scrolls as one readable column: Sources and Settings. */
export const Page = ({
  title,
  intro,
  className,
  children,
}: {
  title: string;
  intro?: ReactNode;
  className?: string;
  children: ReactNode;
}) => (
  <section
    // The bar above is only as tall as the buttons it may hold.
    className="flex min-h-0 flex-col [&>header:not(:has(button:not([data-voice-indicator]_*)))]:h-5"
    aria-labelledby="page-title"
  >
    <ViewHeader />
    <div className="min-h-0 flex-1 overflow-y-auto px-7 pt-3 pb-[72px] [scrollbar-gutter:stable] *:mx-auto *:max-w-[880px] max-desk:px-5 max-desk:pt-1 max-desk:pb-14 max-sm:px-4 max-sm:pt-0.5 max-sm:pb-12">
      <header className={cn("mb-[22px]", className)}>
        <h1 id="page-title" className="mb-1.5 text-[26px] font-[650] tracking-[-0.02em] max-sm:text-[23px]">
          {title}
        </h1>
        {intro}
      </header>
      {children}
    </div>
  </section>
);
export const Card = ({ className, ...props }: ComponentProps<"section">) => (
  <section className={cn("rounded-xl border bg-card", className)} {...props} />
);
