// Interactive pages as the server keeps and checks them.
import type { PageState, Value } from "@/lib/schema/interactive";

export type Check = {
  /** Index into the page's facts. */
  fact: number;
  /** Values given to kit.set before reading. */
  set: PageState;
  /** Time to let an animation run, up to 3000 ms. */
  waitMs?: number;
  /** The key in the page's state to compare. */
  read: string;
  op: "<" | "<=" | "==" | ">=" | ">";
  value: Value;
  /** For == on numbers. */
  tolerance?: number;
};

export type Problem = {
  kind: "limits" | "ready" | "error" | "check" | "blank" | "overflow" | "crash" | "slow" | "review";
  message: string;
};
export type Shot = { width: number; theme: "dark" | "light"; at: "start" | "maximum"; png: Buffer };
export type Report = {
  ok: boolean;
  problems: Problem[];
  checks: { fact: number; pass: boolean; got?: Value }[];
  /** Kinds of control found, by key. */
  controls: Record<string, string>;
  ms: number;
};
/** A report with its pictures, which are never stored. */
export type Verified = Report & { shots: Shot[] };

/** One stored version of a page. */
export type Interactive = {
  id: string;
  version: number;
  chatId: string;
  kind: "page";
  title: string;
  goal: string;
  brief: string;
  summary: string;
  controls: string[];
  facts: string[];
  /** The page as written, for later changes. Never sent to a browser. */
  source: string;
  /** The page as shown: checked, guarded and sealed with its policy. */
  html: string;
  checks: Check[];
  report: Report;
  usd: number;
  createdAt: string;
};
