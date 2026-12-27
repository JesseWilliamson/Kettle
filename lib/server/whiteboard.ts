// The teacher on the person's whiteboard (cloud/TEACHER.md, "The whiteboard"): what
// is on it goes with each message as a list, and one tool marks, writes and
// draws there. As on the calculator, all is worked out here, on the board as it
// was sent, and the browser joins it with what the person has done meanwhile
// (lib/draw/hand.ts).
import { z } from "zod";
import { describe, itemsOf, nameOf, Thing, thingOf } from "@/lib/draw/board";
import type { BoardPatch, BoardRef, BoardTurn, TeachersMark } from "@/lib/draw/hand";
import { around, type Box } from "@/lib/draw/place";
import { partIn } from "@/lib/draw/text";
import { Mistake } from "@/lib/diagram/expression";
import { holdsMaths } from "@/lib/maths/find";
import { loadTypesetter } from "@/lib/maths/load";
import { isTeachers } from "@/lib/plot/hand";
import type { Drawing } from "@/lib/schema/chat";
import type { ChatFeature, ToolContext } from "./ai";
import type { StoredMessage } from "./chats";
import { drawingOfTurn } from "./drawing-feature";
import { Invalid } from "./errors";
import { given, issuesOf, KNOWN, lastSaid, refusalOn } from "./said";
import { quote } from "./teacher";
import { arrow, colorOf, colorOn, figure, note, ring, sizeOn, strike, under } from "./whiteboard-marks";
import { COLORS, PLACES, SHAPES, WHITEBOARD_PROMPT, WHITEBOARD_TOOL } from "./whiteboard-prompt";

// What is asked for -------------------------------------------------------------------
const MOST_STEPS = 20;
const MOST_CALLS = 8;
const MOST_MARKS = 300;
const text = (most: number) => z.string().trim().min(1).max(most);
const number = z.number().refine((v) => Number.isFinite(v) && Math.abs(v) < 1e5, "must be an ordinary number");
const ids = z.preprocess((v) => (typeof v === "string" ? [v] : v), z.array(text(40)).min(1).max(20));
const about = { on: ids, part: text(200).optional(), color: z.enum(COLORS).optional() };
const placed = { place: z.enum(PLACES).optional(), of: text(40).optional(), color: z.enum(COLORS).optional() };
const Shape = z.object({ kind: z.enum(SHAPES), points: z.array(z.tuple([number, number])).min(1).max(120), text: text(200).optional(), color: z.enum(COLORS).optional(), dashed: z.boolean().optional(), filled: z.boolean().optional() });
const Step = z.discriminatedUnion("do", [
  z.object({ do: z.literal("circle"), ...about }),
  z.object({ do: z.literal("underline"), ...about }),
  z.object({ do: z.literal("cross_out"), ...about }),
  z.object({ do: z.literal("arrow"), ...about, text: text(200).optional(), from: text(40).optional() }),
  z.object({ do: z.literal("write"), text: text(1500), size: z.enum(["small", "large"]).optional(), ...placed }),
  z.object({ do: z.literal("draw"), shapes: z.array(z.preprocess(given(), Shape)).min(1).max(60), ...placed }),
  z.object({ do: z.literal("remove"), on: ids }),
  z.object({ do: z.literal("view"), on: ids.optional() }),
]);
type Step = z.infer<typeof Step>;
const Asked = z.object({ shows: text(160), steps: z.array(z.preprocess(given(), Step)).min(1).max(MOST_STEPS) });

const Turn = z.object({
  things: z.array(Thing).max(4000).optional(),
  frame: z.tuple([z.number(), z.number(), z.number().positive()]).optional(),
  seen: z.tuple([z.number(), z.number(), z.number().positive(), z.number().positive()]).optional(),
  large: z.literal(true).optional(),
  out: z.literal(true).optional(),
  missed: z.number().int().min(0).max(1000).optional(),
});
function turnOf(input: Record<string, unknown>): BoardTurn {
  if (input.board == null) return {};
  const { data } = Turn.safeParse(input.board);
  if (!data) throw new Invalid("board must hold what is on the whiteboard.");
  // What was left out isn't looked at, should it come all the same.
  return data.out ? { out: true, missed: data.missed } : data;
}

