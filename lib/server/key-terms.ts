// The technical terms of a chat, which help speech recognition with words such as
// "heteroskedasticity" (cloud/VOICE.md). They leave for another company, so they
// come only from what the page already shows of the chat (publicChat), and there
// only from the teacher's words: never from what the person wrote, their notes,
// or their graph's propositions unless a chat alone put them there. While a
// question is open nothing is added from the graph, where being near it could
// give the answer away. By rules: no model is asked.
import type { Proposition } from "@/lib/schema/graph";
import { marksIn, unmarked } from "@/lib/speech/marks";
import { rank } from "../../dense.mjs";
import type { StoredChat } from "./chats";
import type { createGraph } from "./graph";
import { publicChat } from "./public";

export const MOST_TERMS = 30;
/** What ElevenLabs allows in all; 30 terms stay far below it. */
const MOST_CHARACTERS = 1_000;
/** Words above this rank are known to everyone who types or listens. */
const COMMON = 12_000;
/** And their stems, which are rarer than the words made of them. */
const STEMS = 19_000;
/** Phrases of a language being learnt, which people say in the middle of their own.
    Longer ones are sentences, not terms. */
const PHRASES = 10;
const PHRASE_WORDS = 5;
/** Replies read before the graph is, and after it. */
const NEWEST = 4;
const OLDER = 12;

/** Ordinary, though the ranks don't show it. */
const ORDINARY = new Set(
  "multiply multiplies multiplied multiplying multiplication subtract subtraction divide divides rearrange rephrase straightforward intuition intuitive intuitively tricky puzzle puzzling sanity okay yep nope hmm bonus recap spoiler shortcut shortcuts typo wording tempting notation analogy analogies misconception misconceptions contradiction contradicts takeaway sketch doubling halving tripling".split(" "),
);
/** What a name makes a term with: "Bayes' theorem", "Krebs cycle". */
const NAMED = "theorem|theorems|law|laws|lemma|rule|equation|equations|formula|identity|inequality|cycle|effect|principle|method|test|distribution|series|transform|conjecture|constant|number|numbers|model|matrix|space|algorithm|reaction|force|field|diagram|sequence|product|process|paradox|hypothesis";

