// Review (cloud/PRACTICE.md): what a day asks for, how far that is, and the
// chats it is done in. A review is a chat like any other whose learning plan is
// made here, without a model, from what the person is likely least sure of. What
// the teacher is told about it goes along with their messages.
import { dueBy, plan, planAbout, type Candidate, type Step } from "@/lib/review/choose";
import { dayBefore } from "@/lib/review/days";
import { joined } from "@/lib/pathway";
import type { Chat } from "@/lib/schema/chat";
import type { Chain, Proposition } from "@/lib/schema/graph";
import type { Dispute, Recall } from "@/lib/schema/knowledge";
import { noteOrigin } from "@/lib/schema/notes";
import { MAPPED_OUT } from "@/lib/schema/pathway";
import type { Review, Today } from "@/lib/schema/review";
import type { ChatFeature } from "./ai";
import type { Checks } from "./checks";
import type { createChats, StoredReview } from "./chats";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { Invalid } from "./errors";
import { isNodeId, type createGraph } from "./graph";
import { facts } from "./knowledge";
import { answersIn, fadesAt, scheduler, type Memory, type MemoryDoc, type Scheduler } from "./memory";
import type { createNotes } from "./notes";
import { createPathway, LIMITS, suggest, type StoredPathway } from "./pathways";
import { publicChat } from "./public";

const DAY = 24 * 60 * 60 * 1000;
/** Days that are kept: more than the year that is shown. */
const KEPT = 400;

type Known = {
  nodes: Record<string, Proposition>;
  chains: Record<string, Chain>;
  recall: Record<string, Recall>;
  memory: Pick<MemoryDoc, "nodes">;
  disputes: Record<string, Dispute[]>;
};
type Doc = {
  version: 1;
  /** The day last looked at and what it asks for, fixed then so that it doesn't grow while they work. */
  day?: string;
  goal: string[];
  /** Days on which that was done, and days on which nothing was due. */
  days: Record<string, "closed" | "free">;
  /** Today's review chat. */
  chat?: string;
};

// Choosing ------------------------------------------------------------------

/** Everything that may be asked about. What a fact check disputes isn't, unless they kept it on purpose. */
export function candidates({ nodes, chains, recall, memory, disputes }: Known, fsrs: Scheduler): Candidate[] {
  const rests = new Map<string, Set<string>>();
  const carries = new Map<string, Set<string>>();
  const add = (to: typeof rests, key: string, id: string) => to.set(key, (to.get(key) ?? new Set()).add(id));
  for (const { premises, conclusion } of Object.values(chains))
    for (const premise of premises)
      if (premise !== conclusion) {
        add(rests, conclusion, premise);
        add(carries, premise, conclusion);
      }
  return Object.values(nodes)
    .filter(({ id }) => !isDisputed(disputes[id]))
    .map(({ id, provenance }) => {
      const reviews = memory.nodes[id]?.reviews ?? [];
      const known = recall[id];
      // Having it explained, or finding that it is missing, counts as meeting it.
      const met = [...reviews.map((r) => r.at), ...provenance.flatMap((p) => (p.how && p.at ? [p.at] : []))].map(Date.parse);
      return {
        id,
        missed: reviews.length - 1 - reviews.findLastIndex((r) => r.grade !== 1),
        topics: [...new Set(provenance.map((p) => p.source))],
        rests: [...(rests.get(id) ?? [])],
        carries: carries.get(id)?.size ?? 0,
        ...(known ? { chance: known.now } : {}),
        ...(known?.unshown ? { unshown: known.unshown } : {}),
        ...(met.length ? { asked: Math.max(...met) } : {}),
        ...(reviews.length ? { fades: fadesAt(reviews, fsrs) } : {}),
      };
    });
}
const isDisputed = (disputes?: Dispute[]) => !!disputes?.some((d) => !d.dismissed);

// The plan in words ---------------------------------------------------------

