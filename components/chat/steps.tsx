"use client";

import { useState } from "react";
import { cn } from "cn";
import { ChartSpline, ChevronDown, CircleDot, CirclePlus, FileText, Globe, History, Library, Paperclip, PenLine, Search, Waypoints, Wrench, type LucideIcon } from "lucide-react";
import type { Step } from "@/lib/schema/chat";

// How a tool shows in a reply. A tool that isn't listed gets a wrench.
const icons: Record<string, LucideIcon> = {
  search_graph: Search,
  get_proposition: CircleDot,
  list_fading: History,
  list_sources: Library,
  read_source: FileText,
  start_pathway: Waypoints,
  update_pathway: Waypoints,
  add_proposition: CirclePlus,
  look_up: Globe,
  use_calculator: ChartSpline,
  use_whiteboard: PenLine,
  open_attachment: Paperclip,
};
const stepIcon = (tool: string) => icons[tool] ?? Wrench;

/** Words that catch the light while a reply is on its way. */
export const shimmer =
  "animate-shimmer bg-[linear-gradient(90deg,var(--muted-foreground)_30%,var(--foreground)_50%,var(--muted-foreground)_70%)] bg-size-[300%_100%] bg-clip-text text-transparent";

/** "Searched your graph and read 2 sources" */
export function summarise(steps: Step[]) {
  const count = (tool: string) => steps.filter((s) => s.tool === tool).length;
  const phrases: string[] = [];
  if (count("search_graph")) phrases.push("searched your graph" + (count("search_graph") > 1 ? " " + count("search_graph") + " times" : ""));
  if (count("get_proposition"))
    phrases.push("looked at " + count("get_proposition") + (count("get_proposition") === 1 ? " proposition" : " propositions"));
  if (count("list_fading")) phrases.push("looked for what to review");
  if (count("list_sources")) phrases.push("listed your sources");
  const read = new Set(steps.filter((s) => s.tool === "read_source").map((s) => s.detail || s.label)).size;
  if (read) phrases.push("read " + (read === 1 ? "a source" : read + " sources"));
  if (count("open_attachment")) phrases.push("looked at what you attached");
  if (count("look_up")) phrases.push((steps.some((s) => s.tool === "look_up" && !s.label.startsWith("Couldn")) ? "searched" : "couldn’t search") + " the web");
  for (const [tool, name] of [["use_whiteboard", "whiteboard"], ["use_calculator", "calculator"]] as const)
    if (count(tool)) phrases.push(`${steps.some((s) => s.tool === tool && s.label.startsWith("Used")) ? "used" : "tried"} the ${name}`);
  if (count("start_pathway")) phrases.push("mapped out the topic");
  else if (count("update_pathway")) phrases.push("updated the map");
  if (count("add_proposition"))
    phrases.push((steps.some((s) => s.tool === "add_proposition" && s.detail) ? "added to" : "looked through") + " your graph");
  const other = steps.length - Object.keys(icons).reduce((n, t) => n + count(t), 0);
  if (other) phrases.push("used " + other + (other === 1 ? " tool" : " tools"));
  const text = phrases.length > 1 ? phrases.slice(0, -1).join(", ") + " and " + phrases.at(-1) : phrases[0] || "";
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What is being looked up on the web, while it is. */
export const LookingUp = ({ question }: { question: string }) => (
  <p className="flex items-start gap-[7px] text-[13px] leading-5 text-muted-foreground" role="status">
    <Globe className="mt-0.5 size-[15px] flex-none text-brand" aria-hidden="true" />
    <span className={cn("line-clamp-3 min-w-0 wrap-anywhere", shimmer)}>Looking it up · {question}</span>
  </p>
);

/** The tools a reply used: one line while it is prepared, a list when opened. */
export function Steps({ steps, live }: { steps: Step[]; live: boolean }) {
  const [open, setOpen] = useState(false);
  const last = steps.at(-1)!;
  const LastIcon = stepIcon(last.tool);
  return (
    <div>
      <button
        className="group -ml-1.5 inline-flex max-w-full items-center gap-[7px] rounded-md py-[3px] pr-2 pl-1.5 text-left text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <LastIcon className="size-[15px] text-brand" />
        <span className={cn("truncate", live && shimmer)}>
          {live ? (
            <>
              {last.label}
              {last.detail && <em className={cn("not-italic", !live && "text-faint")}> · {last.detail}</em>}…
            </>
          ) : (
            summarise(steps)
          )}
        </span>
        <ChevronDown className="size-3.5 transition-transform duration-[160ms] group-aria-expanded:rotate-180" />
      </button>
      {open && (
        <ol className="mt-1.5 mb-1 ml-0.5 grid animate-in gap-1.5 border-l border-input py-0.5 pl-3.5 duration-200 fade-in-0">
          {steps.map((s, i) => {
            const Icon = stepIcon(s.tool);
            return (
              <li key={i} className="flex min-w-0 gap-2 text-[13px] text-muted-foreground">
                <Icon className="mt-0.5 size-3.5 text-faint" />
                <span className="min-w-0 wrap-anywhere">
                  <strong className="font-[550] text-foreground">{s.label}</strong>
                  {s.detail && <span> {s.detail}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
