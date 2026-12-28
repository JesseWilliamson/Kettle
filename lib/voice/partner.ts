// A chat as the other side of a conversation (conversation.ts), and what is read
// aloud of its replies.
import { chatPad, drawings } from "@/lib/draw/pads";
import { entriesOf } from "@/lib/interactive/split";
import type { LocalMessage, Session } from "@/lib/sessions";
import { lookup } from "@/lib/store";
import { getReady, takeSaid } from "@/lib/timeline/along";
import { listenIn } from "@/lib/timeline/pointer";
import { readFrom, readNoMore } from "@/lib/timeline/reader";
import { askFidelity } from "@/lib/timeline/shoot";
import { type NameOf, sayReply } from "./aloud";
import type { Partner } from "./conversation";

/** What a reply shows, by the names that are said. */
const shownIn = (reply?: LocalMessage) => [
  ...(reply?.pages ?? entriesOf(reply?.interactives)).filter((p) => p.state === "ready"),
  ...(reply?.diagrams ?? []),
  ...(reply?.sketches ?? []).map(({ id, alt }) => ({ id, title: alt })),
];
const nameIn = (reply?: LocalMessage): NameOf => (id) => (id[0] === "n" ? lookup(id)?.name : shownIn(reply).find((s) => s.id === id)?.title);
const readable = (reply: LocalMessage) => ({ text: reply.text, shown: shownIn(reply).map((s) => s.id), failed: reply.state === "error", question: reply.question });

/** All that is said of a finished reply. */
export const sayMessage = (reply: LocalMessage) => sayReply(readable(reply), nameIn(reply));

export function partnerOf(session: Session): Partner {
  /** The last reply asked for from this page. Stored ones have no key. */
  const last = () => {
    const message = session.view.messages.at(-1);
    return message?.role === "assistant" && message.key ? message : undefined;
  };
  return {
    chat: () => session.view.chatId ?? undefined,
    reply() {
      const reply = last();
      return (
        reply && {
          ...readable(reply),
          key: reply.key!,
          // Its question can be answered once the chat is free again.
          streaming: reply.state === "streaming" || session.view.busy,
        }
      );
    },
    busy: () => session.view.busy,
    subscribe(changed, show) {
      session.aloud = true;
      session.shows = show;
      const pad = () => chatPad(session.view.chatId);
      listenIn(pad);
      readFrom(drawings.live()?.scene() ?? drawings.state(pad()).draft?.scene ?? []);
      askFidelity();
      const off = session.subscribe(changed);
      return () => {
        session.aloud = false;
        session.shows = undefined;
        listenIn();
        readNoMore();
        off();
      };
    },
    soon: (words) => getReady(chatPad(session.view.chatId), words),
    async send(text, words) {
      // What is attached, drawn and plotted goes along, as it does with typed messages.
      // What is being typed stays.
      const along = await takeSaid(chatPad(session.view.chatId), words);
      const sent = session.send(text, undefined, { ...along, spoken: true, words });
      // Nothing that was said is lost.
      if (!sent) session.setDraft((session.view.draft + " " + text).trim());
      return sent;
    },
    stop: () => session.stop(),
    nameOf: (id) => nameIn(last())(id),
  };
}
