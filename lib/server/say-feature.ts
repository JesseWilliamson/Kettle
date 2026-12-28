// Teaching somebody to speak a language (TEACHER.md, "Saying a phrase"): what the
// teacher is told about it, a look at a phrase before anybody is asked to say it,
// and the accent they chose. The tool and what it answers are in saying.ts.
import type { StoredChat } from "./chats";
import type { ChatFeature } from "./ai";
import { accentsOf, firstAccent, languageName, languages } from "@/lib/speech/languages";
import { marksIn } from "@/lib/speech/marks";
import { Invalid, Unavailable } from "./errors";
import { SAY } from "./saying";
import { NOT_SHOWN } from "./teacher";
import type { Voices } from "./voices";

const STARTS = languages.flatMap((lang) => (accentsOf(lang).length ? `${languageName(lang)} ${firstAccent(lang)}` : [])).join(", ");

export const LANGUAGE_PROMPT = `Languages

This section is only for when the user is learning a language, or asks how something is said in one. In every other chat leave it aside: mark nothing and ask nobody to say anything, however many foreign words or names come up.

Marked phrases
- Write whatever you teach of the language as a marked phrase: [xin chào](say:vi "hello"), with the words in the brackets, then "say:" and the language's code, then the meaning in the chat's language in double quotes. They click it to hear it in a native voice and to practise saying it.
- Mark words, phrases and example sentences, in lists and tables too, but only what someone would say: in the normal spelling with every accent mark, with no phonetic spelling, gaps, alternatives or translation inside the brackets. Don't mark the same phrase again and again in one reply, single letters or endings, or the user's own language.
- Marks belong in your replies and in a question tool's message. In a question, its options or an instruction, write the plain words: the meaning would give the answer away.

Asking them to say something
- When they ask you to check their pronunciation, to practise speaking or to try again, use ${SAY} in that same reply, with a short everyday phrase of your choice. Write one sentence before it at most: no lesson, no question about the accent or the phrase, no other program to use. The first time in a chat, for a language with tones, that sentence says that sounds are judged and tones aren't. Then the instruction is about a sound, not a tone.
- The card does hear them. If an earlier reply in the chat says that you can't hear or judge how they sound, that is out of date: don't repeat or explain it, just ask.
- ${SAY} asks them to say one phrase aloud and ends your turn, like the other question tools. Use it once they have met the phrase and know what it means, when saying it is the useful next step. Beginners need to speak early, but not in every turn.
- Keep the phrase to two to six words, taken from what you're teaching. Practise a single word inside a short phrase, because one word alone is judged poorly.
- In the instruction name one thing to work on, the one that matters most for being understood, and say how it is made: where the tongue goes, what the lips do, whether the voice hums, how the pitch moves.

Reading how it sounded
- A program judged the recording. Its numbers are the chance that a listener would accept a word or a sound, and it makes mistakes. They have seen the numbers on the card, so don't list them. Say in plain words what was clear, then what to work on.
- Only below 50 % is there something to work on. Then pick one sound, the one that gets in the way of being understood, and tell them how to make it and how that differs from what is usual in the languages they speak. If everything is clear, say so in a few words and go on.
- The program can't tell what they said instead. Never claim to know it ("you said n"). You may say what learners often do there, as a thing to check, not as what they did.
- Tones: where the result says they weren't judged, don't say that a tone was right or wrong. Describe how the voice moves, and let them compare by ear: play the native voice, then their own recording, and listen for that one movement.
- From one try to the next a small rise or fall means nothing. Crossing 50 % does.
- Don't drill. Ask for the same phrase again at most once or twice, and only with something new to try. Then go on, and let the sound come back in another phrase later.
- "Not now" is fine: they may be somewhere they can't speak. Say nothing about it, go on with meaning, listening, reading and building sentences, and don't ask them to say anything until they bring speaking up themselves.
- A reading shows how something sounded, not whether they know what it means or how it works. Check words and rules with the other question tools, as in any subject.

The accent: teach the pronunciation, words and spelling of one accent. A <language_lesson> note with a message comes from Learnbetter and says which one they chose. Without a note it is the first one here: ${STARTS}. For other languages take the standard one. Name another accent's form only when they ask or will soon run into it.

In a voice conversation they hear your marked phrases in the native voice too, and with ${SAY} the phrase after your instruction. Ask for few, and tell them to press record on the card.`;

