// Practice in words: why a piece is next, what its confidence rests on, when to
// come back.
import type { NextPiece } from "@/lib/schema/practice";
import type { Recall } from "@/lib/schema/knowledge";
import { ago, plural } from "@/lib/format";
import type { Why } from "./choose";
import { byDay } from "./days";
import { isShort } from "./evidence";
import type { Demand, FormId } from "./forms";

/** How demanding a question is, as it says above it. */
export const demandName: Record<Demand, string> = {
  recall: "From memory",
  explain: "Explain it",
  use: "A new case",
  tell: "Tell apart",
  combine: "Put together",
  solve: "A whole problem",
};
/** Why it is asked, beside that. It names nothing: a name could give the answer away. */
export const whyAsked: Record<Why, string> = {
  again: "missed earlier in this session",
  under: "something else rests on it",
  near: "goes with the one you chose",
  whole: "so far known from short questions only",
  missed: "missed last time",
  gap: "came up as missing",
  told: "explained to you, not asked yet",
  new: "not asked yet",
  fading: "asked a while ago",
  ahead: "ahead of time",
  chosen: "the one you chose",
};

/** Why it comes next, as a short line under its name. */
export function whyNext({ reason, asked }: Pick<NextPiece, "reason" | "asked">): string {
  const then = asked ? ago(asked) : "";
  switch (reason.why) {
    case "again":
      return "Missed a moment ago";
    case "under":
      return `“${reason.for}” rests on it`;
    case "near":
      return `Goes with “${reason.for}”`;
    case "whole":
      return "Known from short questions only, so now in full";
    case "missed":
      return "Missed " + then;
    case "gap":
      return "Came up as missing";
    case "told":
      return "Explained to you, not asked yet";
    case "new":
      return "Not asked yet";
    case "fading":
      return "Last asked " + then;
    case "ahead":
      return then ? "Last asked " + then : "Not asked yet";
    case "chosen":
      return "The one you chose";
  }
}

const rests: Partial<Record<FormId, string>> = {
  explain: "explained in your own words",
  draw: "drawn from memory",
  use: "used in a new case",
  solve: "solved in full",
};
/** What a piece's confidence rests on, when that is practice. */
export const restsOn = ({ basis }: Pick<Recall, "basis">) => (!basis ? undefined : isShort(basis) ? "from short questions only" : rests[basis]);

const weekday = new Intl.DateTimeFormat("en", { weekday: "long", timeZone: "UTC" });
const date = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", timeZone: "UTC" });
/** "now", "tomorrow", "on Thursday", "on 14 January". */
export function onDay({ date: day, away }: { date: string; away: number }) {
  if (away <= 0) return "today";
  if (away === 1) return "tomorrow";
  const at = new Date(day + "T00:00Z");
  return "on " + (away < 7 ? weekday : date).format(at);
}
/** When to come back: "4 pieces are ready again tomorrow." */
export function comeBack(due: number[], now = Date.now()) {
  const days = byDay(due.map((m) => m * 60_000), { now });
  const next = days.find((d) => d.away > 0);
  return next && `${plural(next.count, "piece")} will be ready ${onDay(next)}.`;
}
