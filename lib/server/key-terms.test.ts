import { expect, test } from "vitest";
import type { Proposition } from "@/lib/schema/graph";
import type { StoredChat, StoredMessage } from "./chats";
import { keyTerms, MOST_TERMS, termsIn } from "./key-terms";

const id = (n: number) => "m_" + String(n).padStart(12, "0");
let count = 0;
const say = (role: "user" | "assistant", text: string, more: Partial<StoredMessage> = {}): StoredMessage => ({ id: id(++count), role, text, at: "2026-12-26T00:00:00Z", ...more });
const chat = (...messages: StoredMessage[]): StoredChat => ({ id: "c_000000000001", title: "Hello, I am Zebulon", createdAt: "", updatedAt: "", messages });
const node = (id: string, statement: string, ...sources: string[]): Proposition => ({ id, name: "", statement, aliases: [], createdAt: "", provenance: sources.map((source) => ({ source })) });
const graph = (nodes: Proposition[] = [], chains: [string[], string][] = []) =>
  ({ nodes: Object.fromEntries(nodes.map((n) => [n.id, n])), chains: Object.fromEntries(chains.map(([premises, conclusion], i) => ["h" + i, { id: "h" + i, premises, conclusion, createdAt: "", provenance: [] }])) }) as Parameters<typeof keyTerms>[1];

test.each([
  ["An **eigenvector** keeps its direction. By Bayes' theorem the posterior follows, and the Krebs cycle runs in the mitochondria.", ["Bayes' theorem", "Krebs cycle", "eigenvector", "mitochondria", "posterior"]],
  ["Heteroskedasticity breaks the errors, and Le Chatelier's principle shifts things.", ["Le Chatelier's principle", "heteroskedasticity"]],
  ["The Pythagorean theorem gives $a^2 + b_{hypotenuse}^2$, `mitochondria()` and [here](https://thylakoid.org).", ["Pythagorean theorem"]],
  ["As Euler showed, it works. NADPH carries it.", ["Euler", "NADPH"]],
])("technical words and names: %s", (text, terms) => expect(termsIn(text)).toEqual(terms));

test("ordinary words, sentences, formulas and ids are no terms", () => {
  for (const text of [
    "**Note:** carefully rearrange the leftover wording, multiply it, and don't be fooled by the straightforward shortcut.",
    "**This is the whole idea here.** Swinging faster? Slower? Steeper, rewording, quizzed, tripled, undoing.",
    "$$\\zeta(s) = \\sum \\frac{1}{n^s}$$ and `heteroskedasticity = True` in x_1 at n_8fK2pQ1xZ0aB.",
    "On Monday in London, English and French people meet. Well done, Zebulon! Good, Zebulon.",
  ])
    expect(termsIn(text), text).toEqual([]);
});

test("in another language only names and what is in bold count", () => {
  const terms = termsIn("Man nennt das auch die **Steigung** der Tangente, und sie hängt vom Punkt ab, an dem man misst, wie schnell sich etwas verändert und wohin es sich bewegt.");
  expect(terms).toContain("Steigung");
  expect(terms).not.toContain("schnell");
  expect(terms).not.toContain("verändert");
});

test("phrases of a language being learnt go along whole, and never as loose words", () => {
  const taught = say("assistant", '**Hello** is [xin chào!](say:vi "hello"), and with a verb [tôi muốn học tiếng Việt với bạn](say:vi "I want to learn Vietnamese with you").');
  const phrase = { id: "q_1", kind: "say", question: "Fall on chào.", phrase: { lang: "vi", text: "cảm ơn bạn" } } as const;
  expect(keyTerms(chat(say("user", "Hi"), taught), graph())).toEqual(["xin chào"]);
  expect(keyTerms(chat(say("user", "Hi"), taught, say("user", "ok"), say("assistant", "", { question: phrase })), graph())).toEqual(["cảm ơn bạn", "xin chào"]);
  const open = { id: "q_2", kind: "open", question: "How do you say that?", confidence: false } as const;
  expect(keyTerms(chat(say("user", "Hi"), taught, say("user", "ok"), say("assistant", "", { question: open })), graph()), "it may be the answer").toEqual([]);
});

