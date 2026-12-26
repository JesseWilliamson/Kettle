// The drawing lab (cloud/LAB.md): what its calls say. It is only on one's own
// computer, so prompts and the sources of drawings may go to the page here.
import type { Issue, Layout } from "@/lib/figures/issues";
import type { Changes } from "@/lib/figures/style";
import type { Diagram } from "./diagram";
import type { Picture } from "./sketch";

/** Also the group of options in lib/figures/style.ts that it is laid out with. */
export type DrawingKind = "sketch" | "boxes" | "live";
/** A drawing in one of the account's chats, or one of the built-in examples. */
export type LabDrawing = {
  id: string;
  kind: DrawingKind;
  name: string;
  alt: string;
  /** What the teacher wrote: lines, Mermaid, or JSON. */
  source: string;
  chat?: { id: string; title: string; message: string; at: string; model?: string };
  /** What somebody wrote down about it here. */
  note?: string;
};

export type Both<T> = Record<Layout, T>;
/** A drawing laid out in a style, or why it can't be. `advice` is what the teacher would hear about it. */
export type LabDrawn =
  | { type: "still"; pictures: Both<Picture>; issues: Both<Issue[]>; advice: string[] }
  /** The browser lays it out, and finds its issues. */
  | { type: "live"; title: string; diagram: Diagram; advice: string[] }
  | { type: "wrong"; problems: string[] };

/** One thing to draw. Its kind decides which options are used. */
export type LabAsk = { id: string; kind: DrawingKind; source: string };
export type LabDraw = { style: Changes; drawings: LabAsk[] };
/** All drawings, and the changes to the usual style that the app has now. */
export type LabContents = { drawings: LabDrawing[]; kept: Changes };

/** What the teacher is given with every message. */
export type Given = {
  sections: { name: string; text: string }[];
  tools: { name: string; description: string; schema: Record<string, unknown> }[];
  limits: { name: string; value: string; about: string }[];
};