const SMALL = new Set("about also between does each every from have into only other some such than that their them then there these they this those what when where which will with".split(" "));
/** Words that carry meaning, by their beginnings, so that "divides" is "dividing". */
const words = (text: string) => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => /\p{N}/u.test(w) || (w.length > 3 && !SMALL.has(w))).map((w) => w.slice(0, 5)));
/** Whether a proposition's name says what it states. Then it would answer the question about it. */
export function tells(name: string, statement: string) {
  const [says, claim] = [words(name), words(statement)];
  if (/[=<>≤≥≈\d]/.test(name)) return true;
  const both = [...claim].filter((w) => says.has(w)).length;
  return both > 1 && both >= claim.size / 2;
}
const plain = (text: string) => text.replace(/\s+/g, " ").trim();
/** As many of them as there is room for. */
function fitting(names: string[], room: number) {
  const out: string[] = [];
  for (const name of names) if (joined([...out, name]).length <= room) out.push(name);
  return out;
}
const slug = (text: string) => text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
const several = (n: number) => (n === 1 ? "one idea" : ["", "", "two", "three"][n] + " ideas");

/**
 * The steps as a pathway, with titles that name the ideas without stating
 * them. `sources` names the chats and notes they came from.
 */
export function pathwayOf(steps: Step[], nodes: Record<string, Pick<Proposition, "name" | "statement" | "provenance">>, sources: Map<string, string>) {
  const taken = new Set<string>();
  const only = (text: string, max: number) => {
    let out = text;
    for (let n = 2; taken.has(out.toLowerCase()); n++) out = `${text.slice(0, max - 4)} (${n})`;
    taken.add(out.toLowerCase());
    return out;
  };
  const sourceOf = (id: string) => nodes[id].provenance.flatMap((p) => sources.get(p.source) ?? [])[0];
  const pieces = steps.map(({ of, needs }) => {
    const names = [...new Set(of.filter(({ id }) => !tells(nodes[id].name, nodes[id].statement)).map(({ id }) => plain(nodes[id].name)))];
    const from = of.flatMap(({ id }) => sourceOf(id) ?? [])[0];
    const shown = fitting(names, LIMITS.title);
    const title = only(joined(shown) || plain(from ?? "Something you met earlier").slice(0, LIMITS.title).trim(), LIMITS.title);
    const told = fitting(names, 120);
    const more = of.length - told.length;
    const goal = `Recall, explain and use ${told.length ? joined(told) + (more ? `, and ${several(more)} more` : "") : several(of.length) + (from ? ` from “${plain(from).slice(0, 80)}”` : "")}.`;
    return { title, goal, needs, name: steps.length > 1 ? (shown[0] ?? title) : title };
  });
  const ids = pieces.map(({ title }, i) => slug(title) || "part-" + (i + 1)).map((id, i, all) => (all.indexOf(id) === i ? id : `${id}-${i + 1}`));
  /** One note that all of it came from. A chat has its name in the list already. */
  const common = [...sources].find(([key]) => !key.startsWith("chat:") && steps.length > 1 && steps.every(({ of }) => of.every(({ id }) => nodes[id].provenance.some((p) => p.source === key))))?.[1];
  const topic = plain(common ?? "").slice(0, LIMITS.topic) || joined(fitting(pieces.map((p) => p.name), LIMITS.topic)) || pieces[0].title;
  return { topic, ids, pieces: pieces.map(({ title, goal, needs }, i) => ({ id: ids[i], title, goal, needs: needs.map((n) => ids[n]) })) };
}

// What the teacher is told --------------------------------------------------

const OPENING = "(They pressed Review. They have written nothing: open the lesson.)";
const ABOUT = "This chat is a review.";
const FIRST = `${ABOUT} The app made its pathway from propositions in their graph that they are likely least sure of, listed below under the pieces they belong to. You open the lesson, so write no greeting and don't describe the plan.
- Begin now with one question about the current piece, after a few words at most. Everything you need for it is here, so don't look anything up first.
- Ask before you explain, one idea at a time. Let them bring the idea back from memory, say why it holds, or use it in a case they haven't seen, whichever shows most, and ask harder once it holds. Prefer their own words to a choice of options.
- They can see the pathway's titles and goals. Never ask what one of them already answers, and give away nothing of a statement in the question or the words before it.
- With every question set piece, and put the ids it tests from the list below in tests. A piece is shown once its propositions have been asked and hold; go through them all, one by one or together.
- After an answer say what was right, what was missing and why, briefly. What they missed comes back a few questions later, asked in another way. If they have lost something the rest builds on, teach that first, and change the plan if it no longer fits.
- When every piece is done, say in a sentence or two what holds now and what to come back to. If they want to go on, take what else has faded (list_fading).
- What is said about each proposition is for you. Don't read out figures.`;
const LATER = `${ABOUT} Ask before you explain, one idea at a time.`;

