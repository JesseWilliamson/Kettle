// Adding a proposition to the graph from the chat (cloud/TEACHER.md): when the
// person asks for it, has followed an explanation of something they were
// missing, or shows a gap in an ordinary message. It never counts as
// understood; the first right answer about it does that (memory.ts).
import type { Added } from "@/lib/schema/chat";
import type { ChatFeature, ToolContext } from "./ai";
import { newId } from "./chats";
import { Invalid } from "./errors";
import { META } from "./extract";
import { alike, identity, idsIn, isNodeId, type createGraph } from "./graph";
import { demonstrated, type Memory } from "./memory";

const ADD = "add_proposition";
/** Per reply. */
const MOST = 3;
const LINKS = 5;
const SIMILAR = 4;
const TRIES = 4;
// As alike as this to something they deleted, it is taken for the same idea.
const SAME = 0.85;

const ids = (description: string) => ({ type: "array", items: { type: "string" }, description });
const TOOL = {
  name: ADD,
  description:
    "Add one proposition to the user's knowledge graph without asking a question first, or mark one that is there already. It reads as not shown yet, at 0 % or low, until they answer a question about it right. The app shows under your reply that it was added, with a way to remove it. If the graph has something similar, nothing is added and you are asked to compare.",
  strict: true,
  inputSchema: {
    type: "object",
    properties: {
      why: {
        type: "string",
        enum: ["asked", "followed", "missing"],
        description:
          "asked: they asked for it to be kept. followed: you explained something they were missing, and what they wrote shows that they followed. missing: what they just wrote in an ordinary message shows plainly that they lack or misunderstand the idea.",
      },
      name: { type: "string", description: "A headword of one to six words, usually a noun phrase, at most 80 characters." },
      statement: {
        type: "string",
        description:
          "The idea as one true, self-contained claim about the world, in standard terms, with the conditions that make it true and mathematics in LaTeX. Never the mistake, and nothing about the user or this chat. At most 1,000 characters.",
      },
      same_as: { type: "string", description: "Id of the proposition in the graph that already says this, if there is one." },
      different_from: ids("Ids of similar propositions you were shown that say something else."),
      supports: ids("Ids of propositions in the graph that follow from this one, given ordinary background knowledge. Only from search results. Usually empty."),
      follows_from: ids("Ids of propositions in the graph that together entail this one. Only from search results. Usually empty."),
    },
    required: ["why", "name", "statement"],
    additionalProperties: false,
  },
};

const PROMPT = `Adding a proposition yourself

add_proposition puts an idea in their graph without a question first. It counts as not shown yet until they answer a question about it.
- When they ask to keep an idea ("make it a proposition", "save that"), add it at once, in this turn. Don't ask a question first or tell them to answer one. Work out from the chat which idea they mean, and state it precisely and in full.
- When you've just explained an idea they were missing and they show that they followed ("oh, that makes sense, so it's because…"), add it without being asked, if it is worth coming back to. Thanks or "ok" alone doesn't show it.
- When an ordinary message of theirs, not an answer to a question of yours, plainly shows that they lack or misunderstand an idea, explain it, and add it as missing. Not for a slip, a word that looks misheard, a question they ask, "I don't know", or a gap you only suspect. After an answer to your question the app does this by itself, so don't.
- State the idea they need, at the level it belongs: about fractions, not about this triangle. Only what is true: if what they want to keep is wrong, say so and offer the right version.
- Never add what would give away a question they haven't answered yet, and don't ask, in the same turn, a question that the proposition answers.
- One idea at a time, and rarely: most turns add nothing. Afterwards say so in a few words at most. You can come back to it later with a question that has its id in tests.`;

type Graph = Pick<ReturnType<typeof createGraph>, "read" | "mergeAgainst">;
const text = (value: unknown, what: string, max: number) => {
  if (typeof value !== "string" || !value.trim()) throw new Invalid(what + " is empty.");
  if (value.trim().length > max) throw new Invalid(`${what} has ${value.trim().length} characters; keep it to ${max}.`);
  return value.trim();
};

