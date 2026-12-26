// What of a stored chat may leave the server. A field added to a chat stays
// there unless it is listed here. A field added to a message is sent, so a
// private one has to be taken out here.
import type { Chat, ChatMessage } from "@/lib/schema/chat";
import { publicDiagrams } from "./diagrams";
import { publicSketches } from "./sketches";
import { publicPathway } from "./pathways";
import { publicMessage } from "./teacher";
import type { StoredChat, StoredMessage } from "./chats";

/** Without a question's answer key, what it tests, and the context the message was sent to Claude with. */
function shown(message: StoredMessage): ChatMessage {
  const { context: _context, tests: _tests, ...rest } = publicMessage(message) as StoredMessage;
  return { ...rest, ...(rest.diagrams ? { diagrams: publicDiagrams(rest.diagrams) } : {}), ...(rest.sketches ? { sketches: publicSketches(rest.sketches) } : {}) };
}
export const publicChat = ({ id, title, createdAt, updatedAt, messages, pathway }: StoredChat): Chat => ({
  id,
  title,
  createdAt,
  updatedAt,
  messages: messages.map(shown),
  ...(pathway ? { pathway: publicPathway(pathway) } : {}),
});
