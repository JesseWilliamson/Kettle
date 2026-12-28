import { expect, test } from "vitest";
import type { Question } from "@/lib/schema/chat";
import { writes } from "@/tests/support/writing";
import { createReader as reading, hasWords, holdsMaths, onScreen, sayQuestion, sayReply, sayText, shortPieces } from "./aloud";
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

test("of a marked phrase only the words are said, never its meaning", () => {
  const text = 'Say [xin chào](say:vi "hello. Used at any time") to anyone. Then smile.';
  expect(createReader().read(text, true)).toEqual(["Say xin chào to anyone.", "Then smile."]);
  // The end of a sentence inside the meaning is none, also before it is complete.
  expect(createReader().read(text.slice(0, 36))).toEqual([]);
  expect(sayQuestion({ id: "q", kind: "say", question: "Let your voice fall.", phrase: { lang: "vi", text: "xin chào", meaning: "hello" } }), "the card says the phrase itself").toEqual([{ said: "Let your voice fall." }]);
});

test("a question is read with its options, and nothing that isn't on its card", () => {
  const question = { id: "q", kind: "choice", question: "Is $4$ prime?", options: ["Yes", "No, $4 = 2^2$."], confidence: true, correct: 1, explanation: "SECRET" } as Question;
  expect(sayQuestion(question)).toEqual([{ said: "Is four prime?" }, { said: "A: Yes." }, { said: "Or B: No, four equals two squared.", maths: "Or B: No, $4 = 2^2$." }]);
  expect(sayQuestion({ id: "q", kind: "open", question: "Why?", confidence: true, placeholder: "Not said" })).toEqual([{ said: "Why?" }]);
});

test("of something to write, what stands there in their own language is read, and never the answer", () => {
  const said = (task: keyof typeof writes) => sayQuestion(writes[task] as Question).map((s) => s.said);
  expect(said("translate")).toEqual(["Write this in Vietnamese", "I drink coffee with milk."]);
  expect(said("gap")).toEqual(["Fill the gap", "I like coffee."]);
  expect(said("own")).toEqual(["Say what you drink in the morning.", "Use uống."]);
  // The card plays these in the voice of the language.
  expect([said("understand"), said("listen"), said("dictation"), said("copy")]).toEqual([["What does this mean?"], ["Listen.", "What does it mean?"], ["Write what you hear"], ["Write this by hand"]]);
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
