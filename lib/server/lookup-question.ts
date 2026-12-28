// What may not be in a question that goes out to a web search: who the person
// is, and what their notes say word for word. The teacher is told the same
// (lookups.ts); this makes sure of it.
import type { Person } from "./chat-token";

/** As many words in a row as this are a copy. */
const COPIED = 12;

// Each letter of a script that is written without spaces counts as half a word.
const WORDS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]\p{M}*|[\p{L}\p{N}\p{M}]+/gu;
const SPACELESS = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const fold = (text: string) => text.normalize("NFKC").toLowerCase();
/** Also without accents, which people leave out of names. */
const bare = (text: string) => fold(text).normalize("NFD").replace(/\p{M}+/gu, "").replaceAll("đ", "d");
const words = (text: string) => fold(text).match(WORDS) ?? [];
const joined = (list: string[]) => " " + list.join(" ") + " ";

function copies(question: string, texts: string[]) {
  const asked = words(question);
  const runs: string[] = [];
  asked.forEach((_, from) => {
    let weight = 0;
    let to = from;
    while (to < asked.length && weight < COPIED) weight += SPACELESS.test(asked[to++]) ? 0.5 : 1;
    if (weight >= COPIED) runs.push(joined(asked.slice(from, to)));
  });
  return runs.length > 0 && texts.some((text) => {
    const all = joined(words(text));
    return runs.some((run) => all.includes(run));
  });
}

/** Their whole name, in any order. One part of it is as likely to be the subject:
    "Newton", "Florence", "May". */
function names(question: string, name = "") {
  const parts = bare(name).match(/[\p{L}\p{N}]+/gu)?.filter((p) => p.length > 1) ?? [];
  if (!parts.length || name.includes("@")) return false;
  const asked = new Set(bare(question).match(/[\p{L}\p{N}]+/gu));
  if (parts.length > 1) return asked.has(parts[0]) && asked.has(parts.at(-1)!);
  // All that is known is one name: it counts unless it is part of somebody else's.
  const [one] = parts;
  const said = question.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const capital = (word?: string) => !!word && /^\p{Lu}/u.test(word);
  return said.some((word, i) => bare(word) === one && capital(word) && !capital(said[i + 1]) && !(i > 0 && capital(said[i - 1])));
}

/** The part of their address before the @, where it can't be an ordinary word. */
function mailbox(question: string, { name = "", email = "" }: Person) {
  const box = bare(email.split("@")[0].split("+")[0]);
  const parts: string[] = bare(name).match(/\p{L}+/gu) ?? [];
  const tells = /[^\p{L}]/u.test(box) ? box.length > 3 : box.length > 4 && !parts.includes(box) && parts.some((p) => p.length > 2 && box.includes(p));
  if (!tells) return false;
  const at = bare(question).split(/[^\p{L}\p{N}._+-]+/u).map((word) => word.replace(/^[._+-]+|[._+-]+$/g, ""));
  return at.includes(box);
}

/** Why a question may not go out, for the teacher, or undefined when it may.
    `texts`: what the teacher has read of theirs. */
export function refusal(question: string, { person, texts }: { person: Person; texts: string[] }): string | undefined {
  if (/\S@[\p{L}\p{N}-]+(\.\p{L}|\b)/u.test(question) || mailbox(question, person) || names(question, person.name))
    return "The question says who the user is, and it leaves Learnbetter. Ask about the subject, without any name or address of theirs.";
  if (/\b[a-z][a-z\d+.-]*:\/\/|\bwww\./i.test(question)) return "Ask in words, without a web address. A page can't be opened by its address.";
  if (copies(question, texts)) return "The question repeats the user's own text word for word, and it leaves Learnbetter. Ask about the subject in fewer words of your own.";
}
