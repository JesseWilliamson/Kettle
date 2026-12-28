import { expect, test } from "vitest";
import type { Question } from "@/lib/schema/chat";
import { writes } from "@/tests/support/writing";
import { forgottenIn } from "@/lib/markdown";
import { vocabularyOf } from "@/lib/speech/forgotten";
import { createReader as reading, hasWords, holdsMaths, onScreen, sayQuestion, sayReply, sayText, type Sentence, shortPieces } from "./aloud";
import { sayMaths } from "./maths";

/** Only what is said. */
const createReader: (...names: Parameters<typeof reading>) => { read: (text: string, done?: boolean) => string[]; unplaced: (ids: string[]) => string[] } = (...names) => {
  const { read, unplaced } = reading(...names);
  return { read: (text, done) => read(text, done).map((s) => s.said), unplaced: (ids) => unplaced(ids).map((s) => s.said) };
};

test.each([
  ["x^2 + 1", "x squared plus 1"],
  ["a^3", "a cubed"],
  ["x^{10}", "x to the 10"],
  ["x^{n+1}", "x to the power of n plus 1,"],
  ["e^{-x}", "e to the minus x"],
  ["(a+b)^2", "a plus b, all squared"],
  ["\\frac{1}{2}", "one half"],
  ["\\frac{3}{4}", "three quarters"],
  ["\\frac{a}{b}", "a over b"],
  ["\\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}", "minus b plus or minus the square root of b squared minus 4 a c,, all over 2 a".replace(",,", ",")],
  ["\\frac{1}{1+x}", "1 over the quantity 1 plus x,"],
  ["\\sqrt{2}", "the square root of 2"],
  ["\\sqrt[3]{8}", "the cube root of 8"],
  ["\\sqrt[n]{x}", "the nth root of x"],
  ["T = 2\\pi\\sqrt{\\frac{L}{g}}", "T equals 2 pi the square root of L over g,"],
  ["\\alpha + \\Delta x \\approx \\varepsilon", "alpha plus delta x is approximately epsilon"],
  ["\\sum_{i=1}^{n} i", "the sum from i equals 1 to n of i"],
  ["\\int_0^1 x^2\\,dx", "the integral from 0 to 1 of x squared d x"],
  ["\\lim_{x \\to 0} f(x)", "the limit as x goes to 0 of f of x"],
  ["\\sin^2\\theta + \\cos^2\\theta = 1", "sine squared of theta plus cosine squared of theta equals 1"],
  ["\\sin^{-1} x", "sine inverse of x"],
  ["\\log_2 8 = 3", "log base 2 of 8 equals 3"],
  ["x_1 \\le x_2 \\ne 0", "x sub 1 is at most x sub 2 is not equal to 0"],
  ["n(n+1)", "n times the quantity n plus 1,"],
  ["f'(x)", "f prime of x"],
  ["|x| < 1", "the absolute value of x is less than 1"],
  ["30^\\circ", "30 degrees"],
  ["|a| < d \\implies |b| < e", "the absolute value of a is less than d implies the absolute value of b is less than e"],
  ["x \\in \\mathbb{R}", "x is in the real numbers"],
  ["v = 3 \\text{ metres per second}", "v equals 3 metres per second"],
  ["\\vec{F} = m\\vec{a}", "vector F equals m vector a"],
  ["\\binom{n}{k}", "n choose k"],
  ["p_1 p_2 \\cdots p_n + 1", "p sub 1 p sub 2 and so on p sub n plus 1"],
  ["\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "the matrix on the screen"],
  ["\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}", "a equals b, c equals d"],
  ["\\left(\\frac{1}{2}\\right)^n", "one half to the n"],
  ["\\frac12", "one half"],
])("maths in words: %s", (tex, said) => expect(sayMaths(tex)).toBe(said));

test("broken LaTeX is still said, and never hangs", () => {
  for (const tex of ["\\frac{1", "}}}", "x^", "\\sqrt[", "{{{", "\\left(", "a_", "\\", "|||", "^^^", "\\unknown{x}", "\\{1, 2"]) expect(typeof sayMaths(tex)).toBe("string");
  expect(sayMaths("\\unknown{x}")).toBe("unknown x");
});

const names = (id: string) => ({ n_InfPrimes001: "Infinitely many primes", i_Page00000001: "Shadow of a circle", d_Draw00000001: "A bridge", s_Sket00000001: "A ladder of 13 m on a wall. Its height is unknown." })[id];

test.each([
  ["## The **main** idea", "The main idea"],
  ["- A list *item* with `code_name`", "A list item with code name"],
  ["1. First", "one, First"],
  ["> Quoted __text__", "Quoted text"],
  ["See [the proof](https://example.com/a_b).", "See the proof."],
  ["Look at https://example.com/x now", "Look at the link on the screen now"],
  ["It costs $5 or $10.50.", "It costs five dollars or ten dollars and fifty cents."],
  ["So $x^2$ doubles, i.e. it grows.", "So x squared doubles, that is, it grows."],
  ["Every integer has one [[n_InfPrimes001]].", "Every integer has one."],
  ["so [[n_InfPrimes001]].", "so Infinitely many primes."],
  ["It has 41 million digits [[w_Source000001]].", "It has forty-one million digits."],
  ["Pages 3–5 — the hard part", "Pages three to five, the hard part"],
  ["Well done! 🎉", "Well done!"],
  ["---", ""],
  ["snake_case_name stays", "snake_case_name stays"],
  ["2 × 3 ≤ 7", "two times three is at most seven"],
  ["∴ water, H₂O, boils at 100 °C", "therefore water, H two O, boils at one hundred degrees Celsius"],
  ["Use sine and/or cosine", "Use sine and or cosine"],
  ["It is said /sin˧ tɕaːw˨˩/, with a falling voice.", "It is said, with a falling voice."],
  ["“Can” is often only /kən/ in a sentence.", "“Can” is often only in a sentence."],
  ["The *t* of [tʰi] and of `[tʰ]` has a breath [as here](https://example.com).", "The t of and of has a breath as here."],
  ["Either [sic] and/or 5 km/h or 3 m/s", "Either [sic] and or five kilometres per hour or three metres per second"],
  ["Between [α, β] at 5 km/h, *that* is /ðæt/ and hunde/køer/katte are three", "Between [α, β] at five kilometres per hour, that is and hunde or køer or katte are three"],
])("Markdown as it is said: %s", (source, said) => expect(sayText(source, names)).toBe(said));

/** Feeds a reply a few characters at a time, as it streams. */
function streamed(text: string, step: number) {
  const reader = createReader(names);
  const out: string[] = [];
  for (let i = step; i < text.length; i += step) out.push(...reader.read(text.slice(0, i)));
  return [...out, ...reader.read(text, true)];
}

const reply = `Right! The period is $T = 2\\pi\\sqrt{L/g}$, e.g. 2.5 seconds. Dr. Euler agrees.

$$
E = mc^2
$$

\`\`\`js
const a = 1. ;
\`\`\`

| a | b |
|---|---|
| 1 | 2 |

[[i_Page00000001]]

- One thing
- Another [[n_InfPrimes001]]

What do you think?`;
const said = [
  "Right!",
  "The period is T equals two pi the square root of L over g,, for example, two point five seconds.".replace(",,", ","),
  "Doctor Euler agrees.",
  "E equals m c squared.",
  onScreen.code,
  onScreen.table,
  "There’s an interactive page on the screen: Shadow of a circle.",
  "One thing",
  "Another",
  "What do you think?",
];

test("a reply is cut into the same sentences however it streams in", () => {
  for (const step of [1, 2, 3, 7, 50, 10_000]) expect(streamed(reply, step), "in steps of " + step).toEqual(said);
});

test("a sentence is read as soon as it is complete, and a formula never in part", () => {
  const reader = createReader();
  expect(reader.read("Yes. It")).toEqual(["Yes."]);
  expect(reader.read("Yes. It is $x. y")).toEqual([]);
  expect(reader.read("Yes. It is $x. y$ then. Go")).toEqual(["It is x, y then."]);
  expect(reader.read("Yes. It is $x. y$ then. Go on", true)).toEqual(["Go on"]);
  expect(createReader().read("```\nnever closed. At all.", true)).toEqual([onScreen.code]);
});

test("what the text never placed is mentioned once at the end", () => {
  const reader = createReader(names);
  expect(reader.read("Look: [[i_Page00000001]]", true)).toEqual(["Look:", "There’s an interactive page on the screen: Shadow of a circle."]);
  expect(reader.unplaced(["i_Page00000001", "d_Draw00000001"])).toEqual(["There’s a diagram on the screen: A bridge."]);
});

test("a sketch is mentioned where it stands, by the first sentence of what it shows", () => {
  expect(createReader(names).read("Look.\n\n[[s_Sket00000001]]\n\nHow high is it?", true)).toEqual(["Look.", "There’s a sketch on the screen: A ladder of 13 m on a wall.", "How high is it?"]);
  expect(createReader().unplaced(["s_Sket00000001"])).toEqual(["There’s a sketch on the screen."]);
});

const greetings = `Three greetings:

| Vietnamese | Said | When |
|---|:-:|---|
| [xin chào](say:vi "hello") | /sin˧ tɕaːw˨˩/ | To anyone. |
| [cảm ơn](say:vi "thank you") | | after *help* |
| a \\| b | $x^2$ | |

Say each one twice.`;
test("a small table is read row by row when somebody asks for the reply, and mentioned in a conversation", () => {
  const rows = ["Three greetings:", "Vietnamese, Said, When.", "vi: xin chào", "To anyone.", "vi: cảm ơn", "after help.", "a b, x squared.", "Say each one twice."];
  const reply = { shown: [], failed: false };
  const all = sayReply({ text: greetings, ...reply });
  expect(pieces(all)).toEqual(rows);
  expect(all.find((s) => s.maths)).toMatchObject({ said: "a b, x squared.", maths: "a | b, $x^2$." });
  const ends = all.slice(1, 7).map(({ to }) => greetings.slice(0, to).split("\n").length);
  expect(ends, "each row knows where it ends").toEqual([3, 5, 5, 6, 6, 7]);
  expect(pieces(reading().read(greetings, true))).toEqual(["Three greetings:", onScreen.table, "Say each one twice."]);
  // One that nobody could follow by ear is only mentioned.
  const table = (rows: number, columns: number) => Array.from({ length: rows + 2 }, (_, i) => "|" + (i === 1 ? "---|" : " 1 |").repeat(columns)).join("\n");
  const said = (text: string) => pieces(sayReply({ text, ...reply }));
  expect(said(table(12, 4))).toHaveLength(13);
  expect(said(table(13, 4))).toEqual([onScreen.table]);
  expect(said(table(3, 5))).toEqual([onScreen.table]);
});

test("a table's column of phonetic spelling isn't read, nor is its heading", () => {
  const said = (hello: string, hi: string) =>
    pieces(sayReply({ text: `| English | Vietnamese | IPA | When | Often |\n|---|---|---|---|---|\n| hello | [xin chào](say:vi "hello") | ${hello} | to anyone | ✓ |\n| hi | [chào](say:vi "hi") | ${hi} | to friends | |`, shown: [], failed: false }));
  const rows = ["English, Vietnamese, When.", "hello,", "vi: xin chào", "to anyone.", "hi,", "vi: chào", "to friends."];
  expect(said("/sin˧ tɕaːw˨˩/", "/tɕaːw˨˩/")).toEqual(rows);
  expect(said("[sin˧ tɕaːw˨˩]", ""), "one that isn't known").toEqual(rows);
  expect(said("sin˧ tɕaːw˨˩", "tɕaːw˨˩"), "without slashes").toEqual(rows);
  expect(said("two words", "one word"), "ordinary words are").toContain("two words, to anyone.");
});

// Phrases of a language being learnt -------------------------------------------
/** A phrase is shown as `vi: xin chào`. */
const pieces = (sentences: Sentence[]) => sentences.map(({ said, lang }) => (lang ? lang + ": " : "") + said);
const cut = (text: string, apart?: (lang: string) => boolean) => pieces(reading(names, apart).read(text, true));

test.each([
  ["in the middle", 'The word [xin chào](say:vi "hello") means hello.', ["The word", "vi: xin chào", "means hello."]],
  ["at the start", '[Xin chào](say:vi "hello") is for anyone.', ["vi: Xin chào", "is for anyone."]],
  ["at the end", 'To anyone you say [xin chào](say:vi "hello").', ["To anyone you say", "vi: xin chào"]],
  ["alone", '[Xin chào!](say:vi "Hello!")', ["vi: Xin chào!"]],
  ["alone, with a full stop and in bold", '**[Xin chào](say:vi "hello")**.', ["vi: Xin chào"]],
  ["two in a row", 'Try [chào anh](say:vi "hi"), [chào chị](say:vi "hi") or [chào em](say:vi "hi").', ["Try", "vi: chào anh", "vi: chào chị", "or", "vi: chào em"]],
  ["with nothing between them", '[xin](say:vi "ask")[chào](say:vi "greet")', ["vi: xin", "vi: chào"]],
  ["in a list", '- [xin chào](say:vi "hello"): hello\n- [tạm biệt](say:vi "goodbye") – goodbye\n1. [cảm ơn](say:vi "thanks") = thanks', ["vi: xin chào", "hello", "vi: tạm biệt", "goodbye", "one,", "vi: cảm ơn", "equals thanks"]],
  ["in bold that goes on around it", '**Say [xin chào](say:vi "hello") first**, then _bow [a little](say:vi "a")_.', ["Say", "vi: xin chào", "first, then bow", "vi: a little"]],
  ["in quotes and brackets", 'The words "[xin chào](say:vi)" (in the north [chào](say:vi "hi")) are “[hello](say:vi)”.', ["The words", "vi: xin chào", "in the north", "vi: chào", "are", "vi: hello"]],
  ["with its case and its plural", "[Phở](say:vi)’s broth, [áo dài](say:vi)s and [bún](say:vi)-like noodles; [s](say:vi) so.", ["vi: Phở", "broth,", "vi: áo dài", "and", "vi: bún", "like noodles;", "vi: s", "so."]],
  ["after a colon, which the voice needs", 'In the north: [xin chào](say:vi "hello"); in the south too.', ["In the north:", "vi: xin chào", "in the south too."]],
  ["beside a reference and a link", 'The greeting [xin chào](say:vi "hello") [[n_InfPrimes001]], see [this page](https://example.com/a).', ["The greeting", "vi: xin chào", "see this page."]],
  ["in two languages", '[Bonjour](say:fr "hello") is [xin chào](say:vi-VN "hello").', ["fr: Bonjour", "is", "vi: xin chào"]],
  ["in the name of a heading", '## Saying [xin chào](say:vi "hello")\n\nIt is easy.', ["Saying", "vi: xin chào", "It is easy."]],
  ["not in a formula or in code", 'So $\\text{[a](say:vi)}$ and `[b](say:vi)` stay.', ["So a and b stay."]],
])("a sentence is cut at a phrase: %s", (_, text, said) => {
  expect(cut(text)).toEqual(said);
  // Also when it streams in.
  for (const step of [1, 5]) {
    const reader = reading(names);
    const out: Sentence[] = [];
    for (let i = step; i < text.length; i += step) out.push(...reader.read(text.slice(0, i)));
    expect(pieces([...out, ...reader.read(text, true)]), "in steps of " + step).toEqual(said);
  }
});

test("a phrase of the language that the usual voice speaks stays in its sentence", () => {
  const text = 'The word [xin chào](say:vi "hello") is [hello](say:en "xin chào") in English.';
  expect(cut(text, (lang) => lang !== "en")).toEqual(["The word", "vi: xin chào", "is hello in English."]);
  expect(cut(text, () => false)).toEqual(["The word xin chào is hello in English."]);
});

test("maths stays with the piece it is in", () => {
  expect(reading(names).read('**So $x^2 = 4$**, or [bốn](say:vi "four") for $2 + 2$, is [số bốn](say:vi "4") and $5.', true)).toEqual([
    { said: "So x squared equals four, or", maths: "So $x^2 = 4$, or", to: 21 },
    { said: "bốn", lang: "vi", to: 41 },
    { said: "for two plus two, is", maths: "for $2 + 2$, is", to: 58 },
    { said: "số bốn", lang: "vi", to: 78 },
    { said: "and five dollars.", to: 86 },
  ]);
});

test("each piece knows where it ends in the reply, and the last one ends with its sentence", () => {
  const text = 'Say [xin chào](say:vi "hello") twice. Then [tạm biệt](say:vi "goodbye")!\n\nGood.';
  const all = reading().read(text, true);
  expect(all.map(({ said, to }, i) => [said, text.slice(all[i - 1]?.to ?? 0, to)])).toEqual([
    ["Say", "Say "],
    ["xin chào", '[xin chào](say:vi "hello")'],
    ["twice.", " twice."],
    ["Then", " Then "],
    ["tạm biệt", '[tạm biệt](say:vi "goodbye")!'],
    ["Good.", "\n\nGood."],
  ]);
});

test("a mark that is still arriving isn't read, and one that broke off only as words", () => {
  const text = 'Say [xin chào](say:vi "hello. Used at any time") to anyone. Then smile.';
  // The end of a sentence inside the meaning is none.
  for (const end of [7, 14, 20, 36, 50]) expect(reading().read(text.slice(0, end)), "up to " + end).toEqual([]);
  expect(cut(text.slice(0, 36))).toEqual(["Say xin chào"]);
  expect(cut(text.slice(0, 17))).toEqual(["Say xin chào"]);
  expect(cut(text)).toEqual(["Say", "vi: xin chào", "to anyone.", "Then smile."]);
});

test("phrases of a sentence that is still being written are known as soon as their marks are there", () => {
  const reader = reading(names, (lang) => lang !== "en");
  const text = 'Good. Say [xin chào](say:vi "hello"), not [hi](say:en "hi") or [chào](say:vi "hi") to';
  reader.read(text);
  expect(pieces(reader.coming(text.slice(0, 30)))).toEqual([]);
  expect(pieces(reader.coming(text))).toEqual(["vi: xin chào", "vi: chào"]);
  const table = reading();
  const rows = '| [một](say:vi "one") | [hai](say:vi "two") |';
  table.read(rows);
  expect(table.coming(rows), "a table is only mentioned").toEqual([]);
});

test("something to say is asked for first, and then said in its language", () => {
  const question: Question = { id: "q", kind: "say", question: "Let your voice **fall**. Greet him.", phrase: { lang: "vi", text: "Xin chào anh", meaning: "hello" } };
  expect(sayQuestion(question)).toEqual([{ said: "Let your voice fall." }, { said: "Greet him." }, { said: "Xin chào anh", lang: "vi" }]);
  expect(sayQuestion(question, names, () => false).at(-1), "by the usual voice, where that speaks it").toEqual({ said: "Xin chào anh" });
  expect(pieces(sayReply({ text: 'Now [you](say:vi "you").', shown: [], failed: false, question }))).toEqual(["Now", "vi: you", "Let your voice fall.", "Greet him.", "vi: Xin chào anh"]);
});

test("the options of a question are read in one go each", () => {
  const question: Question = { id: "q", kind: "choice", question: "Which is polite?", options: ['[chào](say:vi "hi"), short', "Neither"], confidence: false };
  expect(sayQuestion(question)).toEqual([{ said: "Which is polite?" }, { said: "A: chào, short." }, { said: "Or B: Neither." }]);
});

test("a question is read with its options, and nothing that isn't on its card", () => {
  const question = { id: "q", kind: "choice", question: "Is $4$ prime?", options: ["Yes", "No, $4 = 2^2$."], confidence: true, correct: 1, explanation: "SECRET" } as Question;
  expect(sayQuestion(question)).toEqual([{ said: "Is four prime?" }, { said: "A: Yes." }, { said: "Or B: No, four equals two squared.", maths: "Or B: No, $4 = 2^2$." }]);
  expect(sayQuestion({ id: "q", kind: "open", question: "Why?", confidence: true, placeholder: "Not said" })).toEqual([{ said: "Why?" }]);
});

test("of something to write, what stands there is read, each language by its voice, and never the answer", () => {
  const said = (task: keyof typeof writes) => sayQuestion(writes[task] as Question).map((s) => (s.lang ? s.lang + ": " : "") + s.said);
  expect(said("translate")).toEqual(["Write this in Vietnamese", "I drink coffee with milk."]);
  expect(said("gap")).toEqual(["Fill the gap", "I like coffee."]);
  expect(said("own")).toEqual(["Say what you drink in the morning.", "Use uống."]);
  expect([said("understand"), said("copy")]).toEqual([
    ["What does this mean?", "vi: Tôi không uống nước."],
    ["Write this by hand", "vi: đường"],
  ]);
  // The card plays these: the page doesn't have their words.
  expect([said("listen"), said("dictation")]).toEqual([["Listen.", "What does it mean?"], ["Write what you hear"]]);
});

test("long sentences become pieces a voice can finish", () => {
  const long = "word ".repeat(100).trim() + ", and then " + "more ".repeat(30).trim() + ".";
  const pieces = shortPieces(long);
  expect(pieces.every((p) => p.length <= 181)).toBe(true);
  expect(pieces.join(" ")).toBe(long);
  expect(shortPieces("x".repeat(400)).join("")).toBe("x".repeat(400));
});

test("a sentence with maths comes with how it is written, without Markdown", () => {
  expect(reading(names).read("So **here** $x^2 = 4$, see [[n_InfPrimes001]]. The rest is *plain* with $x$ and $5.\n\n$$\nE = mc^2\n$$", true)).toEqual([
    { said: "So here x squared equals four, see Infinitely many primes.", maths: "So here $x^2 = 4$, see Infinitely many primes.", to: 46 },
    { said: "The rest is plain with x and five dollars.", to: 83 },
    { said: "E equals m c squared.", maths: "$$E = mc^2$$", to: 99 },
  ]);
  expect(["$n$ and $\\pi$", "costs $5 or $6", "a -> b", "word"].filter(holdsMaths)).toEqual([]);
  expect(["$2x$", "x² + 1", "H₂O", "A → B", "∴ so", "x^2"].filter((s) => !holdsMaths(s))).toEqual([]);
});

test("a whole reply: its text, what that never placed, and its question or that it broke off", () => {
  const question: Question = { id: "q", kind: "choice", question: "Is it prime?", options: ["Yes", "No"], confidence: true };
  const said = (reply: Partial<Parameters<typeof sayReply>[0]>) => sayReply({ text: "Look at **this**.", shown: [], failed: false, ...reply }, names).map((s) => s.said);
  expect(said({ shown: ["d_Draw00000001"], question })).toEqual(["Look at this.", "There’s a diagram on the screen: A bridge.", "Is it prime?", "A: Yes.", "Or B: No."]);
  expect(said({ failed: true })).toEqual(["Look at this.", "That reply couldn’t be finished."]);
});

test("a picture on its own has nothing to read", () => {
  expect(["[[s_Sket00000001]]", "\n[[d_Draw00000001]]\n\n[[i_Page00000001]]", "", "---", "👍"].filter(hasWords)).toEqual([]);
  expect(["Look: [[s_Sket00000001]]", "$4$", "素数"].filter((text) => !hasWords(text))).toEqual([]);
});

// Those that the teacher forgot to mark, with what the page underlines them with.
const listed = (lang: string, words: Record<string, string>) => vocabularyOf(lang, Object.entries(words).map(([word, meaning]) => ({ word, meaning, status: "learning" as const })));
const words = [listed("vi", { "xin chào": "hello", bạn: "you", khỏe: "well", không: "not", cảm: "feel", ơn: "favour" }), listed("es", { perro: "dog", tengo: "I have", un: "a", "¿qué tal?": "how is it going?" })];
const find = (line: string) => forgottenIn(line, words);
const lesson: [string, string, string[]][] = [
  ["in bold", "The word **xin chào** means hello.", ["The word", "vi: xin chào", "means hello."]],
  ["in quotes, with its question mark", "Ask “Bạn khỏe không?” first. Then wait.", ["Ask", "vi: Bạn khỏe không?", "first.", "Then wait."]],
  ["of two sentences", '- "Xin chào! Bạn khỏe không?" is *how* it begins.', ["vi: Xin chào! Bạn khỏe không?", "is how it begins."]],
  ["beside a marked one", '*Cảm ơn*, or [cảm ơn bạn](say:vi "thank you").', ["vi: Cảm ơn", "or", "vi: cảm ơn bạn"]],
  ["in two languages", "**xin chào** is Vietnamese, **un perro** isn’t.", ["vi: xin chào", "is Vietnamese,", "es: un perro", "isn’t."]],
  ["in bold that goes on over sentences", "**Say “xin chào”. Then** say *perro*.", ["Say", "vi: xin chào", "Then say", "es: perro"]],
  ["not in a link, in code, or without anything around it", "See [**xin chào**](https://example.com), `“perro”` or xin chào.", ["See xin chào, “perro” or xin chào."]],
  ["not an English word, or one that isn’t theirs", "**Listen first.** The “tạm biệt” comes *later*.", ["Listen first.", "The “tạm biệt” comes later."]],
  ["in a table", "| Word | Means |\n|---|---|\n| **perro** | dog |", ["Word, Means.", "es: perro", "dog."]],
];
test.each(lesson)("a phrase that isn't marked is cut out as the page underlines it: %s", (_, text, said) => {
  expect(pieces(sayReply({ text, shown: [], failed: false }, names, undefined, find))).toEqual(said);
  // Every piece ends where the reply goes on, and streaming changes nothing.
  if (text.startsWith("|")) return;
  for (const step of [1, 3, 10]) {
    const reader = reading(names, undefined, find);
    const out: Sentence[] = [];
    for (let i = step; i < text.length; i += step) out.push(...reader.read(text.slice(0, i)));
    expect(pieces([...out, ...reader.read(text, true)]), "in steps of " + step).toEqual(said);
  }
});
test("it is asked for as soon as it is complete, and without a list nothing waits or changes", () => {
  const reader = reading(names, undefined, find);
  const begun = "Say **perro**, then “xin";
  expect(reader.read(begun)).toEqual([]);
  expect(pieces(reader.coming(begun))).toEqual(["es: perro"]);
  const unknown = "Say “Xin chào! Bạn khỏe không?” to **perro** now";
  for (const none of [undefined, () => undefined]) expect(pieces(reading(names, undefined, none).read(unknown))).toEqual(["Say “Xin chào!", "Bạn khỏe không?”"]);
  expect(pieces(reading(names, () => false, find).read("Say **perro**.", true)), "no voice of its own").toEqual(["Say perro."]);
});