export function addingFeature({ graph, memory, now = () => new Date() }: { graph: Graph; memory: Pick<Memory, "record" | "read">; now?: () => Date }): ChatFeature {
  async function add(input: Record<string, unknown>, ctx: ToolContext) {
    const { why } = input;
    if (why !== "asked" && why !== "followed" && why !== "missing") throw new Invalid("why must be asked, followed or missing.");
    const name = text(input.name, "The name", 80);
    const statement = text(input.statement, "The statement", 1000);
    if (META.some((re) => re.test(statement))) throw new Invalid("State the idea itself, without the user, this chat or what was said in it.");
    const before = ctx.reply.added ?? [];
    if (before.length >= MOST) throw new Invalid(`At most ${MOST} propositions can be added with one reply.`);
    const list = (key: string) => [...new Set(Array.isArray(input[key]) ? (input[key] as unknown[]) : [])].filter(isNodeId);
    const same = typeof input.same_as === "string" ? input.same_as.trim() : "";
    const others = new Set(list("different_from"));
    const how = why === "missing" ? "gap" : "told";
    const at = now().toISOString();
    // The reply gets its id now, so that the proposition can say where it is from.
    const messageId = (ctx.reply.id ??= newId("m_"));
    for (let i = 0; i < TRIES; i++) {
      const current = await graph.read(ctx.account);
      const { nodes, removed } = current;
      const has = (id: string) => Object.hasOwn(nodes, id);
      if (same && !has(same)) throw new Invalid("No proposition has the id " + JSON.stringify(same) + ". Leave same_as out unless a result showed it.");
      const similar = same ? [] : alike(statement, Object.values(nodes));
      // The same words are the same proposition: the merge sees to it.
      const exact = similar.some((n) => identity(n.statement) === identity(statement));
      const undecided = exact ? [] : similar.filter((n) => !others.has(n.id)).slice(0, SIMILAR);
      if (undecided.length)
        return {
          added: false,
          similar: undecided.map(({ id, name, statement }) => ({ id, name, statement })),
          next: "Nothing was added yet. If one of these says the same, call again with its id in same_as. If not, call again with all their ids in different_from.",
        };
      // They took it out. Only they can put it back.
      if (why !== "asked" && !same && alike(statement, removed, SAME).length)
        throw new Invalid("They removed this from their graph, so it stays out unless they ask for it.");
      const chain = (premises: string[], conclusion: string) => ({ premises, conclusion, messageId, how, at });
      const premises = list("follows_from").filter(has).slice(0, LINKS);
      const chains = [
        ...list("supports").filter(has).slice(0, LINKS).map((id) => chain(["p1"], id)),
        ...(premises.length ? [chain(premises, "p1")] : []),
      ];
      const merged = await graph.mergeAgainst(
        ctx.account,
        {
          propositions: [{ id: "p1", name, statement, aliases: [], messageId, how, at }],
          chains,
          links: same ? [{ id: "p1", linkTo: same }] : [],
          origin: { source: "chat:" + ctx.chatId },
        },
        idsIn(current),
      );
      // Something was added meanwhile, perhaps the same idea from an answer.
      if (!merged) continue;
      const id = merged.ids.p1;
      if (!id) throw new Invalid("They removed this from their graph, so it stays out unless they ask for it.");
      const was = nodes[id];
      const known = was && demonstrated(was, (await memory.read(ctx.account)).nodes[id]?.reviews);
      // Something they had shown before goes down as a wrong answer would take it.
      if (known && how === "gap")
        await memory.record(ctx.account, [{ node: id, review: { chat: ctx.chatId, message: "said:" + messageId, at, grade: 1 } }]);
      const added: Added = { id, name: was?.name ?? name, how, ...(was ? { had: true } : {}) };
      ctx.reply.added = [...before.filter((a) => a.id !== id), added];
      ctx.emit({ type: "added", added });
      return {
        added: true,
        id,
        name: added.name,
        ...(was ? { already: known ? "It was in their graph, and they have shown before that they understand it." : "It was in their graph already." } : {}),
        next: "The app shows this under your reply, so mention it in a few words at most.",
      };
    }
    throw new Invalid("The graph is busy. Try once more.");
  }
  return {
    prompt: PROMPT,
    tools: [
      {
        ...TOOL,
        run: add,
        label: (_input, output) => {
          const done = output as { added?: boolean; name?: string; already?: string } | undefined;
          return done?.added ? { label: done.already ? "Marked in the graph" : "Added to the graph", detail: done.name } : { label: "Compared with the graph" };
        },
      },
    ],
  };
}
