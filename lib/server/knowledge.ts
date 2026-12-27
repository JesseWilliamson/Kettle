// What is known about each proposition, put together: where it came from, how
// well the person knows it and what is disputed about it (cloud/GRAPH.md). The
// app shows it, and the teacher, the pathways and agents are told it. Also the
// teacher's side of testing: a question says which propositions it tests, so a
// wrong answer counts for the right ones.
import type { Knowledge, Proposition } from "@/lib/schema/graph";
import { fromAnswers, originOf, type Dispute, type Recall } from "../schema/knowledge";
import { restsOn } from "@/lib/practice/words";
import type { ChatFeature } from "./ai";
import type { StoredChat } from "./chats";
import type { Checks } from "./checks";
import type { createGraph } from "./graph";
import { isNodeId } from "./graph";
import { failed, testedIn, type Memory } from "./memory";
import { answeredExchanges } from "./teacher";

const MAX_TESTS = 3;
/** Answers are read within a minute or so, and one that failed with the next, so no more of them can be news. */
const RECENT = 5;

/** A proposition's facts for Claude and for agents. */
export function facts(node: Pick<Proposition, "id" | "provenance">, { recall, disputes }: Pick<Knowledge, "recall" | "disputes">) {
  const known: Recall | undefined = recall[node.id];
  const rests = known && restsOn(known);
  const disputed: Dispute | undefined = disputes[node.id]?.[0];
  return {
    provenance: {
      notes: "their notes",
      answers: "their answers",
      both: "their notes and their answers",
      chat: "a chat where it came up" + (known?.answers && !known.unshown ? "" : "; they haven't shown that they understand it"),
    }[originOf(node.provenance)],
    recall:
      known?.unshown === "gap"
        ? "0 %: a gap. They showed that they don't have this idea, and haven't shown since that they do"
        : known?.unshown === "told"
          ? "low: it was explained to them and they followed, but they haven't been tested on it"
          : known
            ? Math.round(known.now * 100) + " %" + (rests ? ", " + rests : "")
            : "not tested yet",
    ...(known?.testedAt ? { lastTested: known.testedAt.slice(0, 10) + (known.last === 1 ? ", and got it wrong" : ", and got it right") } : {}),
    ...(disputed ? { disputed: disputed.reason + (disputed.correction ? " Suggested wording: " + disputed.correction : "") } : {}),
  };
}

const PROMPT = `What the graph knows about them

search_graph and get_proposition say, for every proposition:
- provenance: whether it came from their notes, their answers, or both, or only came up in a chat. A note shows what they wrote down or imported, never what they understand.
- recall: the chance that they would recall it now, worked out from every answer that tested it and falling with time. "not tested yet" means nobody knows. "0 %: a gap" means they lacked or misunderstood the idea and haven't shown yet that they have it now. "low" means it was explained and they followed, no more. It isn't the confidence they give with an answer, which is only how sure they felt.
- lastTested: when, and how it went.
- disputed: a fact check found a problem with it, and what. read_source says the same about claims in a note, also those left out of the graph because they are wrong.

Use them to choose what to ask and where to begin:
- A proposition from their notes that they have been tested on is worth exactly as much as one that began in a chat. One that hasn't been tested is a good thing to ask about when it matters to what you're teaching; don't assume they know it, and don't tell them they do.
- Build on what they would likely recall. Check what has faded, or what they last got wrong, before you build on it.
- A gap is there to be repaired. When what you're teaching rests on one, repair it first: find out how they see it now, teach it from where that goes wrong, then check it with a question that has its id in tests, because only a right answer ends it. When they attach one, that is what they've come for. Speak of the idea, not of a gap, a list or a mistake they once made.
- One that is low is worth a question at the next natural moment, with its id in tests.
- Never teach a disputed claim as true or ask a question whose right answer depends on it. If it comes up, say what is in doubt and why. They may have kept their wording on purpose; that doesn't make it right.
- When they want to review without naming a topic, or ask what they are forgetting, begin with list_fading, which goes through the whole graph.
- These figures are for you. Mention them only when the person asks how well they know something, in plain words, and don't propose reviewing something only because its figure is low.
- When a question tests propositions that are in the graph, put their ids in its tests field, so that the answer counts for them. Look for them with search_graph before you ask about something they have notes on or have studied before.

What the app has recorded from their latest answers in this chat comes with their next message, by id: what an answer showed they understand, and gaps. So you can cite those, and put a gap's id in tests when you come back to it, without searching first. It is for you: don't mention it or comment on it.`;

