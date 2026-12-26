// Finds the issues of an interactive diagram in the browser, where the size of
// its words is known (issues.ts).
import type { Seen } from "@/lib/diagram/lay";
import { createModel } from "@/lib/diagram/model";
import type { Diagram } from "@/lib/schema/diagram";
import { liveIssues, type Issue, type Layout } from "./issues";
import type { Style } from "./style";

export type Looked = { size: Record<Layout, { w: number; h: number }>; issues: Record<Layout, Issue[]> };
const FONTS = ["1em KaTeX_Main", "italic 1em KaTeX_Math", '1em "Inter Variable"'];

let sheet: HTMLElement | undefined;
/** Labels as components/diagram sets them, measured out of sight. */
function measured(label: number): Seen["sizeOf"] {
  if (!sheet) {
    sheet = document.createElement("div");
    sheet.className = "dg-card";
    sheet.setAttribute("aria-hidden", "true");
    Object.assign(sheet.style, { position: "fixed", top: "0", left: "0", visibility: "hidden", pointerEvents: "none" });
    document.body.append(sheet);
  }
  const on = sheet;
  on.style.setProperty("--dg-label", label + "px");
  const known = new Map<string, [number, number]>();
  return ({ html }) => {
    let size = known.get(html);
    if (!size) {
      const el = document.createElement("span");
      el.className = "dg-label";
      el.innerHTML = html;
      on.append(el);
      known.set(html, (size = [el.offsetWidth, el.offsetHeight]));
      el.remove();
    }
    return size;
  };
}

export async function lookThrough(diagram: Diagram, title: string, live: Style["live"]): Promise<Looked> {
  await Promise.all(FONTS.map((font) => document.fonts.load(font)));
  const model = createModel(diagram);
  const seen: Seen = { sizeOf: measured(live.label), high: window.innerHeight * 0.62 };
  const [wide, narrow] = (["wide", "narrow"] as const).map((layout) => liveIssues(model, layout, live, title, seen));
  return { size: { wide: wide.size, narrow: narrow.size }, issues: { wide: wide.issues, narrow: narrow.issues } };
}
