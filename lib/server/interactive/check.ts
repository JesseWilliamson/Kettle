// Validates what the models and the browser send. Messages of Invalid go back
// to whoever sent it.
import { cleanState, plainText } from "@/lib/interactive/dress";
import { Invalid } from "../errors";
import { REASONS, type PageState, type Reason, type UsedInteractive, type Value, type Vote } from "@/lib/schema/interactive";
import type { Check } from "./types";

export const LIMITS = Object.freeze({ title: 80, goal: 500, brief: 4000, fact: 300, facts: 5, summary: 1200, control: 120, controls: 12, checks: 12, used: 5, state: 4096 });
const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
const OPS = new Set(["<", "<=", "==", ">=", ">"]);

export const isInteractiveId = (id: unknown): id is string => typeof id === "string" && /^i_[0-9A-Za-z]{12}$/.test(id);
const isVersion = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) < 10000;
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function text(value: unknown, name: string, max: number) {
  if (typeof value !== "string" || !value.trim()) throw new Invalid(`${name} needs some text.`);
  const clean = value.toWellFormed().replace(/(?![\n\t])\p{Cc}/gu, "").trim();
  if (clean.length > max) throw new Invalid(`${name} has ${clean.length} characters; keep it to ${max}.`);
  return clean;
}
function list(value: unknown, name: string, min: number, max: number) {
  if (!Array.isArray(value) || value.length < min || value.length > max) throw new Invalid(`${name} must be a list of ${min} to ${max}.`);
  return value as unknown[];
}

export type Request = { title: string; goal: string; brief: string; facts: string[]; base?: string };
export function checkRequest(input: Record<string, unknown>): Request {
  if (input.base !== undefined && input.base !== "" && !isInteractiveId(input.base)) throw new Invalid("base must be the id of a page in this chat.");
  return {
    title: text(input.title, "title", LIMITS.title).replace(/\s+/g, " "),
    goal: text(input.goal, "goal", LIMITS.goal),
    brief: text(input.brief, "brief", LIMITS.brief),
    facts: list(input.facts, "facts", 1, LIMITS.facts).map((f, i) => text(f, `Fact ${i + 1}`, LIMITS.fact)),
    ...(input.base ? { base: input.base as string } : {}),
  };
}

function setting(value: unknown, where: string): Value {
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value)) || (typeof value === "string" && value.length <= 200)) return value;
  throw new Invalid(`${where} must be a number, short text, or true or false.`);
}
export function checkCheck(value: unknown, facts: number, where = "A check"): Check {
  if (!isObject(value)) throw new Invalid(`${where} must be an object.`);
  const { fact, set, waitMs, read, op, value: wanted, tolerance } = value;
  if (!Number.isInteger(fact) || (fact as number) < 0 || (fact as number) >= facts) throw new Invalid(`${where}: fact must be an index from 0 to ${facts - 1}.`);
  if (!isObject(set) || Object.keys(set).length > 20) throw new Invalid(`${where}: set must be an object of control values.`);
  const values: PageState = {};
  for (const [key, v] of Object.entries(set)) {
    if (!KEY.test(key)) throw new Invalid(`${where}: ${JSON.stringify(key).slice(0, 60)} isn't a control's key.`);
    values[key] = setting(v, `${where}: set.${key}`);
  }
  if (typeof read !== "string" || !KEY.test(read)) throw new Invalid(`${where}: read must be a key in the page's state.`);
  if (!OPS.has(op as string)) throw new Invalid(`${where}: op must be <, <=, ==, >= or >.`);
  const target = setting(wanted, `${where}: value`);
  if (op !== "==" && typeof target !== "number") throw new Invalid(`${where}: ${op} compares numbers.`);
  if (waitMs !== undefined && !(typeof waitMs === "number" && waitMs >= 0 && waitMs <= 3000)) throw new Invalid(`${where}: waitMs must be 0 to 3000.`);
  if (tolerance !== undefined && !(typeof tolerance === "number" && tolerance >= 0 && Number.isFinite(tolerance))) throw new Invalid(`${where}: tolerance must be a positive number.`);
  // A check of a control it just set would always pass.
  if (read in values) throw new Invalid(`${where} reads ${read}, which it sets itself. Read a value the page computes.`);
  return { fact: fact as number, set: values, ...(waitMs ? { waitMs: waitMs as number } : {}), read, op: op as Check["op"], value: target, ...(tolerance ? { tolerance: tolerance as number } : {}) };
}
function covered(checks: Check[], facts: number) {
  for (let i = 0; i < facts; i++) if (!checks.some((c) => c.fact === i)) throw new Invalid(`Fact ${i} has no check.`);
  return checks;
}

