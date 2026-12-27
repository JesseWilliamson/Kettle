// Learning pathways as a feature of the chat (cloud/PATHWAYS.md). A pathway
// lives inside its chat's document, so the chat's compare-and-swap covers it and
// deleting the chat deletes it.
import type { ChatEvent } from "@/lib/schema/chat";
import type { Provenance } from "@/lib/schema/graph";
import { isShort } from "@/lib/practice/evidence";
import { fromAnswers, type Recall } from "../schema/knowledge";
import { MAPPED_OUT, type Mark, type Pathway } from "@/lib/schema/pathway";
import type { ChatFeature, ToolContext } from "./ai";
import type { createChats, StoredChat, StoredMessage } from "./chats";
import { Invalid } from "./errors";
import { mayShow } from "./extract";
import {
  askedAbout,
  changePathway,
  createPathway,
  goTo,
  jumpText,
  markPiece,
  pathwayText,
  publicPathway,
  type Evidence,
  type InGraph,
  type StoredPathway,
} from "./pathways";
import { PATHWAY_PROMPT, START, START_TOOL, UPDATE, UPDATE_TOOL, withPathway } from "./pathway-tools";
import { answeredExchanges } from "./teacher";

const evidence = (messages: StoredMessage[]): Evidence[] =>
  answeredExchanges(messages).map((x) => ({ question: x.asked.id, piece: x.asked.piece, counts: mayShow(x) }));

export function createPathways({
  chats,
  graph,
  recall = async () => ({}),
}: {
  chats: Pick<ReturnType<typeof createChats>, "update">;
  graph: { read(account: string): Promise<{ nodes: Record<string, { provenance: Provenance[] }> }> };
  /** How the last answer on each proposition went, and what that rests on. */
  recall?: (account: string) => Promise<Record<string, Partial<Recall>>>;
}) {
  async function save(account: string, chatId: string, change: (pathway: StoredPathway | undefined, answers: Evidence[]) => StoredPathway | undefined) {
    const chat = await chats.update(account, chatId, (chat) => ({ ...chat, pathway: change(chat.pathway, evidence(chat.messages)) }));
    if (!chat) throw new Invalid("This chat no longer exists. Start a new chat.");
    return chat.pathway!;
  }
  // The graph is only read when the input names propositions.
  async function inGraph(account: string, input: unknown): Promise<InGraph> {
    if (!JSON.stringify(input ?? null).includes('"n_')) return {};
    const [{ nodes }, tested] = await Promise.all([graph.read(account), recall(account)]);
    const known = Object.keys(nodes);
    // Wherever it began, it counts once an answer showed it, until one gets it
    // wrong. One that only came up in a chat, as a gap or explained, doesn't,
    // nor does one known from short questions in practice only.
    const practised = ({ basis }: Partial<Recall> = {}) => !!basis && !isShort(basis);
    const shown = known.filter((id) => (nodes[id].provenance.some(fromAnswers) || practised(tested[id])) && tested[id]?.last !== 1);
    return { known: new Set(known), shown: new Set(shown) };
  }
  // Tells the app, and leaves a line in the reply where the map changed shape.
  function tell(ctx: ToolContext, pathway: StoredPathway, map?: string) {
    if (map) ctx.reply.map = map;
    ctx.emit({ type: "pathway", pathway: publicPathway(pathway), ...(map ? { map } : {}) });
  }

  /** The user marks a piece known or skipped, or takes that back with null. */
  async function mark(account: string, chatId: string, piece: string, value: Mark | null): Promise<Pathway> {
    return publicPathway(
      await save(account, chatId, (pathway) => {
        if (!pathway) throw new Invalid("This chat has no pathway.");
        return markPiece(pathway, piece, value);
      }),
    );
  }
  /**
   * The pathway part of a turn's context, after moving to the piece the user
   * jumped to, if any. A piece that has gone since is ignored: their message
   * still names it. Empty for a chat without a pathway.
   */
  async function arrive(account: string, chat: StoredChat, jump: unknown, emit: (event: ChatEvent) => void): Promise<string> {
    if (!chat.pathway) return "";
    const has = (pathway?: StoredPathway) => typeof jump === "string" && !!pathway?.pieces.some((p) => p.id === jump);
    if (!has(chat.pathway)) {
      // Another tab, or a reply that was stopped, may have changed it since.
      emit({ type: "pathway", pathway: publicPathway(chat.pathway) });
      return pathwayText(chat.pathway);
    }
    const pathway = await save(account, chat.id, (current) => (current && has(current) ? goTo(current, jump as string) : current));
    emit({ type: "pathway", pathway: publicPathway(pathway) });
    return pathwayText(pathway) + (has(pathway) ? "\n" + jumpText(pathway, jump as string) : "");
  }
  /**
   * A question was asked: moves to its piece and settles what it says is
   * shown. Resolves to the piece, to store with the question.
   */
  async function asked(ctx: ToolContext, input: Record<string, unknown>): Promise<string | null> {
    if (!input.piece && !input.shown) return null;
    let piece: string | null = null;
    let changed = false;
    const pathway = await save(ctx.account, ctx.chatId, (current, answers) => {
      piece = null;
      changed = false;
      if (!current) return current;
      const result = askedAbout(current, input, answers);
      piece = result.piece;
      changed = result.pathway !== current;
      return result.pathway;
    });
    if (changed) tell(ctx, pathway);
    return piece;
  }

  const tools = [
    {
      ...START_TOOL,
      async run(input: Record<string, unknown>, ctx: ToolContext) {
        const about = await inGraph(ctx.account, input);
        const pathway = await save(ctx.account, ctx.chatId, (current, answers) => {
          if (current && !input.replace)
            throw new Invalid(
              `This chat already has the pathway "${current.topic}". Change it with ${UPDATE}. For a different topic, suggest a new chat, or set replace if they want to drop this one.`,
            );
          return createPathway(input, { ...about, answers });
        });
        tell(ctx, pathway, MAPPED_OUT + pathway.topic);
        return "The user now sees this map in the chat.\n\n" + pathwayText(pathway);
      },
      label: (input: Record<string, unknown>) => ({ label: "Mapped out the topic", detail: input.topic as string }),
    },
    {
      ...UPDATE_TOOL,
      async run(input: Record<string, unknown>, ctx: ToolContext) {
        const about = await inGraph(ctx.account, input);
        let note = "";
        const pathway = await save(ctx.account, ctx.chatId, (current, answers) => {
          if (!current) throw new Invalid(`This chat has no pathway yet. Use ${START} to make one.`);
          const result = changePathway(current, input, { ...about, answers });
          note = result.note;
          return result.pathway;
        });
        tell(ctx, pathway, note && note[0].toUpperCase() + note.slice(1));
        return "Done.\n\n" + pathwayText(pathway);
      },
      label: () => ({ label: "Updated the pathway" }),
    },
  ];
  const feature: ChatFeature = {
    prompt: PATHWAY_PROMPT,
    tools,
    questionTool: withPathway,
    check({ jump }) {
      if (jump != null && typeof jump !== "string") throw new Invalid("jump must be a piece's id.");
    },
    async begin({ account, chat, input, emit }) {
      const context = await arrive(account, chat, input.jump, emit);
      return context ? { context } : undefined;
    },
    async asked(ctx, input) {
      const piece = await asked(ctx, input);
      return piece ? { piece } : undefined;
    },
  };
  return { feature, mark };
}
