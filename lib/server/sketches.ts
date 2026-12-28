// Still pictures as a feature of the chat (cloud/SKETCHES.md). The teacher
// writes a few lines, or Mermaid; they are checked and laid out here, stored on
// the reply, and painted by the browser. Nothing the teacher wrote is run.
import { Problems } from "@/lib/diagram/model";
import { plainText } from "@/lib/interactive/dress";
import { MATHS } from "@/lib/maths/find";
import type { SketchRef } from "@/lib/schema/sketch";
import { style } from "@/lib/figures/style";
import { drawSketch, type Pictures } from "@/lib/sketch/check";
import { sayMaths } from "@/lib/voice/maths";
import type { ChatFeature, ToolContext } from "./ai";
import { newId } from "./chats";
import { Invalid } from "./errors";
import { drawMermaid } from "./mermaid";
import { MERMAID_TOOL, READ_SKETCH_TOOL, SKETCH_PROMPT, SKETCH_TOOL } from "./sketch-prompt";

type Chat = { messages: { sketches?: SketchRef[] }[] };
export const newestSketch = (chat: Chat | null, reply: SketchRef[] = [], id: unknown) =>
  [...(chat?.messages ?? []).flatMap((m) => m.sketches ?? []), ...reply].filter((s) => s.id === id).sort((a, b) => b.version - a.version)[0];
const ALT = 600;
/** Chats are stored whole, so a picture has to stay small. */
const BYTES = 60_000;

/** What may leave the server: the picture and what it shows, not its source. */
export const publicSketches = (refs: SketchRef[]): SketchRef[] => refs.map(({ id, version, alt, wide, narrow }) => ({ id, version, alt, wide, narrow }));

export function createSketches({ chats }: { chats: { get(account: string, id: string): Promise<Chat | null> } }) {
  const tries = new WeakMap<object, number>();
  const warned = new WeakSet<object>();

  const draw = (field: "sketch" | "mermaid", make: (source: string) => Pictures | Promise<Pictures>) => async (input: Record<string, unknown>, ctx: ToolContext) => {
    const made = ctx.reply.sketches ?? [];
    const tried = (tries.get(ctx.reply) ?? 0) + 1;
    tries.set(ctx.reply, tried);
    const { most, tries: enough, again } = style().teacher;
    if (made.length >= most) throw new Invalid(`A reply holds at most ${most} sketches. Go on without another.`);
    if (tried > enough) throw new Invalid("That is enough tries for one reply. Explain it in words this time.");
    const base = input.base ? newestSketch(await chats.get(ctx.account, ctx.chatId), made, input.base) : undefined;
    if (input.base && !base) throw new Invalid("There is no sketch with that id in this chat. Leave base out to make a new one.");
    const source = typeof input[field] === "string" ? (input[field] as string).toWellFormed() : "";
    // It is read out, so maths in it becomes words.
    const alt = typeof input.alt === "string" ? plainText(input.alt.replace(MATHS, (_, a, b) => sayMaths(a ?? b)), ALT) : "";
    const refuse = (list: string[], why = "wasn’t shown. Fix this and send it whole again") => {
      console.warn("sketch refused:", list.join("\n"));
      throw new Invalid(`The sketch ${why}:\n- ${list.join("\n- ")}`);
    };
    let pictures: Pictures;
    try {
      const missing = [...(source.trim() ? [] : [`${field} is missing.`]), ...(alt ? [] : ["alt is missing: say in a sentence what it shows."])];
      if (missing.length) throw new Problems(missing);
      pictures = await make(source);
      if (JSON.stringify(pictures).length > BYTES) throw new Problems(["It is too big. Show less at once."]);
    } catch (e) {
      if (!(e instanceof Problems)) throw e;
      return refuse(e.list);
    }
    // Said once: a crowded sketch is better than none.
    if (again && pictures.advice && !warned.has(ctx.reply)) {
      warned.add(ctx.reply);
      return refuse(pictures.advice, "wasn’t shown yet, because it can be better. Send it whole again");
    }
    const ref: SketchRef = { id: base?.id ?? newId("s_"), version: (base?.version ?? 0) + 1, alt, source, wide: pictures.wide, narrow: pictures.narrow };
    // Drawn again in the same reply, it takes the place of the first try.
    ctx.reply.sketches = [...made.filter((s) => s.id !== ref.id), ref];
    ctx.emit({ type: "sketch", ref: publicSketches([ref])[0] });
    return { id: ref.id, place: `[[${ref.id}]]` };
  };

  const step = { started: (emit: ToolContext["emit"]) => emit({ type: "sketch" }), label: (input: Record<string, unknown>, output: unknown) => ({ label: output ? "Drew a sketch" : "Tried a sketch", detail: typeof input.alt === "string" ? plainText(input.alt, 120) : undefined }) };
  const feature: ChatFeature = {
    prompt: SKETCH_PROMPT,
    tools: [
      { ...SKETCH_TOOL, run: draw("sketch", drawSketch), ...step },
      { ...MERMAID_TOOL, run: draw("mermaid", drawMermaid), ...step },
      {
        ...READ_SKETCH_TOOL,
        run: async ({ id }: Record<string, unknown>, ctx: ToolContext) => {
          const sketch = newestSketch(await chats.get(ctx.account, ctx.chatId), ctx.reply.sketches, id);
          if (!sketch) throw new Invalid("There is no sketch with that id in this chat.");
          return { alt: sketch.alt, source: sketch.source };
        },
        label: () => ({ label: "Looked at a sketch" }),
      },
    ],
  };
  return { feature };
}