export type Draft = { html: string; summary: string; controls: string[]; checks: Check[] };
/** Checks within the limit. One for each fact goes before a second for any. */
function fewer(value: unknown): unknown {
  if (!Array.isArray(value) || value.length <= LIMITS.checks) return value;
  const first = new Set(value.filter((c, i) => value.findIndex((d) => d?.fact === c?.fact) === i));
  return [...first, ...value.filter((c) => !first.has(c))].slice(0, LIMITS.checks);
}
/** A list that came as the text of one. */
function unwrapped(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}
/** The builder's submit_page call. `kept` is the page of a call refused for its
    other fields, so that it needn't be written out again. */
export function checkDraft(input: unknown, facts: number, kept = ""): Draft {
  if (!isObject(input)) throw new Invalid("Send the tool's fields as an object.");
  const html = typeof input.html === "string" && input.html.trim() ? input.html : kept;
  if (!html) throw new Invalid("html must be the complete page.");
  return {
    html,
    summary: text(input.summary, "summary", LIMITS.summary),
    controls: list(unwrapped(input.controls), "controls", 0, LIMITS.controls).map((c, i) => text(c, `Control ${i + 1}`, LIMITS.control)),
    checks: covered(list(fewer(unwrapped(input.checks)), "checks", 1, LIMITS.checks).map((c, i) => checkCheck(c, facts, `Check ${i}`)), facts),
  };
}

export type CheckChange = { index: number; before: Check; after: Check; why: string };
/** The builder's fix_page call: the page with its edits made. */
export function applyFix(input: unknown, draft: Draft, facts: number): { draft: Draft; changes: CheckChange[] } {
  if (!isObject(input)) throw new Invalid("Send the tool's fields as an object.");
  let { html } = draft;
  list(input.edits, "edits", 0, 60).forEach((edit, i) => {
    if (!isObject(edit) || typeof edit.find !== "string" || !edit.find || typeof edit.replace !== "string") throw new Invalid(`Edit ${i} needs find and replace.`);
    const at = html.indexOf(edit.find);
    if (at < 0) throw new Invalid(`Edit ${i}: that text isn't in the page. Copy it exactly.`);
    if (html.indexOf(edit.find, at + 1) >= 0) throw new Invalid(`Edit ${i}: that text is in the page more than once. Include more around it.`);
    html = html.slice(0, at) + edit.replace + html.slice(at + edit.find.length);
  });
  const checks = [...draft.checks];
  const changes = list(input.check_changes ?? [], "check_changes", 0, LIMITS.checks).map((change, i) => {
    const where = `Check change ${i}`;
    if (!isObject(change)) throw new Invalid(`${where} must be an object.`);
    const index = change.index as number;
    const before = checks[index];
    if (!Number.isInteger(index) || !before) throw new Invalid(`${where}: there is no check ${index}.`);
    const why = text(change.misstates, `${where}: misstates`, 500);
    const after = checkCheck(change.check, facts, where);
    if (after.fact !== before.fact) throw new Invalid(`${where} must stay about fact ${before.fact}.`);
    checks[index] = after;
    return { index, before, after, why };
  });
  if (html === draft.html && !changes.length) throw new Invalid("That changes nothing.");
  const summary = input.summary === undefined ? draft.summary : text(input.summary, "summary", LIMITS.summary);
  return { draft: { ...draft, html, summary, checks: covered(checks, facts) }, changes };
}

// --- from the browser ----------------------------------------------------
export function checkRef(input: unknown, ids = /^i_[0-9A-Za-z]{12}$/): { id: string; version: number } {
  if (!isObject(input) || typeof input.id !== "string" || !ids.test(input.id) || !isVersion(input.version)) throw new Invalid("Send the page's id and version.");
  return { id: input.id, version: input.version };
}
export function checkState(value: unknown): PageState {
  if (!isObject(value) || JSON.stringify(value).length > LIMITS.state) throw new Invalid("A page's state must be a small object.");
  return cleanState(value);
}
export function checkFeedback(input: Record<string, unknown>): { vote: Vote; reason?: Reason } {
  const { vote, reason } = input;
  if (vote !== 1 && vote !== -1 && vote !== 0) throw new Invalid("vote must be 1, -1 or 0.");
  if (reason === undefined || reason === null) return { vote };
  if (vote !== -1 || !REASONS.includes(reason as Reason)) throw new Invalid("reason must be one of: " + REASONS.join(", ") + ".");
  return { vote, reason: reason as Reason };
}
/** The `interactives` field of a chat turn: the pages in it, or the diagrams (`d_`). */
export function checkUsed(value: unknown, kind: "i_" | "d_" = "i_"): UsedInteractive[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > LIMITS.used) throw new Invalid(`Send at most ${LIMITS.used} pages' states.`);
  const used = value.map((v) => ({ ...checkRef(v, /^[id]_[0-9A-Za-z]{12}$/), v })).filter(({ id }) => id.startsWith(kind)).map(({ id, version, v }) => ({
    id,
    version,
    state: checkState(v.state),
    ...(typeof v.error === "string" && v.error ? { error: plainText(v.error, 200) } : {}),
  }));
  return [...new Map(used.map((u) => [u.id + "@" + u.version, u])).values()];
}
