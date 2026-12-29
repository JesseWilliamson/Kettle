"use client";

// The agents at work, at the bottom of the sidebar (lib/at-work). It takes no
// room while nothing is going on.
import { useEffect, useRef, type ReactNode } from "react";
import { Check, CircleAlert, Clock, RotateCw, Square, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { ViewLink } from "@/components/view-link";
import { putAway, sawChat, sawList, tryAgain, useAtWork, type VisibleRow } from "@/lib/at-work";
import { useRoute } from "@/lib/route";
import { sessionFor } from "@/lib/sessions";
import { useApp } from "@/lib/store";
import { level } from "@/lib/usage";

const marks: Record<VisibleRow["state"], ReactNode> = {
  working: <Spinner className="size-[13px] text-brand" />,
  waiting: <Clock className="size-3.5 text-sidebar-muted" aria-hidden="true" />,
  done: <Check className="size-[15px] text-ok" aria-hidden="true" />,
  failed: <CircleAlert className="size-[15px] text-danger" aria-hidden="true" />,
};

export function AtWork() {
  const rows = useAtWork((s) => s.rows);
  const unseen = useAtWork((s) => s.unseen);
  useEffect(() => {
    if (unseen) sawList();
  }, [unseen]);
  if (!rows.length) return null;
  return (
    <section aria-label="Activity" className="flex-none border-t border-sidebar-border">
      <ul className="max-h-[30dvh] overflow-y-auto px-2">
        {rows.map((row) => (
          <Agent key={row.key} row={row} />
        ))}
      </ul>
    </section>
  );
}

function Agent({ row }: { row: VisibleRow }) {
  const { agent, state, doing, on, why, chat, jobs, leaving } = row;
  const { closeDrawer } = useSidebar();
  // Starting again would only stop again.
  const full = useApp((s) => !!s.usage && level(s.usage) === "full");
  const again = state === "failed" && !!jobs && jobs.every((j) => j.kind !== "memory") && !full;
  // Who replies is enough to see while all goes well. What and where is still read out, and in the title.
  const brief = !!chat && state !== "failed";
  const item = useRef<HTMLLIElement>(null);
  // The keyboard's place moves on when the row it is in goes, and after the last one to what is beside the list.
  useEffect(() => {
    const li = item.current!;
    if (!leaving || !li.contains(document.activeElement)) return;
    const list = li.closest("section")!;
    const next = li.nextElementSibling ?? li.previousElementSibling ?? list.nextElementSibling ?? list.previousElementSibling;
    next?.querySelector<HTMLElement>("a, button")?.focus();
  }, [leaving]);
  return (
    <li
      ref={item}
      className={cn(
        "group/agent grid transition-[grid-template-rows,opacity] duration-200 ease-app starting:grid-rows-[0fr] starting:opacity-0",
        leaving ? "grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
      )}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="relative group-first/agent:mt-2 group-last/agent:mb-2">
          <ViewLink
            to={row.to}
            onClick={closeDrawer}
            title={`${agent}, ${doing}: ${on}`}
            className="flex gap-1.5 rounded-sm px-2 py-1 -outline-offset-2 group-hover/agent:bg-sidebar-accent max-desk:py-[10.5px]"
          >
            <span className="grid h-[19px] w-3.5 flex-none place-items-center">{marks[state]}</span>
            <span className="min-w-0 flex-1">
              <span className={cn("block", again ? "pr-[46px] max-desk:pr-[74px]" : (chat || state === "failed") && "pr-5 max-desk:pr-8")}>
                <span className="block truncate leading-[19px]">
                  {agent} <span className={brief ? "sr-only" : "text-xs text-sidebar-muted"}>{doing}</span>
                </span>{" "}
                <span className={brief ? "sr-only" : "block truncate text-xs text-sidebar-muted"}>{on}</span>
              </span>
              {!!why && <span className="mt-0.5 block text-xs text-pretty text-sidebar-muted">{why}</span>}
            </span>
          </ViewLink>
          <div className="absolute top-[1.5px] right-0 flex max-desk:top-0">
            {!!chat && state === "working" && (
              <Action
                label={"Stop the reply in " + on}
                title="Stop"
                className="opacity-0 group-focus-within/agent:opacity-100 group-hover/agent:opacity-100 [@media(hover:none)]:opacity-100"
                onClick={() => sessionFor(chat).stop()}
              >
                <Square className="size-3! fill-current" />
              </Action>
            )}
            {again && (
              <Action label={"Try again: " + on} title="Try again" onClick={() => void tryAgain(row)}>
                <RotateCw className="size-3.5!" />
              </Action>
            )}
            {state === "failed" && (
              <Action label={"Dismiss: " + on} title="Dismiss" onClick={() => putAway(row)}>
                <X className="size-3.5!" />
              </Action>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
const Action = ({ label, className, ...props }: { label: string; title: string; className?: string; onClick: () => void; children: ReactNode }) => (
  <Button
    variant="ghost"
    size="icon"
    aria-label={label}
    className={cn("size-6 rounded-sm text-sidebar-muted -outline-offset-2 hover:not-disabled:bg-sidebar-current hover:not-disabled:text-sidebar-current-foreground max-desk:size-10", className)}
    {...props}
  />
);

/** For the button that brings the sidebar back: something went wrong that nobody
    has seen, or work goes on outside the chat someone is in. */
export function useOutOfSight() {
  const route = useRoute();
  const open = route.view === "chat" ? route.chatId : undefined;
  return useAtWork(({ rows, unseen }) =>
    unseen && rows.some((r) => r.state === "failed")
      ? "failed"
      : rows.some((r) => (r.state === "working" || r.state === "waiting") && (!(r.chat ?? r.helps) || (r.chat ?? r.helps) !== open))
        ? "working"
        : undefined,
  );
}
/** A dot on that button, and its description. */
export const AtWorkDot = ({ id, state }: { id: string; state: "working" | "failed" }) => (
  <span id={id} className={cn("absolute top-1.5 right-1.5 size-2 rounded-full ring-2 ring-background", state === "failed" ? "bg-danger" : "bg-brand")}>
    <span className="sr-only">{state === "failed" ? "Something stopped before it was done" : "Work is going on"}</span>
  </span>
);
/** Reads out what stopped. Work that goes well isn't worth an interruption. */
export function AtWorkAnnouncer() {
  const route = useRoute();
  useEffect(() => {
    if (route.view === "chat" && route.chatId) sawChat(route.chatId);
  }, [route]);
  return (
    <span className="sr-only" aria-live="polite">
      {useAtWork((s) => s.said)}
    </span>
  );
}
