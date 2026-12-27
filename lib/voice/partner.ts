// A chat as the other side of a conversation (conversation.ts).
import { chatPad, clearDraft } from "@/lib/draw/pads";
import { entriesOf } from "@/lib/interactive/split";
import { takeAlong } from "@/lib/plot/drafts";
import type { Session } from "@/lib/sessions";
import { lookup } from "@/lib/store";
import type { Partner } from "./conversation";

export function partnerOf(session: Session): Partner {
  /** The last reply asked for from this page. Stored ones have no key. */
  const last = () => {
    const message = session.view.messages.at(-1);
    return message?.role === "assistant" && message.key ? message : undefined;
  };
  const shown = () => {
    const reply = last();
    return [...(reply?.pages ?? entriesOf(reply?.interactives)).filter((p) => p.state === "ready"), ...(reply?.diagrams ?? []), ...(reply?.sketches ?? []).map(({ id, alt }) => ({ id, title: alt }))];
  };
  return {
    chat: () => session.view.chatId ?? undefined,
    reply() {
      const reply = last();
      return (
        reply && {
          key: reply.key!,
          text: reply.text,
          // Its question can be answered once the chat is free again.
          streaming: reply.state === "streaming" || session.view.busy,
          failed: reply.state === "error",
          shown: shown().map((s) => s.id),
          question: reply.question,
        }
      );
    },
    busy: () => session.view.busy,
    subscribe(changed) {
      session.aloud = true;
      const off = session.subscribe(changed);
      return () => {
        session.aloud = false;
        off();
      };
    },
    async send(text) {
      // What is attached, drawn and plotted goes along, as it does with typed messages.
      // What is being typed stays.
      const pad = chatPad(session.view.chatId);
      const along = await takeAlong(pad);
      const sent = session.send(text, undefined, { ...along, spoken: true });
      if (sent && along.drawn) clearDraft(pad);
      // Nothing that was said is lost.
      if (!sent) session.setDraft((session.view.draft + " " + text).trim());
      return sent;
    },
    stop: () => session.stop(),
    nameOf: (id) => (id[0] === "n" ? lookup(id)?.name : shown().find((s) => s.id === id)?.title),
  };
}
