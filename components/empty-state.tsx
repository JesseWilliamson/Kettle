import type { ReactNode } from "react";

/** What a view says when it has nothing to show. */
export const EmptyState = ({
  icon,
  title,
  children,
  actions,
}: {
  icon?: ReactNode;
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="m-auto flex max-w-[460px] flex-col items-center px-6 py-12 text-center">
    {icon && <div className="mb-[18px] text-muted-foreground">{icon}</div>}
    <h2 className="mb-2 text-[19px] font-semibold tracking-[-0.01em]">{title}</h2>
    <p className="text-[14.5px] leading-[1.6] text-pretty text-muted-foreground">{children}</p>
    {actions && <div className="mt-[22px] flex flex-wrap justify-center gap-2">{actions}</div>}
  </div>
);
