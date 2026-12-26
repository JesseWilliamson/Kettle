// The drawing lab on the server (cloud/LAB.md): all drawings there are, laid out
// in the style that is being tried, and what the teacher is told. Only the dev
// server loads this file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { advice, checkDiagram } from "@/lib/diagram/check";
import { examples } from "@/lib/diagram/examples";
import { Problems } from "@/lib/diagram/model";
import { boxIssues, shownOf, sketchIssues, type Layout } from "@/lib/figures/issues";
import { changesIn, holdStyle, style, styleWith, type Style } from "@/lib/figures/style";
import type { Both, Given, LabAsk, LabContents, LabDraw, LabDrawing, LabDrawn } from "@/lib/schema/lab";
import { laySketch } from "@/lib/sketch/check";
import { mermaids, sketches } from "@/lib/sketch/examples";
import { dataFolder } from "./dev";
import { asWritten } from "./diagrams";
import { Invalid } from "./errors";
import { drawMermaid, kindOf } from "./mermaid";
import { services } from "./services";

const STYLE = "lib/figures/style.json";
const notesFile = () => join(dataFolder(), "drawing-notes.json");
const notes = (): Record<string, string> => (existsSync(notesFile()) ? JSON.parse(readFileSync(notesFile(), "utf8")) : {});
function save(file: string, value: unknown) {
  // The data folder is there only once something was stored.
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

/** JSON as one would write it: a line for each field, and for each thing in a list. */
export function written(value: Record<string, unknown>) {
  const fields = Object.entries(value).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length));
  return `{\n${fields
    .map(([k, v]) => `  ${JSON.stringify(k)}: ${Array.isArray(v) ? `[\n${v.map((item) => "    " + JSON.stringify(item)).join(",\n")}\n  ]` : JSON.stringify(v)}`)
    .join(",\n")}\n}`;
}

const capital = (name: string) => name[0].toUpperCase() + name.slice(1);
const builtIn: LabDrawing[] = [
  ...Object.entries(sketches).map(([name, { alt, sketch }]) => ({ id: name, kind: "sketch" as const, name: capital(name), alt, source: sketch })),
  ...Object.entries(mermaids).map(([name, { alt, mermaid }]) => ({ id: "boxes-" + name, kind: "boxes" as const, name: capital(name), alt, source: mermaid })),
  ...Object.entries(examples).map(([name, input]) => ({ id: "live-" + name, kind: "live" as const, name: input.title, alt: input.alt, source: written(input) })),
];

/** The account's own, newest first, and then the examples. */
export async function contents(account: string): Promise<LabContents> {
  const { chats } = services();
  const noted = notes();
  const all = await Promise.all((await chats.list(account)).map(({ id }) => chats.get(account, id)));
  const own = all.flatMap((chat) =>
    (chat?.messages ?? []).flatMap((m): LabDrawing[] => {
      const from = { id: chat!.id, title: chat!.title, message: m.id, at: m.at, model: m.model };
      const idOf = (d: { id: string; version: number }) => d.id + (d.version > 1 ? "." + d.version : "");
      return [
        // From before the source was stored there is only the picture.
        ...(m.sketches ?? []).flatMap((s) => (s.source ? [{ id: idOf(s), kind: kindOf(s.source) ? ("boxes" as const) : ("sketch" as const), name: s.alt, alt: s.alt, source: s.source, chat: from }] : [])),
        ...(m.diagrams ?? []).map((d) => ({ id: idOf(d), kind: "live" as const, name: d.title, alt: d.diagram.alt, source: written({ title: d.title, ...asWritten(d) }), chat: from })),
      ];
    }),
  );
  own.sort((a, b) => b.chat!.at.localeCompare(a.chat!.at));
  return { drawings: [...own, ...builtIn].map((d) => (noted[d.id] ? { ...d, note: noted[d.id] } : d)), kept: changesIn(style()) };
}

const both = <T>(of: (layout: Layout) => T): Both<T> => ({ wide: of("wide"), narrow: of("narrow") });
async function drawOne({ kind, source }: LabAsk, { sketch, boxes, live }: Style): Promise<LabDrawn> {
  try {
    if (kind === "live") {
      const { title, diagram, model } = checkDiagram(JSON.parse(source));
      return { type: "live", title, diagram, advice: advice(model, live) };
    }
    if (kindOf(source)) {
      const { wide, narrow, advice = [] } = await drawMermaid(source, boxes);
      const pictures = { wide, narrow };
      return { type: "still", pictures, issues: both((l) => boxIssues(shownOf(pictures, l), l)), advice };
    }
    const { wide, narrow, advice: heard = [] } = await laySketch(source, sketch);
    const pictures = { wide: wide.picture, narrow: narrow.picture };
    // A small sketch has one layout for both.
    return { type: "still", pictures, issues: both((l) => sketchIssues(shownOf(pictures, l) === wide.picture ? wide : narrow, l, sketch)), advice: heard };
  } catch (e) {
    if (e instanceof Problems) return { type: "wrong", problems: e.list };
    if (e instanceof SyntaxError) return { type: "wrong", problems: ["This isn’t JSON: " + e.message] };
    throw e;
  }
}
export async function draw({ style: changes, drawings }: LabDraw): Promise<Record<string, LabDrawn>> {
  const tried = styleWith(changes);
  const out: Record<string, LabDrawn> = {};
  for (const ask of drawings) out[ask.id] = await drawOne(ask, tried);
  return out;
}

const heading = (text: string) => text.slice(0, text.indexOf("\n"));
/** All that goes with every message, whatever is in it. */
export function given(): Given {
  const { sections, tools, limits } = services().ai.given;
  const count = (n: number) => n.toLocaleString("en");
  return {
    // Each begins with its name, but for the first.
    sections: sections.map((text, i) => (i ? { name: heading(text), text: text.slice(heading(text).length).trim() } : { name: "Who it is, the graph, and how to write", text })),
    tools: tools.flatMap((t) => ("input_schema" in t ? [{ name: t.name, description: t.description ?? "", schema: t.input_schema as Record<string, unknown> }] : [])),
    limits: [
      { name: "Rounds of tools in a reply", value: String(limits.rounds), about: "Then the reply stops with an error." },
      { name: "What a reply may cost", value: "$" + limits.usd.toFixed(2), about: "It stops after the round that reaches this." },
      { name: "Of the chat that is sent", value: count(limits.history) + " characters", about: "The oldest messages are left out first." },
      { name: "Longest message", value: count(limits.message) + " characters", about: "" },
      { name: "Propositions attached to a message", value: String(limits.attachments), about: "" },
    ],
  };
}

/** The style the app has from now on: in the project, and in this running server. */
export function keep(changes: unknown) {
  const next = styleWith(changes);
  save(join(process.cwd(), STYLE), changesIn(next));
  holdStyle(next);
  return { kept: changesIn(next) };
}
export function note(id: unknown, text: unknown) {
  if (typeof id !== "string" || typeof text !== "string" || text.length > 2000) throw new Invalid("Write a note of at most 2,000 characters.");
  const all = notes();
  if (text.trim()) all[id] = text.trim();
  else delete all[id];
  save(notesFile(), all);
  return { ok: true };
}
