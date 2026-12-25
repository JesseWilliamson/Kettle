// Reads and changes the pathway stored in a chat. A pathway lives inside its
// chat's document, so the chat's compare-and-swap covers it and deleting the
// chat deletes it. Knows nothing of routes, S3 or the model API: a route
// handler calls mark(), the chat turn calls arrive() and asked(), and the tool
// loop runs tools.
import { Invalid } from "./invalid.ts";
import { askedAbout, changePathway, createPathway, goTo, jumpText, markPiece, pathwayText, publicPathway, type InGraph } from "./model.ts";
import { START, START_TOOL, UPDATE, UPDATE_TOOL } from "./tools.ts";
import type { Evidence, Mark, Pathway, StoredPathway } from "./types.ts";

type Chat<M> = { id: string; messages: M[]; pathway?: StoredPathway };
export type PathwayEvent = { type: "pathway"; pathway: Pathway; map?: string };
export type TurnContext = {
  account: string;
  chatId: string;
  emit: (event: PathwayEvent) => void;
  /** Fields to store on the reply; `map` is set where the map changed shape. */
  reply: { map?: string };
};
export type Dependencies<M> = {
  chats: {
    /** Compare-and-swap: change runs again on every retry. Null when the chat is gone. */
    update(account: string, id: string, change: (chat: Chat<M>) => Chat<M>): Promise<Chat<M> | null>;
  };
  graph: { read(account: string): Promise<{ nodes: Record<string, { provenance: { source: string }[] }> }> };
  /** The chat's answered questions, judged by the rule the graph uses. */
  evidence: (messages: M[]) => Evidence[];
};

export function createPathways<M>({ chats, graph, evidence }: Dependencies<M>) {
  async function save(account: string, chatId: string, change: (pathway: StoredPathway | undefined, answers: Evidence[]) => StoredPathway | undefined) {
    const chat = await chats.update(account, chatId, (chat) => ({ ...chat, pathway: change(chat.pathway, evidence(chat.messages)) }));
    if (!chat) throw new Invalid("This chat no longer exists. Start a new chat.");
    return chat.pathway!;
  }
  // The graph is only read when the input names propositions.
  async function inGraph(account: string, input: unknown): Promise<InGraph> {
    if (!JSON.stringify(input ?? null).includes('"n_')) return {};
    const { nodes } = await graph.read(account);
    const known = Object.keys(nodes);
    return { known: new Set(known), fromChats: new Set(known.filter((id) => nodes[id].provenance.some((p) => p.source.startsWith("chat:")))) };
  }
  // Tells the app, and leaves a line in the reply where the map changed shape.
  function tell(ctx: TurnContext, pathway: StoredPathway, map?: string) {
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
  async function arrive(account: string, chat: Chat<M>, jump: unknown, emit: TurnContext["emit"]): Promise<string> {
    if (!chat.pathway) return "";
    const has = (pathway?: StoredPathway) => typeof jump === "string" && !!pathway?.pieces.some((p) => p.id === jump);
    if (!has(chat.pathway)) return pathwayText(chat.pathway);
    const pathway = await save(account, chat.id, (current) => (current && has(current) ? goTo(current, jump as string) : current));
    emit({ type: "pathway", pathway: publicPathway(pathway) });
    return pathwayText(pathway) + (has(pathway) ? "\n" + jumpText(pathway, jump as string) : "");
  }
  /**
   * A question was asked: moves to its piece and settles what it says is
   * shown. Resolves to the piece, to store with the question.
   */
  async function asked(ctx: TurnContext, chat: Chat<M>, input: { piece?: unknown; shown?: unknown }): Promise<string | null> {
    if (!input.piece && !input.shown) return null;
    let piece: string | null = null;
    let changed = false;
    const pathway = await save(ctx.account, chat.id, (current, answers) => {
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
      async run(input: Record<string, any>, ctx: TurnContext) {
        const about = await inGraph(ctx.account, input);
        const pathway = await save(ctx.account, ctx.chatId, (current, answers) => {
          if (current && !input.replace)
            throw new Invalid(
              `This chat already has the pathway "${current.topic}". Change it with ${UPDATE}. For a different topic, suggest a new chat, or set replace if they want to drop this one.`,
            );
          return createPathway(input, { ...about, answers });
        });
        tell(ctx, pathway, "Mapped out " + pathway.topic);
        return "The user now sees this map above your reply.\n\n" + pathwayText(pathway);
      },
      label: (input: Record<string, any>) => ({ label: "Mapped out the topic", detail: input.topic }),
    },
    {
      ...UPDATE_TOOL,
      async run(input: Record<string, any>, ctx: TurnContext) {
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
  return { tools, mark, arrive, asked };
}