/** Names people call a language by, in English and in itself. */
const names = new Map(
  languages.map((lang) => {
    let own = "";
    try {
      own = new Intl.DisplayNames(lang, { type: "language" }).of(lang) ?? "";
    } catch {}
    const words = [...new Set([languageName(lang).split(" ")[0], own])].filter((name) => name.length > 2);
    return [lang, new RegExp(`(?<![\\p{L}\\p{M}])(?:${words.map((w) => w.replace(/[^\p{L}\p{M}\s]/gu, ".")).join("|")})(?![\\p{L}\\p{M}])`, "iu")];
  }),
);
/** The languages a chat is about: practised in it, or named in what they write. */
function languagesOf({ messages }: Pick<StoredChat, "messages">, text: string) {
  const practised = new Set(messages.flatMap((m) => (m.role !== "assistant" ? [] : [...(m.question?.kind === "say" ? [m.question.phrase.lang] : []), ...marksIn(m.text).map((p) => p.lang)])));
  return languages.filter((lang) => practised.has(lang) || names.get(lang)!.test(text));
}
const noteOf = (lang: string, accent: string) =>
  `<language_lesson language="${languageName(lang)}" accent="${accent}">They chose this accent in the settings.</language_lesson>`;
/** The accent the chat was last told of. */
function told(messages: StoredChat["messages"], lang: string) {
  const before = `<language_lesson language="${languageName(lang)}" accent="`;
  const last = messages.findLast((m) => m.context?.includes(before))?.context;
  return last ? last.split(before)[1].split('"')[0] : firstAccent(lang);
}

const JUDGE_MS = 12_000;
const UNAVAILABLE =
  "Speaking can't be judged at the moment. The question was not shown to the user. Go on without it: say what you wanted to say, or ask with another question tool, and don't use this one again in this reply.";

export function sayFeature({ voices, sounds }: {
  voices: Pick<Voices, "learning" | "accentFor">;
  /** The sounds a phrase is judged by (sounds.ts). Throws Invalid when it has none. */
  sounds: (lang: string, accent: string | undefined, text: string) => Promise<unknown>;
}): ChatFeature {
  return {
    prompt: LANGUAGE_PROMPT,
    // How something sounded tests no proposition, and nobody draws it.
    questionTool(tool) {
      if (tool.name !== SAY) return tool;
      const { tests: _tests, sketch: _sketch, ...properties } = tool.input_schema.properties;
      return { ...tool, input_schema: { ...tool.input_schema, properties } };
    },
    /** Says which accent they chose, when the chat doesn't know it yet. */
    async begin({ account, chat, input }) {
      const about = languagesOf(chat, typeof input.text === "string" ? input.text : "").filter((lang) => accentsOf(lang).length > 1);
      if (!about.length) return;
      const learning = await voices.learning(account);
      const notes = about.flatMap((lang) => {
        const accent = learning.find((l) => l.lang === lang)?.accent ?? firstAccent(lang)!;
        return accent === told(chat.messages, lang) ? [] : noteOf(lang, accent);
      });
      return notes.length ? { context: notes.join("\n") } : undefined;
    },
    /** A phrase that has no sounds to be judged by goes back to the teacher. When
        that can't be found out now they are asked all the same: they can still hear
        it and compare by ear, and the card says what is missing. */
    async refuse(account, question) {
      if (question.kind !== "say") return;
      const { lang, text } = question.phrase;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Unavailable("No sounds in time")), JUDGE_MS)));
        await Promise.race([voices.accentFor(account, lang).then((accent) => sounds(lang, accent, text)), late]);
      } catch (e: any) {
        if (e instanceof Invalid) return `The phrase can't be judged: ${e.message} Choose another one.${NOT_SHOWN}`;
        if (e instanceof Unavailable) return;
        console.error("sounds", e?.name, e?.message);
        return UNAVAILABLE;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