function because({ why, for: other }: StoredReview["about"][string][number], nodes: Known["nodes"]) {
  switch (why) {
    case "under":
      return other && nodes[other] ? `"${nodes[other].name}" rests on it` : "something else rests on it";
    case "missed":
      return "missed last time";
    case "gap":
      return "came up as missing";
    case "told":
      return "explained to them, never asked";
    case "new":
      return "in their notes, never asked";
    case "fading":
      return "asked a while ago";
    case "ahead":
      return "the weakest there is, though not due yet";
    case "chosen":
      return "the one they chose to review";
  }
}

export function createReview({
  s3,
  bucket,
  graph,
  memory,
  checks,
  chats,
  notes,
  now = () => new Date(),
}: {
  s3: Storage;
  bucket: string;
  graph: Pick<ReturnType<typeof createGraph>, "read">;
  memory: Pick<Memory, "read" | "recall">;
  checks: Pick<Checks, "overview">;
  chats: Pick<ReturnType<typeof createChats>, "list" | "get" | "create">;
  notes: Pick<ReturnType<typeof createNotes>, "index">;
  now?: () => Date | number;
}) {
  const time = () => new Date(now()).getTime();
  const document = createDocument<Doc>({ s3, bucket, path: "review/index.json", shape: (doc) => ({ goal: [], days: {}, ...doc, version: 1 }) });

  function clock({ day, since }: { day?: unknown; since?: unknown }): Today {
    // A day of 25 hours is the longest there is; a clock may be a little ahead.
    if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day) || typeof since !== "number" || !(time() - since < 25.5 * 60 * 60 * 1000 && since < time() + 10 * 60 * 1000))
      throw new Invalid("Send the day and when it began.");
    return { day, since };
  }
  async function load(account: string) {
    const [{ nodes, chains }, log, { disputes }] = await Promise.all([graph.read(account), memory.read(account), checks.overview(account)]);
    return { nodes, chains, memory: log, disputes: disputes as Known["disputes"] };
  }
  type Loaded = Awaited<ReturnType<typeof load>>;
  async function piecesOf(account: string, data: Loaded) {
    const [{ recall }, fsrs] = await Promise.all([memory.recall(account, data.nodes), scheduler()]);
    return candidates({ ...data, recall }, fsrs);
  }
  const answeredSince = ({ memory: { nodes } }: Loaded, id: string, since: number) =>
    !!nodes[id]?.reviews.some((r) => Date.parse(r.at) >= since && !r.message.startsWith("said:"));

  /** The day's goal, fixed at the first look, and what is left of it. */
  async function look(account: string, { day, since }: Today, data: Loaded) {
    const there = (id: string) => !!data.nodes[id] && !isDisputed(data.disputes[id]);
    const left = (goal: string[]) => goal.filter((id) => !answeredSince(data, id, since));
    const { day: last = "", goal: fixed } = await document.read(account);
    // With nothing due there is nothing to run away from: what comes in later counts.
    const fresh = last < day || (last === day && !fixed.some(there)) ? dueBy(await piecesOf(account, data), since + DAY) : [];
    const doc = await document.update(account, (doc) => {
      // Someone who travels west has the same day twice.
      if (doc.day && doc.day > day) return doc;
      const goal = doc.day === day && doc.goal.some(there) ? doc.goal : fresh;
      const asked = goal.filter(there);
      const { [day]: was, ...others } = doc.days;
      const is = was === "closed" ? was : !asked.length ? "free" : left(asked).length ? undefined : "closed";
      const days = Object.entries<"closed" | "free">({ ...others, ...(is ? { [day]: is } : {}) }).sort(([a], [b]) => a.localeCompare(b));
      return { ...doc, day, goal, days: Object.fromEntries(days.slice(-KEPT)) };
    });
    const asked = doc.goal.filter(there);
    return { doc, day: doc.day!, goal: asked, left: left(asked) };
  }
  function inARow(days: Doc["days"], today: string) {
    let row = 0;
    for (let day = days[today] ? today : dayBefore(today); days[day]; day = dayBefore(day)) if (days[day] === "closed") row++;
    return row;
  }

  /** How far today's review is. */
  async function today(account: string, input: { day?: unknown; since?: unknown }): Promise<Review> {
    const at = clock(input);
    const data = await load(account);
    const { doc, day, goal, left } = await look(account, at, data);
    return {
      day,
      goal: goal.length,
      done: goal.length - left.length,
      closed: Object.keys(doc.days).filter((d) => doc.days[d] === "closed"),
      row: inARow(doc.days, day),
      answers: answersIn(data.memory).map((t) => Math.floor(Date.parse(t) / 60_000)),
    };
  }

  /** Today's review chat if its plan isn't done, or a new one; one about `node` is always new. */
  async function start(account: string, input: { day?: unknown; since?: unknown; node?: unknown }): Promise<Chat> {
    const { node } = input;
    if (node !== undefined && !isNodeId(node)) throw new Invalid("There is no such proposition.");
    const at = clock(input);
    const data = await load(account);
    if (node && !data.nodes[node]) throw new Invalid("That proposition is no longer in your graph.");
    if (node && isDisputed(data.disputes[node])) throw new Invalid("A fact check found a problem with this one. Settle that in its note first.");
    const { doc, left } = await look(account, at, data);
    const open = !node && doc.chat ? await chats.get(account, doc.chat) : null;
    if (open?.review && Date.parse(open.createdAt) >= at.since && open.pathway && suggest(open.pathway)) return publicChat(open);
    const pieces = await piecesOf(account, data);
    const steps = node ? planAbout(pieces, node) : plan(pieces, left, time());
    if (!steps.length) throw new Invalid("There is nothing to review yet. What you show you understand in a chat, or write in a note, can be reviewed here.");
    const { topic, ids, pieces: given } = pathwayOf(steps, data.nodes, await sourceNames(account));
    const pathway: StoredPathway = createPathway({ topic, pieces: given }, { least: 1 });
    const chat = await chats.create(account, topic, { pathway, review: { about: Object.fromEntries(steps.map(({ of }, i) => [ids[i], of])) } });
    if (!node) await document.update(account, (doc) => ({ ...doc, chat: chat.id }));
    return publicChat(chat);
  }
  async function sourceNames(account: string) {
    const [listed, written] = await Promise.all([chats.list(account), notes.index(account)]);
    return new Map([...listed.map((c) => ["chat:" + c.id, c.title] as const), ...written.map((n) => [noteOrigin(n.id), n.name] as const)]);
  }

  /** What the plan was made of, for the teacher only. */
  async function briefing(account: string, { about }: StoredReview, pathway: StoredPathway) {
    const data = await load(account);
    const { recall } = await memory.recall(account, data.nodes);
    const parts = Object.entries(about).flatMap(([piece, of]) => {
      const lines = of.flatMap((choice) => {
        const node = data.nodes[choice.id];
        if (!node) return [];
        const { provenance, recall: chance, lastTested } = facts(node, { recall, disputes: data.disputes });
        return `- ${node.id} ${node.name}: ${node.statement} (from ${provenance}; recall: ${chance}${lastTested ? "; last tested " + lastTested : ""}; here because ${because(choice, data.nodes)})`;
      });
      return lines.length && pathway.pieces.some((p) => p.id === piece) ? [piece + ":\n" + lines.join("\n")] : [];
    });
    return FIRST + "\n\n" + parts.join("\n");
  }
  const feature: ChatFeature = {
    standsAlone: ({ opens }) => opens === true,
    check({ opens }) {
      if (opens !== undefined && opens !== true) throw new Invalid("opens can only be true.");
    },
    async begin({ account, chat, input }) {
      if (input.opens && !chat.review) throw new Invalid("Write a message first.");
      if (!chat.review || !chat.pathway) return;
      const told = chat.messages.some((m) => m.context?.includes(FIRST));
      return {
        context: told ? LATER : await briefing(account, chat.review, chat.pathway),
        ...(input.opens ? { message: { opens: true as const, ...(chat.messages.some((m) => m.map) ? {} : { map: MAPPED_OUT + chat.pathway.topic }) } } : {}),
      };
    },
    content: async (_account, _chat, messages) => new Map(messages.flatMap((m) => (m.opens ? [[m.id, [{ type: "text" as const, text: OPENING }]]] : []))),
  };
  return { today, start, feature };
}
