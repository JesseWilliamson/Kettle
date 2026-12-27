import { cn } from "cn";

/** "p. 12", which leads there in the note that is open; from elsewhere its address does the same. */
export const PageLink = ({ page, className }: { page: number; className?: string }) => (
  <a
    href={"#page-" + page}
    aria-label={"Page " + page}
    className={cn("flex-none text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums underline decoration-border underline-offset-2 hover:text-foreground", className)}
    onClick={(e) => {
      if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      history.replaceState(null, "", "#page-" + page);
      document.getElementById("page-" + page)?.scrollIntoView({ block: "start" });
    }}
  >
    p. {page}
  </a>
);