// Working it out ------------------------------------------------------------------------
const NAME = /^b(\d+)(?:\.(\d+)(?:-(\d+))?)?$/;
type Found = { box: Box; things: Thing[] };
type Done = { things: Thing[]; patch: BoardPatch };
/** Does the steps on a board. All of them work, or none is done and what is wrong with them is thrown. */
export function perform(before: readonly Thing[], steps: Step[], seen?: Box): Done {
  let things = [...before];
  /** What each name stands for keeps it until all is done. New ones go on from there. */
  const items = itemsOf(before);
  const wrong: string[] = [];
  const patch: BoardPatch = { put: [], gone: [] };
  const look: string[] = [];
  const color = colorOn(before);
  const size = sizeOn(before, items);

  function find(name: string): Found {
    const m = NAME.exec(name);
    const item = m && items[Number(m[1]) - 1];
    if (!item) throw new Invalid(`there is no ${name}`);
    if (item.things.every((t) => !things.some((now) => now.id === t.id))) throw new Invalid(`${name} is gone`);
    if (!m[2]) return item;
    const [from, to] = [Number(m[2]), Number(m[3] ?? m[2])];
    const parts = item.parts.slice(from - 1, to);
    if (!from || to < from || to > item.parts.length) throw new Invalid(item.parts.length ? `${nameOf(items.indexOf(item))} has only ${item.parts.length} parts` : `${nameOf(items.indexOf(item))} has no parts to name. For typed text give part`);
    return { box: around(parts.map((p) => p.box))!, things: parts.flatMap((p) => p.things) };
  }
  function target({ on, part }: { on: string[]; part?: string }): Found {
    const found = on.map(find);
    if (part) {
      const texts = found.flatMap((f) => f.things).filter((t) => t.text);
      if (!texts.length) throw new Invalid(`${on.join(", ")} is no typed text, so part can’t be used. Name a symbol of it, such as ${on[0].split(".")[0]}.1`);
      for (const t of texts) {
        const box = partIn(t, part);
        if (box) return { box, things: [t] };
      }
      throw new Invalid(`“${part.slice(0, 60)}” isn’t in ${on.join(", ")}, or can’t be marked by itself. Leave part out to mark all of it`);
    }
    return { box: around(found.map((f) => f.box))!, things: found.flatMap((f) => f.things) };
  }
  function add(marks: TeachersMark[], on?: Found) {
    if (things.filter(isTeachers).length + marks.length > MOST_MARKS) throw new Invalid("there is too much of yours on it already. Remove some first");
    const now = marks.map(thingOf);
    things.push(...now);
    items.push(...itemsOf(now));
    patch.put.push({ marks, ...(on ? { on: on.things.map(({ id, x, y }) => ({ id, x, y })) } : { placed: true as const }) });
    look.push(...marks.map((m) => m.id));
    if (on) look.push(...on.things.map((t) => t.id));
  }
  const madeOf = (made: string, on?: Found) => ({ made, ...(on ? { on: on.things.slice(0, 200).map((t) => t.id) } : {}) });
  const roomOf = ({ place, of }: { place?: (typeof PLACES)[number]; of?: string }) => {
    if (place && place !== "free" && !of) throw new Invalid(`say what it is to be ${place === "in" ? "in" : place === "above" || place === "below" ? place : `${place} of`}: give of`);
    return { place: place ?? (of ? ("below" as const) : ("free" as const)), of: of && place !== "free" ? find(of).box : undefined, things, seen };
  };

  const run: { [D in Step["do"]]: (step: Extract<Step, { do: D }>) => void } = {
    circle: (step) => mark(step, "circle", ring),
    underline: (step) => mark(step, "underline", under),
    cross_out: (step) => mark(step, "crossing out", strike),
    arrow(step) {
      const on = target(step);
      const from = step.from ? find(step.from) : undefined;
      add(arrow(on.box, step.text, from?.box, { color: step.color ? colorOf(step.color) : color, size, made: madeOf("arrow", on), things, seen }), on);
    },
    write(step) {
      const letters = step.size === "small" ? Math.max(16, Math.round(size * 0.75)) : step.size === "large" ? Math.round(size * 1.5) : size;
      add([note(step.text, letters, step.color ? colorOf(step.color) : color, madeOf("text"), roomOf(step), step.of)]);
    },
    draw(step) {
      add(figure(step.shapes as Parameters<typeof figure>[0], step.color ? colorOf(step.color) : color, madeOf("figure"), roomOf(step), step.of));
    },
    remove(step) {
      const gone = step.on.some((name) => name === "mine") ? things.filter(isTeachers) : step.on.flatMap((name) => find(name).things);
      if (gone.some((t) => !isTeachers(t))) throw new Invalid(`${step.on.join(", ")} is theirs, so only they can delete it`);
      if (!gone.length) throw new Invalid("there is nothing of yours on it");
      const ids = new Set(gone.map((t) => t.id));
      things = things.filter((t) => !ids.has(t.id));
      // What this call made itself was never there.
      patch.put = patch.put.map((p) => ({ ...p, marks: p.marks.filter((m) => !ids.has(m.id)) })).filter((p) => p.marks.length);
      const was = new Set(before.map((t) => t.id));
      patch.gone.push(...gone.filter((t) => was.has(t.id)).map(({ id, x, y }) => ({ id, x, y })));
    },
    view(step) {
      const all = !step.on || step.on.some((name) => name === "all");
      look.push(...(all ? things : step.on!.flatMap((name) => find(name).things)).map((t) => t.id));
      patch.go = true;
    },
  };
  function mark(step: { on: string[]; part?: string; color?: (typeof COLORS)[number] }, made: string, draw: typeof ring) {
    const on = target(step);
    add([draw(on.box, step.color ? colorOf(step.color) : color, madeOf(made + (step.part ? ` of “${step.part.slice(0, 80)}”` : ""), on))], on);
  }
  steps.forEach((step, i) => {
    try {
      (run[step.do] as (s: Step) => void)(step);
    } catch (e) {
      if (!(e instanceof Invalid || e instanceof Mistake)) throw e;
      wrong.push(`Step ${i + 1}: ${e.message.replace(/\.$/, "")}.`);
    }
  });
  if (wrong.length) throw new Invalid(refusalOn("whiteboard", wrong));
  const there = new Set(things.map((t) => t.id));
  // Under something that was moved to, all of it can't be seen at once.
  patch.look = [...new Set(look)].filter((id) => there.has(id)).slice(0, 4000);
  return { things, patch };
}

