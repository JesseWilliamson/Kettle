// A chat as the other side of a conversation (conversation.ts), and what is read
// aloud of its replies.
import { chatPad, drawings } from "@/lib/draw/pads";
import { entriesOf } from "@/lib/interactive/split";
import { leftOut, plots, takeAlong } from "@/lib/plot/drafts";
import type { LocalMessage, Session } from "@/lib/sessions";
import { lookup } from "@/lib/store";
import { listenIn } from "@/lib/timeline/pointer";
import { readFrom, readNoMore } from "@/lib/timeline/reader";
import { askFidelity, prepareMoments, takeMoments } from "@/lib/timeline/shoot";
import { keepNoStates, keepStates } from "@/lib/timeline/states";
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
      const [board, plot] = [drawings.state(pad()), plots.state(pad())];
      const scene = drawings.live()?.scene() ?? board.draft?.scene ?? [];
      readFrom(scene);
      keepStates(pad(), { scene, sent: board.sent }, { plot: plots.ahead(pad())?.plot ?? plot.draft?.plot, sent: plot.sent });
      askFidelity();
      const off = session.subscribe(changed);
      return () => {
        session.aloud = false;
        session.shows = undefined;
        listenIn();
        readNoMore();
        keepNoStates();
        off();
      };
    },
    soon(words) {
      const pad = chatPad(session.view.chatId);
      prepareMoments(pad, words, leftOut(pad));
    },
    async send(text, words) {
      // What is attached, drawn and plotted goes along, as it does with typed messages.
      // What is being typed stays.
      const pad = chatPad(session.view.chatId);
      const [along, moments] = await Promise.all([takeAlong(pad), takeMoments(pad, words, leftOut(pad))]);
      const sent = session.send(text, undefined, { ...along, spoken: true, words, moments });
      // Nothing that was said is lost.
      if (!sent) session.setDraft((session.view.draft + " " + text).trim());
      return sent;
    },
    stop: () => session.stop(),
    nameOf: (id) => nameIn(last())(id),
  };
}
