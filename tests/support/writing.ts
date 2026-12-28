// Something to write in a language being learnt: a question of each task as the
// server sends it, the right answers that the page must never have, what comes of
// an answer, and the words somebody has met.
import type { Checked, CheckedPart, WordsChange, WordView } from "../../lib/schema/words";

const base = { kind: "write", lang: "vi", by: "either" };
/** One of each task, as the page gets it. */
export const writes = {
  translate: { ...base, id: "q_Translate001", task: "translate", question: "Write this in Vietnamese", shown: "I drink coffee with milk.", fresh: [{ word: "sữa", meaning: "milk" }] },
  understand: { ...base, id: "q_Understand01", task: "understand", question: "What does this mean?", shown: "Tôi không uống nước.", by: "keyboard", fresh: [{ word: "không", meaning: "not" }, { word: "không + verb", meaning: "says that something isn’t so", kind: "grammar" }] },
  listen: { ...base, id: "q_Listening001", task: "listen", question: "Listen. What does it mean?", by: "keyboard" },
  dictation: { ...base, id: "q_Dictation001", task: "dictation", question: "Write what you hear" },
  gap: { ...base, id: "q_FillTheGap01", task: "gap", question: "Fill the gap", shown: "Tôi ＿ cà phê.", meaning: "I like coffee.", by: "keyboard" },
  copy: { ...base, id: "q_CopyThis0001", task: "copy", question: "Write this by hand", shown: "đường", by: "hand", fresh: [{ word: "đường", meaning: "sugar; road" }] },
  own: { ...base, id: "q_OwnWords0001", task: "own", question: "Say what you drink in the morning. Use **uống**." },
};
type Write = (typeof writes)[keyof typeof writes];
/** The sentence of each, and what it means. */
const sentences: Record<string, [text: string, meaning: string]> = {
  q_Translate001: ["Tôi uống cà phê sữa.", "I drink coffee with milk."],
  q_Understand01: ["Tôi không uống nước.", "I don’t drink water."],
  q_Listening001: ["Tôi là Anna.", "I’m Anna."],
  q_Dictation001: ["Hôm nay trời đẹp.", "The weather is lovely today."],
  q_FillTheGap01: ["Tôi thích cà phê.", "I like coffee."],
  q_CopyThis0001: ["đường", "sugar; road"],
};
const plain = (text: string) => text.normalize("NFC").toLowerCase().replace(/[.,!?]/g, "").replace(/’/g, "'").trim();
const bare = (text: string) => plain(text).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");
/** What the server makes of an answer (`checkWritten` in lib/server/writing.ts), as far as a test needs it. */
export function checkOf(question: any, { text, pass }: { text?: string; pass?: "show" | "later" }): Checked | undefined {
  const sentence = question?.kind === "write" ? sentences[question.id] : undefined;
  if (!sentence || pass === "later") return;
  const phrase = { lang: question.lang, text: sentence[0], meaning: sentence[1] };
  const right = /^(understand|listen)$/.test(question.task) ? sentence[1] : sentence[0];
  if (pass) return { how: "shown", right, phrase };
  if (!text) return { how: "hand", right, phrase };
  const theirs = text.replace(/[.,!?]/g, "").trim().split(/\s+/);
  const ours = right.replace(/[.,!?]/g, "").split(/\s+/);
  if (plain(text) === plain(right)) return { how: "right", right, parts: theirs.map((text) => ({ text })), phrase };
  const parts = theirs.map((text, i): CheckedPart => (plain(text) === plain(ours[i] ?? "") ? { text } : ours[i] ? { text, for: ours[i], why: bare(text) === bare(ours[i]) ? "tone" : "word" } : { text, why: "extra" }));
  ours.slice(theirs.length).forEach((word) => parts.push({ text: "", for: word, why: "missing" }));
  return { how: bare(text) === bare(right) ? "marks" : "other", right, parts, phrase };
}
/** Before the reply to an answer. */
export const checkedEvent = (question: Write, answer: { text?: string; pass?: "show" | "later" }) => ({ type: "checked", answer: { questionId: question.id, ...answer, check: checkOf(question, answer) } });
/** With a question that brings in words, and after an answer. */
export const wordsEvent = (words: WordView[], lang = "vi") => ({ type: "words", lang, words });
/** The teacher saved a language, or something about it. */
export const learningEvent = (did: "saved" | "changed" | "stopped" | "declined" = "saved", lang = "vi", accent: string | undefined = "Hanoi") => ({ type: "learning", learning: { lang, did, ...(accent && { accent }) } });

/** After about two weeks. */
export const metWords = (): WordView[] => [
  { word: "sữa", meaning: "milk", status: "new", slip: "wrote sửa" },
  { word: "đường", meaning: "sugar; road", status: "new" },
  { word: "không + verb", meaning: "says that something isn’t so", kind: "grammar", status: "learning" },
  { word: "muốn", meaning: "to want", status: "learning" },
  { word: "cà phê", meaning: "coffee", status: "learning", said: 0.82 },
  { word: "nước", meaning: "water", status: "learning", said: 0.41, slip: "wrote nuớc" },
  { word: "uống", meaning: "to drink", status: "known", said: 0.77 },
  { word: "không", meaning: "not", status: "learning" },
  { word: "tôi", meaning: "I", status: "known", said: 0.9 },
  { word: "xin chào", meaning: "hello", status: "known", said: 0.72 },
  { word: "phở", status: "known" },
];
export const listOf = (db: any, lang: string) => ({ lang, words: db.words[lang] ?? [], today: 2, due: 3 });
export function changeWords(db: any, lang: string, change: WordsChange) {
  const list: WordView[] = (db.words[lang] ??= []);
  const as = (word: string, status: WordView["status"]) => (db.words[lang] = list.map((w) => (w.word === word ? { ...w, status } : w)));
  if ("known" in change) as(change.known, "known");
  else if ("unknown" in change) as(change.unknown, "new");
  else if ("drop" in change) db.words[lang] = list.filter((w) => w.word !== change.drop);
  else if ("clear" in change) db.words[lang] = [];
  else db.words[lang] = [...change.add.filter((a) => !list.some((w) => w.word === a.word)).map((a): WordView => ({ ...a, status: "known" })), ...list];
}