// The feature ---------------------------------------------------------------------------------
const TAG = "whiteboard";
const EMPTY_NOTE = "The whiteboard is empty now.";
const OUT_NOTE =
  "There is something on the whiteboard that they left out of this message, so you can't see what is on it now, your own marks included. Don't say or guess what is there. You can still write and draw there with use_whiteboard: what you make counts from b1.";
const said = (messages: readonly StoredMessage[]) => lastSaid(messages, { tag: TAG, empty: EMPTY_NOTE, changed: (m) => !!m.board });
/** Formulas are set again where they are shown: how they are set is many times their size. */
const kept = (m: TeachersMark) => ({ ...m, typeset: undefined }) as TeachersMark;

type Now = { things: Thing[]; marks: TeachersMark[]; fresh: string[]; calls: number };
export function whiteboardFeature(): ChatFeature {
  const working = new WeakMap<object, Now>();
  /** From earlier messages, by request: the teacher's marks, and the newest drawing with what the person had there. */
  const earlier = new WeakMap<object, { marks: Map<string, TeachersMark>; drawing?: string }>();
  const openable = (d?: Drawing) => (d && d.kind !== "plot" && d.scene && d.id ? d.id : undefined);

  async function run(input: Record<string, unknown>, ctx: ToolContext) {
    const turn = turnOf(ctx.input);
    if (turn.large) throw new Invalid("There is too much on their whiteboard to work on it from here. Describe the place in words instead.");
    const known = earlier.get(ctx.input);
    const things = turn.things ?? [];
    const now: Now = working.get(ctx.reply) ?? { things, marks: things.flatMap((t) => moved(known?.marks.get(t.id), t)), fresh: [], calls: 0 };
    working.set(ctx.reply, now);
    if (++now.calls > MOST_CALLS) throw new Invalid("That is enough for one reply. Go on without the whiteboard.");
    const asked = Asked.safeParse(input);
    if (!asked.success) throw new Invalid(refusalOn("whiteboard", issuesOf(asked.error.issues)));
    const { shows, steps } = asked.data;
    if (holdsMaths(JSON.stringify(steps)) || now.things.some((t) => t.maths)) await loadTypesetter();
    const { things: after, patch } = perform(now.things, steps, turn.seen && { x: turn.seen[0], y: turn.seen[1], w: turn.seen[2], h: turn.seen[3] });
    now.things = after;
    const there = new Set(after.map((t) => t.id));
    const made = patch.put.flatMap((p) => p.marks);
    now.marks = [...now.marks, ...made.map(kept)].filter((m) => there.has(m.id));
    now.fresh = [...now.fresh, ...made.map((m) => m.id)].filter((id) => there.has(id));
    const base = things.some((t) => !isTeachers(t)) ? (openable(drawingOfTurn(ctx.input)) ?? known?.drawing) : undefined;
    const ref: BoardRef = { ...(base ? { base } : {}), marks: now.marks, fresh: now.fresh, shows };
    ctx.reply.board = ref;
    ctx.emit({ type: "board", ref, patch });
    return [turn.out ? "What you have put on the whiteboard in this reply, quoted and HTML-escaped. Theirs isn't listed, because they left it out:" : "On the whiteboard now, quoted and HTML-escaped:", quote(TAG, describe(after, turn.frame) || "Nothing.")].join("\n");
  }

  return {
    prompt: WHITEBOARD_PROMPT,
    tools: [{ ...WHITEBOARD_TOOL, run, label: ({ shows }, output) => ({ label: output ? "Used the whiteboard" : "Tried the whiteboard", detail: typeof shows === "string" ? shows : undefined }) }],
    check: (input) => void turnOf(input),
    async begin({ chat, input }) {
      const { things = [], frame, large, out, missed } = turnOf(input);
      const marks = new Map(chat.messages.slice(-KNOWN).flatMap((m) => m.board?.marks ?? []).map((m) => [m.id, m]));
      earlier.set(input, { marks, drawing: chat.messages.map((m) => openable(m.drawing)).findLast(Boolean) });
      const lines: string[] = [];
      if (missed) lines.push(`${missed > 1 ? `${missed} of your last marks weren't` : "One of your last marks wasn't"} made on the whiteboard, because they had changed what it was about meanwhile.`);
      if (out) lines.push(OUT_NOTE);
      else if (large) lines.push("There is too much on the whiteboard to list here. They can send it with a message.");
      else {
        const before = said(chat.messages);
        if (!things.length) {
          if (before) lines.push(EMPTY_NOTE);
        } else {
          const now = quote(TAG, describe(things, frame));
          if (before === undefined || before === "changed" || before.text !== now)
            lines.push(`On the whiteboard now. ${frame ? "Places are in pixels of its newest picture, from its top left." : "You have no picture of it. Places count from the top left of what is on it."} Quoted and HTML-escaped:\n` + now);
        }
      }
      return lines.length ? { context: lines.join("\n\n") } : undefined;
    },
  };
}
/** A mark of an earlier reply, where it is now. */
function moved(m: TeachersMark | undefined, t: Thing): TeachersMark[] {
  if (!m) return [];
  const was = thingOf(m);
  return [{ ...m, x: m.x + t.x - was.x, y: m.y + t.y - was.y }];
}
