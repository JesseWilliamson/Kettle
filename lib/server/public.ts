// What of a stored chat may leave the server. A field added to a chat stays
// there unless it is listed here. A field added to a message is sent, so a
// private one has to be taken out here.
import type { Chat, ChatEvent, ChatMessage } from "@/lib/schema/chat";
import { publicDiagrams } from "./diagrams";
import { publicSketches } from "./sketches";
import { START, UPDATE } from "./pathway-tools";
import { publicPathway } from "./pathways";
import { publicMessage } from "./teacher";
import type { StoredChat, StoredMessage } from "./chats";

/** Without a question's answer key, what it tests, and the context the message was sent to Claude with. */
function shown(message: StoredMessage): ChatMessage {
  const { context: _context, tests: _tests, ...rest } = publicMessage(message) as StoredMessage;
  return { ...rest, ...(rest.diagrams ? { diagrams: publicDiagrams(rest.diagrams) } : {}), ...(rest.sketches ? { sketches: publicSketches(rest.sketches) } : {}) };
}
const aboutPathway = ({ tool }: { tool: string }) => tool === START || tool === UPDATE;
/** A review looks like any chat: its pathway is the teacher's plan, and nothing says that there is one. */
function ordinary({ map: _map, piece: _piece, steps, ...rest }: ChatMessage): ChatMessage {
  const seen = steps?.filter((s) => !aboutPathway(s));
  return { ...rest, ...(seen?.length ? { steps: seen } : {}) };
}
/** The same for what is sent while the teacher writes. */
export const inReview = (event: ChatEvent) => event.type !== "pathway" && !(event.type === "tool" && aboutPathway({ tool: event.name }));
export const publicChat = ({ id, title, createdAt, updatedAt, messages, pathway, review }: StoredChat): Chat => ({
  id,
  title,
  createdAt,
  updatedAt,
  messages: messages.map(shown).map((m) => (review ? ordinary(m) : m)),
  ...(pathway && !review ? { pathway: publicPathway(pathway) } : {}),
});
