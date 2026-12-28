// Pictures of what stood on the whiteboard and the calculator before the person said
// something, put between their words on the clock of the list of what happened when
// (timeline.ts). They are for one reply: they stand behind what is kept of the chat,
// and aren't stored. The page chooses and makes them (lib/timeline). See cloud/TEACHER.md.
import { ownModel } from "@/lib/schema/models";
import { FIDELITIES, Fidelity, Moments, MOST_IMAGES, MOST_SIDE, type Moment } from "@/lib/schema/moments";
import type { ChatFeature } from "./ai";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import type { Block } from "./drawing-content";
import { base64 } from "./drawings";
import { Invalid } from "./errors";
import { readPng } from "./png";
import { quote } from "./teacher";
import { clockOf, timelineOf } from "./timeline";

type Input = Record<string, unknown>;
/** Unpacking them takes a moment, and a turn is checked more than once. */
const checked = new WeakMap<object, Moment[]>();
function momentsOf(input: Input): Moment[] {
  if (input.moments == null) return [];
  const { data } = Moments.safeParse(input.moments);
  if (!data || data.reduce((n, m) => n + m.image.length, 0) > MOST_IMAGES) throw new Invalid("The pictures from the whiteboard are too large or couldn’t be read.");
  const known = checked.get(input.moments);
  if (known) return known;
  const moments = data.map((m) => {
    const png = readPng(base64(m.image, m.image.length, "A picture from the whiteboard"), MOST_SIDE);
    if (!png) throw new Invalid("A picture from the whiteboard couldn’t be read.");
    return { ...m, image: png.bytes.toString("base64") };
  });
  checked.set(input.moments, moments);
  return moments;
}

const text = (text: string): Block => ({ type: "text", text });
export function describeMoments(input: Input): Block[] {
  const moments = [...momentsOf(input)].sort((a, b) => a.at - b.at);
  if (!moments.length) return [];
  const timeline = timelineOf(input);
  const clock = clockOf(timeline, input, moments[0].at);
  const { frame } = (input.board ?? {}) as { frame?: [number, number, number] };
  /** Where a part of the board is in its newest picture, if there is one. */
  const place = ([x, y, w, h]: NonNullable<Moment["part"]>) => {
    const [left, top, scale] = frame!;
    const at = (x: number, y: number) => `(${Math.round((x - left) * scale)}, ${Math.round((y - top) * scale)})`;
    return `from ${at(x, y)} to ${at(x + w, y + h)}`;
  };
  const placed = Array.isArray(frame) && moments.some((m) => m.part);
  const out = [text("Pictures from while they worked, on the clock of the timeline, each after what they had said by then." + (placed ? " Those of the whiteboard show a part of it; where that is, is given in pixels of its newest picture." : ""))];
  const rest = [...(timeline.said ?? [])];
  const speak = (until = Infinity) => {
    const end = rest.findIndex((w) => w.at > until);
    const words = rest.splice(0, end < 0 ? rest.length : end);
    if (words.length) out.push(text(quote("said", words.map((w) => w.text).join(" "))));
  };
  let last: string | undefined;
  moments.forEach(({ at, on, lost, moved, part, image }, i) => {
    speak(at);
    const here = placed && part ? place(part) : "";
    const where = on === "plot" ? "the calculator" : here && here === last ? "the same part of the whiteboard" : `the whiteboard${here && " " + here}`;
    if (on === "board") last = here;
    out.push(text(`${clock(at)} Picture ${i + 1}, ${where}${lost ? ", just before they erased or changed something in it" : moved ? `, just before they moved ${on === "plot" ? "the view" : "something in it"}` : ""}:`), { type: "image", source: { type: "base64", media_type: "image/png", data: image } });
  });
  speak();
  return [...out, text("End of the pictures. How it looks now is in the message before them, which is the one to answer.")];
}

export const momentsFeature: ChatFeature = {
  check: (input) => void momentsOf(input),
  // One of the person's own models may be known not to see them.
  begin: async ({ input }) => (ownModel(String(input.model))?.sees === false ? undefined : { once: describeMoments(input) }),
};

type MomentsDoc = { version: 1; level?: Fidelity };
export function createMoments({ s3, bucket }: { s3: Storage; bucket: string }) {
  const document = createDocument<MomentsDoc>({ s3, bucket, path: "moments.json", shape: (doc) => ({ ...doc, version: 1 }) });
  return {
    /** How much goes with what is said, after changing it when `level` is given. */
    async settings(account: string, level?: unknown): Promise<{ level: Fidelity }> {
      const { data, success } = Fidelity.optional().safeParse(level);
      if (!success) throw new Invalid("level must be one of " + FIDELITIES.join(", ") + ".");
      const doc = data === undefined ? await document.read(account) : await document.update(account, (doc) => ({ ...doc, level: data }));
      return { level: Fidelity.catch("usual").parse(doc.level) };
    },
  };
}
