import type { PageState } from "@/lib/schema/interactive";

const START = 'data-theme="dark"';
/** Puts the app's theme and accent on a sealed page. The policy covers its
    scripts only, so this changes nothing that was checked. */
export function dress(html: string, { theme, brand }: { theme: "dark" | "light"; brand?: string }): string {
  const at = html.indexOf(START);
  if (at < 0 || at > 100) return html;
  const accent = brand && /^#[0-9a-f]{6}$/i.test(brand) ? ` style="--accent:${brand}"` : "";
  return html.slice(0, at) + `data-theme="${theme === "light" ? "light" : "dark"}"` + accent + html.slice(at + START.length);
}

const KEY = /^[A-Za-z][A-Za-z0-9_]{0,39}$/;
/** The usable part of a state, from a page or a request: flat, small and plain. */
export function cleanState(value: unknown): PageState {
  const out: PageState = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  let room = 40;
  for (const [key, v] of Object.entries(value)) {
    if (!KEY.test(key) || !room) continue;
    if (typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v))) out[key] = v;
    // Text reaches the teacher's prompt, so it gets no room to say much.
    else if (typeof v === "string") out[key] = plainText(v, 60);
    else continue;
    room--;
  }
  return out;
}
export const plainText = (text: string, max: number) => text.replace(/[\p{Cc}\p{Cf}<>[\]`]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, max).toWellFormed();
