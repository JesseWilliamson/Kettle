// What the teacher was last told of something that stays on the person's screen
// (the calculator, the whiteboard), so that it is told again only what is new.
import type { StoredMessage } from "./chats";
import { quote } from "./teacher";

/** How far back it is still taken to be known. */
export const KNOWN = 20;
/** "changed": the teacher has changed it since. */
export function lastSaid(messages: readonly StoredMessage[], { tag, empty, changed, attached }: { tag: string; empty: string; changed: (m: StoredMessage) => boolean; attached?: (m: StoredMessage) => string | undefined }): { text: string } | "changed" | undefined {
  for (const m of messages.slice(-KNOWN).reverse()) {
    if (changed(m)) return "changed";
    const sent = attached?.(m);
    if (sent) return { text: quote(tag, sent) };
    const at = m.context?.lastIndexOf(`<${tag}>`) ?? -1;
    if (at >= 0) return { text: m.context!.slice(at, m.context!.indexOf(`</${tag}>`, at) + tag.length + 3) };
    if (m.context?.includes(empty)) return;
  }
}

/** What was wrong with the fields of a call, one line each. */
export const issuesOf = (issues: readonly { path: PropertyKey[]; message: string }[]) =>
  issues.map(({ path: [first, step, ...rest], message }) => (first === "steps" && typeof step === "number" ? `Step ${step + 1}${rest.length ? ", " + rest.join(".") : ""}: ${message}` : `${[first, step].filter((p) => p !== undefined).join(".")}: ${message}`));
/** Some models fill what they leave out with nothing. */
export const given =
  (...keep: string[]) =>
  (v: unknown): unknown =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && (x !== "" || keep.includes(k)) && !(Array.isArray(x) && !x.length))) : v;
/** All of the steps work, or none is done. */
export const refusalOn = (where: string, list: string[]) => `Nothing was changed on the ${where}. Fix this and send all the steps again:\n- ` + list.slice(0, 12).join("\n- ");
