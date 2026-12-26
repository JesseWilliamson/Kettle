// Chats with diagrams, on the mock account.
import { checkDiagram } from "../../lib/diagram/check";
import type { DiagramRef } from "../../lib/schema/diagram";
import { iso, seed } from "./account";
import type { OpenOptions } from "./app";

export const chatId = "c_Diagrams0001";
export const drawn = (input: Record<string, unknown>, n = 1, version = 1): DiagramRef => {
  const { title, diagram } = checkDiagram(input);
  return { id: "d_" + String(n).padStart(12, "0"), version, title, diagram };
};
/** An account whose one chat has a reply for each of these diagrams. */
export function withDiagrams(...diagrams: DiagramRef[]): OpenOptions & { db: any } {
  const db: any = seed();
  db.chats.unshift({
    id: chatId,
    title: "Diagrams",
    createdAt: iso(),
    updatedAt: iso(),
    messages: diagrams.flatMap((d, i) => [
      { id: "m_ask00000000" + i, role: "user", text: "Show me", at: iso() },
      { id: "m_reply000000" + i, role: "assistant", at: iso(), text: `Before\n\n[[${d.id}]]\n\nAfter`, diagrams: [d] },
    ]),
  });
  return { db, at: "/c/" + chatId };
}