/** The question tools with a field for what the question tests. */
function withTests(tool: any) {
  const copy = structuredClone(tool);
  copy.input_schema.properties = {
    ...copy.input_schema.properties,
    tests: {
      type: "array",
      items: { type: "string" },
      description:
        "Ids, from search_graph, of the one to three propositions someone must understand to answer this. A wrong answer counts against them, so leave out what is only related. Leave it out when none are in the graph.",
    },
  };
  return copy;
}

export function createKnowledge({
  graph,
  memory,
  checks,
}: {
  graph: Pick<ReturnType<typeof createGraph>, "read">;
  memory: Pick<Memory, "recall" | "record">;
  checks: Pick<Checks, "overview">;
}) {
  const recall = async (account: string) => memory.recall(account, (await graph.read(account)).nodes);
  async function read(account: string): Promise<Knowledge & { backfilled: boolean }> {
    const [remembered, checked] = await Promise.all([recall(account), checks.overview(account)]);
    return { ...remembered, ...checked };
  }
  /** What was read from their answers here and hasn't been told. Names are enough: the teacher has just assessed those answers. */
  async function recorded(account: string, { id, messages }: Pick<StoredChat, "id" | "messages">) {
    const read = new Set(answeredExchanges(messages).slice(-RECENT).flatMap((x) => (x.reply ? [x.asked.id] : [])));
    if (!read.size) return "";
    const told = (node: string) => messages.some((m) => m.context?.includes(node) || m.tests?.includes(node) || m.added?.some((a) => a.id === node));
    const lines = Object.values((await graph.read(account)).nodes).flatMap(({ id: node, name, provenance }) => {
      const here = provenance.filter((p) => p.source === "chat:" + id && read.has(p.messageId ?? ""));
      return !here.length || told(node) ? [] : `- ${node} ${name}: ${here.some(fromAnswers) ? "they showed that they understand it" : "a gap"}`;
    });
    return lines.length ? "Recorded in their graph from their answers in this chat:\n" + lines.join("\n") : "";
  }
  const feature: ChatFeature = {
    prompt: PROMPT,
    questionTool: withTests,
    async begin({ account, chat }) {
      // A turn goes on without it.
      const context = await recorded(account, chat).catch((e) => console.error("recorded", e?.name, e?.message));
      return context ? { context } : undefined;
    },
    async asked({ account }, { tests }) {
      const ids = [...new Set(Array.isArray(tests) ? tests : [])].filter(isNodeId);
      if (!ids.length) return;
      const { nodes } = await graph.read(account);
      const real = ids.filter((id) => Object.hasOwn(nodes, id)).slice(0, MAX_TESTS);
      return real.length ? { tests: real } : undefined;
    },
    // A wrong pick or "I don't know" needs nobody to read it. The rest is
    // graded once the extractor has (extract.ts).
    async answered(account, chat) {
      const last = answeredExchanges(chat.messages).at(-1);
      if (!last || !failed(last) || !last.asked.tests?.length) return;
      const at = chat.messages.indexOf(last.asked);
      const { nodes } = await graph.read(account);
      await memory.record(account, testedIn({ id: chat.id, messages: chat.messages.slice(at) }, nodes));
    },
  };
  return { read, recall, feature };
}
