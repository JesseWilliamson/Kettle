// Chats with sketches, on the mock account.
import { drawMermaid } from "../../lib/server/mermaid";
import type { SketchRef } from "../../lib/schema/sketch";
import { drawSketch } from "../../lib/sketch/check";
import { mermaids, sketches } from "../../lib/sketch/examples";
import { iso, seed } from "./account";
import type { OpenOptions } from "./app";

export const chatId = "c_Sketches0001";
const id = (n: number) => "s_" + String(n).padStart(12, "0");
export const sketched = async (name: keyof typeof sketches, n = 1): Promise<SketchRef> => {
  const { alt, sketch } = sketches[name];
  const { wide, narrow } = await drawSketch(sketch);
  return { id: id(n), version: 1, alt, wide, narrow };
};
export const charted = async (name: keyof typeof mermaids, n = 1): Promise<SketchRef> => {
  const { alt, mermaid } = mermaids[name];
  const { wide, narrow } = await drawMermaid(mermaid);
  return { id: id(n), version: 1, alt, wide, narrow };
};
/** An account whose one chat has a reply with each of these sketches. */
export function withSketches(...refs: SketchRef[]): OpenOptions & { db: any } {
  const db: any = seed();
  db.chats.unshift({
    id: chatId,
    title: "Sketches",
    createdAt: iso(),
    updatedAt: iso(),
    messages: refs.flatMap((s, i) => [
      { id: "m_ask00000000" + i, role: "user", text: "Show me", at: iso() },
      { id: "m_reply000000" + i, role: "assistant", at: iso(), text: `Before\n\n[[${s.id}]]\n\nAfter`, sketches: [s] },
    ]),
  });
  return { db, at: "/c/" + chatId };
}