test("the newest come first, once each, and there are few", () => {
  const many = Array.from({ length: 60 }, (_, i) => "then there is also the zygo" + String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26)) + "phyte").join(", ");
  const terms = keyTerms(chat(say("assistant", "It has eigenvectors."), say("user", "ok"), say("assistant", "An eigenvector and a homeomorphism.")), graph());
  expect(terms).toEqual(["eigenvector", "homeomorphism"]);
  const full = keyTerms(chat(say("assistant", "The old thylakoid."), say("user", "ok"), say("assistant", many)), graph());
  expect(full).toHaveLength(MOST_TERMS);
  expect(full).not.toContain("thylakoid");
  expect(full.join("").length).toBeLessThan(1000);
});

test("nothing of the person leaves: their name, their words, their notes", () => {
  const own = node("n_Own000000001", "The mitochondria make adenosine.", "chat:c_1", "note:note_1");
  const terms = keyTerms(
    chat(
      say("user", "My name is Zebulon and my doctor Kowalczyk says I have sarcoidosis."),
      say("assistant", "Hello and welcome Zebulon, said Featherstone. Look at the eigenvalue."),
      say("user", "and?"),
      say("assistant", "Your diary mentions thrombocytopenia.", { steps: [{ tool: "read_source", label: "Read a source" }] }),
      say("user", "and?"),
      say("assistant", "They make adenosine [[n_Own000000001]]. A chloroplast does too."),
    ),
    graph([own]),
    "z.featherstone@example.com",
  );
  expect(terms).toEqual(["chloroplast", "eigenvalue"]);
});

test("propositions near the chat add theirs when a chat alone put them there", () => {
  const nodes = [
    node("n_Near00000001", "A thylakoid holds chlorophyll.", "chat:c_1"),
    node("n_Next00000001", "Rubisco fixes carbon.", "chat:c_2"),
    node("n_Note00000001", "My xanthophyll thesis.", "note:note_1"),
    node("n_Far000000001", "A quaternion rotates.", "chat:c_3"),
  ];
  const messages = [say("assistant", "Leaves are green [[n_Near00000001]].")];
  const about = graph(nodes, [[["n_Near00000001", "n_Note00000001"], "n_Next00000001"]]);
  const terms = keyTerms(chat(...messages), about);
  expect(terms).toEqual(expect.arrayContaining(["thylakoid", "chlorophyll", "rubisco"]));
  expect(terms.join(" ")).not.toMatch(/xanthophyll|quaternion/);
});

test("an open question's answer isn't in it: not from its key, what it tests, or what was said before", () => {
  const nodes = [node("n_Tested000001", "The mitochondria hold the electron transport chain.", "chat:c_1"), node("n_Near00000001", "A thylakoid holds chlorophyll.", "chat:c_1")];
  const question = { id: "q_1", kind: "open" as const, question: "Which organelle breaks down pyruvate?", confidence: true };
  const before = say("assistant", "Mitochondria and ribosomes are organelles [[n_Near00000001]].");
  const asked = (more: Partial<StoredMessage> = {}) => say("assistant", "Think of the cytoplasm.", { question, hidden: { explanation: "SECRETASE: it is the glyoxysome." }, tests: ["n_Tested000001"], ...more });
  const open = keyTerms(chat(before, say("user", "ok"), asked()), graph(nodes, [[["n_Tested000001"], "n_Near00000001"]]));
  expect(open).toEqual(expect.arrayContaining(["pyruvate", "ribosomes"]));
  expect(open.join(" ")).not.toMatch(/mitochondria|secretase|glyoxysome|thylakoid/i);
  // Every option is a term, the right one no more than the others.
  const choice = { id: "q_2", kind: "choice" as const, question: "Which one?", options: ["The ribosome", "The mitochondrion", "The lysosome"], confidence: true };
  const terms = keyTerms(chat(asked({ question: choice, hidden: { correct: 1, explanation: "The mitochondrion does." } })), graph(nodes));
  expect(terms).toEqual(expect.arrayContaining(["ribosome", "mitochondrion", "lysosome"]));
  // Once it is answered the words are free again.
  const later = keyTerms(chat(before, say("user", "ok"), asked(), say("user", "Mitochondria", { answer: { questionId: "q_1", text: "Mitochondria" } }), say("assistant", "Yes, the mitochondria.")), graph(nodes));
  expect(later[0]).toBe("mitochondria");
  expect(later.join(" "), "but never the key").not.toMatch(/secretase|glyoxysome/i);
});