/** Prose only: no code, maths, links, ids, tables or phrases of a language being learnt. */
const prose = (markdown: string) =>
  unmarked(markdown, " | ")
    .replace(/```[\s\S]*?(?:```|$)/g, "\n")
    .replace(/\$\$[\s\S]*?(?:\$\$|$)|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$\n]+\$/g, " | ")
    .replace(/`[^`\n]*`/g, " | ")
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/\bhttps?:\/\/\S+|\S+@\S+/g, " | ")
    .replace(/^\s*(?:#{1,6}|[-+>]|\*(?!\*)|\d+[.)])\s+/gm, "")
    .replace(/’/g, "'");
const REFERENCE = /\[\[([a-z]+_[A-Za-z0-9]+)(?:\|[^\]\n]*)?\]\]/g;
const letters = /^\p{L}[\p{L}\p{M}]*(?:[-'][\p{L}\p{M}]+)*'?$/u;

/** Whether it is a form or a joining of ordinary words: "rewording", "leftover". */
function ordinary(word: string): boolean {
  const w = word.toLowerCase().replace(/'s?$/, "");
  if (w.length < 4 || ORDINARY.has(w) || rank(w) < COMMON) return true;
  if (w.includes("-")) return w.split("-").every((part) => part.length < 4 || ordinary(part));
  const known = (stem: string) => stem.length > 2 && rank(stem) < STEMS;
  for (const [ending, instead] of [["ies", "y"], ["ied", "y"], ["ier", "y"], ["ily", "y"], ["es", ""], ["s", ""], ["ed", ""], ["ed", "e"], ["ing", ""], ["ing", "e"], ["er", ""], ["er", "e"], ["est", ""], ["ly", ""], ["ness", ""], ["ful", ""], ["less", ""], ["able", ""], ["able", "e"]]) {
    if (!w.endsWith(ending)) continue;
    const stem = w.slice(0, -ending.length);
    if (known(stem + instead) || ORDINARY.has(stem + instead) || (stem.at(-1) === stem.at(-2) && known(stem.slice(0, -1)))) return true;
  }
  const rest = w.replace(/^(re|un|mis|over|under|non|pre)/, "");
  if (rest !== w && rest.length > 3 && ordinary(rest)) return true;
  // Two everyday words in one.
  for (let i = 3; i <= w.length - 3; i++) if (rank(w.slice(0, i)) < 5_000 && rank(w.slice(i)) < 5_000) return true;
  return false;
}

/** The terms in a text, with how special each is. */
export function termsIn(markdown: string): string[] {
  const text = prose(markdown);
  const plain = text.replace(/[*_]+/g, "");
  const found = new Map<string, { term: string; score: number }>();
  const add = (term: string, score: number) => {
    const clean = term.trim().replace(/\s+/g, " ");
    const key = clean.toLowerCase();
    if (clean.length < 3 || clean.length > 40 || !clean.split(" ").every((w) => letters.test(w))) return;
    const before = found.get(key);
    if (!before) found.set(key, { term: clean, score });
    else before.score = Math.max(before.score, score) + 0.1;
  };
  const words = plain.match(/\p{L}[\p{L}\p{M}'-]*/gu) ?? [];
  const strange = words.filter((w) => !ordinary(w));
  // In a language the ranks don't know every word is strange: only names and
  // what the teacher set in bold count.
  const english = words.length < 20 || strange.length < words.length * 0.3;
  const lower = (w: string) => w[0].toLowerCase() + w.slice(1);
  const starts = new RegExp("(?:^|[.!?:|]\\s+|\\n\\s*)$");
  // Names inside a sentence, with what they name.
  for (const m of plain.matchAll(new RegExp("(?<=[\\p{Ll},;)]\\s)(\\p{Lu}\\p{Ll}[\\p{L}-]*(?:\\s\\p{Lu}\\p{Ll}[\\p{L}-]*)?(?:'s?)?)(\\s(?:" + NAMED + ")\\b)?|(?<![\\p{L}'])(\\p{Lu}\\p{Ll}[\\p{L}-]*(?:\\s\\p{Lu}\\p{Ll}[\\p{L}-]*)?(?:'s?)?\\s(?:" + NAMED + "))\\b", "gu"))) {
    const [whole, name, kind, named] = m;
    if (named || kind) {
      // "By Bayes' theorem" and "The Pythagorean theorem" begin with a capital too.
      const parts = whole.split(" ");
      if (starts.test(plain.slice(0, m.index)) && rank(parts[0].replace(/'s?$/, "")) < 3_000) parts.shift();
      if (parts.length > 1) add(parts.join(" "), 4);
    }
    // ", Ada." is someone being spoken to.
    else if (!/^,\s/.test(plain.slice(m.index - 2)) && !/^[,.!?]/.test(plain.slice(m.index + whole.length))) {
      if (rank(name.replace(/'s?$/, "").split(" ").at(-1)!) > 6_500) add(name.replace(/'s?$/, ""), 2.5);
    } else if (!ordinary(name) && !/[,]\s$/.test(plain.slice(0, m.index))) add(name.replace(/'s?$/, ""), 2);
  }
  // What the teacher set in bold, unless it is a phrase of ordinary words.
  for (const [, bold] of text.matchAll(/\*\*([^*\n]{3,40})\*\*/g)) {
    const parts = bold.trim().replace(/[.:,;!?]+$/, "").split(/\s+/);
    if (parts.length > 4 || (english && parts.every(ordinary))) continue;
    // "The" of a heading isn't part of a term.
    const rest = /^(the|a|an)$/i.test(parts[0]) ? parts.slice(1) : parts;
    add(rest.length && rank(rest[0]) < Infinity && ordinary(rest[0]) ? lower(rest.join(" ")) : rest.join(" "), 3);
  }
  if (english)
    for (const m of plain.matchAll(/\p{L}[\p{L}\p{M}-]*/gu)) {
      const w = m[0].replace(/-+$/, "");
      if (/^\p{Lu}{3,5}$/u.test(w) ? rank(w) < 3_000 : ordinary(w)) continue;
      const first = starts.test(plain.slice(0, m.index));
      // A name at the start of a sentence can't be told from any other word.
      if (/^\p{Lu}\p{Ll}/u.test(w) && !first) continue;
      add(first && /^\p{Lu}\p{Ll}/u.test(w) ? lower(w) : w, rank(w) === Infinity ? 1.5 : 1);
    }
  return [...found.values()].sort((a, b) => b.score - a.score).map(({ term }) => term);
}

/** One spelling for "prime" and "Primes". */
const same = (term: string) => term.toLowerCase().replace(/'s?(?=\s|$)/g, "").replace(/(?<=[^s])s$/, "");

/** What an open question tests: its key, and the propositions it was written for. */
function answerTo(message: StoredChat["messages"][number], nodes: Graph["nodes"]) {
  const { hidden, tests = [], question } = message;
  const known = new Set(words([question!.question, ...(question!.kind === "choice" ? question!.options : [])].join(" ")));
  const key = [JSON.stringify(hidden ?? {}), ...tests.map((id) => (nodes[id] ? [nodes[id].name, nodes[id].statement, ...nodes[id].aliases].join(" ") : ""))].join(" ");
  return new Set(words(key).filter((w) => !known.has(w)));
}
const words = (text: string) => (text.match(/[\p{L}\p{M}]{4,}/gu) ?? []).map((w) => same(w));

type Graph = Pick<Awaited<ReturnType<ReturnType<typeof createGraph>["read"]>>, "nodes" | "chains">;
const fromChat = (node?: Proposition) => !!node?.provenance.length && node.provenance.every((p) => p.source.startsWith("chat:"));

/** At most 30 terms, the newest and most special first. `email` is the person's. */
export function keyTerms(stored: StoredChat, graph: Graph, email = ""): string[] {
  const chat = publicChat(stored);
  const replies = chat.messages.filter((m) => m.role === "assistant").slice(-OLDER);
  const last = stored.messages.at(-1);
  const open = !!last?.question;
  /** Not even when it is in the chat already: it would be written for them. */
  const answer = open ? answerTo(last, graph.nodes) : new Set<string>();
  /** Their name, as far as we know it: from their address, and as they gave it. */
  const theirs = new Set(email.toLowerCase().split("@")[0].split(/[^\p{L}]+/u).filter((w) => w.length > 2));
  for (const { role, text } of chat.messages)
    if (role === "user") for (const [, name] of text.matchAll(/\b(?:my name is|my name's|i am|i'm|i’m|call me)\s+(\p{L}+(?:\s\p{Lu}\p{L}+)?)/giu)) for (const w of name.toLowerCase().split(" ")) theirs.add(w);

  const terms = new Map<string, string>();
  let characters = 0;
  function take(list: string[]) {
    for (const term of list) {
      const key = same(term);
      if (terms.size >= MOST_TERMS || terms.has(key) || characters + term.length > MOST_CHARACTERS) continue;
      if (key.split(/[\s-]/).some((w) => theirs.has(w) || [...theirs].some((t) => t.length > 5 && w.length > 3 && t.includes(w)))) continue;
      if (words(term).some((w) => answer.has(w))) continue;
      // "Krebs" is in "Krebs cycle".
      if ([...terms.keys()].some((other) => other.split(" ").includes(key))) continue;
      terms.set(key, term);
      characters += term.length;
    }
  }
  const near = new Set<string>();
  function read(message: (typeof replies)[number]) {
    const cited = (id: string) => (id.startsWith("n_") && near.add(id), id);
    // What was read in their notes, or says so, stays here.
    if (message.steps?.some((s) => s.tool === "read_source")) return;
    const parts = [message.text, message.question?.question ?? "", ...(message.question?.kind === "choice" ? message.question.options : [])];
    // A line that rests on their notes too.
    const lines = parts.join("\n").split(/(?<=[.!?])\s+|\n/);
    const own = lines.filter((line) => [...line.matchAll(REFERENCE)].map(([, id]) => cited(id)).every((id) => !id.startsWith("n_") || fromChat(graph.nodes[id])));
    take(termsIn(own.join("\n").replace(REFERENCE, " ")));
    for (const { id } of message.added ?? []) near.add(id);
  }
  const newest = replies.slice(-NEWEST).reverse();
  // One of them may be the answer to the question that is open.
  const phrases = (open && last.question!.kind !== "say" ? [] : newest).flatMap((m) => [...(m.question?.kind === "say" ? [m.question.phrase] : []), ...marksIn(m.text)]).map((p) => p.text.replace(/[.,;:!?…]+$/, ""));
  take([...new Set(phrases)].filter((text) => text.length <= 40 && text.split(" ").length <= PHRASE_WORDS).slice(0, PHRASES));
  newest.forEach(read);
  const { pathway } = chat;
  if (pathway) {
    const at = pathway.pieces.find((p) => p.id === (pathway.current ?? pathway.next));
    take(termsIn([pathway.topic, at?.title ?? ""].join(".\n")));
    if (!open) at?.propositions?.forEach((id) => near.add(id));
  }
  if (!open) {
    const cited = [...near];
    for (const { premises, conclusion } of Object.values(graph.chains)) if ([...premises, conclusion].some((id) => cited.includes(id))) [...premises, conclusion].forEach((id) => near.add(id));
    take([...near].slice(0, 40).flatMap((id) => (fromChat(graph.nodes[id]) ? termsIn(graph.nodes[id].name + ".\n" + graph.nodes[id].statement) : [])));
  }
  replies.slice(0, -NEWEST).reverse().forEach(read);
  return [...terms.values()];
}
