// Teaching somebody to speak a language (TEACHER.md, "Saying a phrase"): what the
// teacher is told about it, and a look at a phrase before anybody is asked to say it.
// The tool and what it answers are in saying.ts, and everything about the words they
// know in lesson-feature.ts.
import type { ChatFeature } from "./ai";
import { accentsOf, firstAccent, languageName, languages } from "@/lib/speech/languages";
import { Invalid, Unavailable } from "./errors";
import { SAY } from "./saying";
import { NOT_SHOWN } from "./teacher";
import type { Voices } from "./voices";
import { WRITE } from "./writing";

const STARTS = languages.flatMap((lang) => (accentsOf(lang).length ? `${languageName(lang)} ${firstAccent(lang)}` : [])).join(", ");

export const LANGUAGE_PROMPT = `Languages

This section is only for when the user is learning a language, or asks how something is said in one. In every other chat leave it aside: mark nothing and ask nobody to say anything, however many foreign words or names come up.

Marked phrases
- Write every word and sentence of the language as a marked phrase, never in bold or quotation marks: [cảm ơn](say:vi "thank you"), with the words in the brackets, then "say:" and the language's code, then what it always means, in the chat's language and in double quotes. They click it to hear it in a native voice and to practise saying it.
- Mark words, phrases and example sentences, in lists and tables too, but only what someone would say: in the normal spelling with every accent mark, with no phonetic spelling, gaps, alternatives or translation inside the brackets. Don't mark the same phrase again and again in one reply, letters and endings that aren't words, or the user's own language.
- Marks belong in your replies and in a question tool's message. In a question, its options or an instruction, write the plain words: the meaning would give the answer away.

Asking them to say something
- When they ask you to check their pronunciation, to practise speaking or to try again, use ${SAY} in that same reply, with a short everyday phrase of your choice. Write one sentence before it at most: no lesson, no question about the accent or the phrase, no other program to use. The first time in a chat, for Vietnamese or Thai, that sentence says that sounds are judged and tones aren't. Then the instruction is about a sound, not a tone.
- The card does hear them, whatever an earlier reply in the chat says: just ask.
- Use ${SAY} once they have met the phrase and know what it means. Beginners speak within the first five tasks, then about every sixth one, and whenever they ask for real conversation.
- Keep the phrase to two to six words, taken from what you're teaching. Practise a single word inside a short phrase, because one word alone is judged poorly.
- In the instruction name one thing to work on, the one that matters most for being understood, and say how it is made: where the tongue goes, what the lips do, whether the voice hums, how the pitch moves.

Reading how it sounded
- A program judged the recording. Its numbers are the chance that a listener would accept a word or a sound, and it makes mistakes. They have seen the numbers on the card, so don't list them. Say in plain words what was clear, then what to work on.
- Only below 50 % is there something to work on. Then pick one sound, the one that gets in the way of being understood, and tell them how to make it and how that differs from what is usual in the languages they speak. If everything is clear, say so and go on.
- The program can't tell what they said instead. Never claim to know it ("you said n"). You may say what learners often do there, as a thing to check, not as what they did.
- Tones: say that one was right or wrong only when a result judged it, and never before they have spoken. Otherwise describe how the voice moves, and let them compare by ear: play the native voice, then their own recording, and listen for that one movement.
- From one try to the next a small rise or fall means nothing. Crossing 50 % does.
- Don't drill. Ask for the same phrase again at most once or twice, and only with something new to try. Then go on, and let the sound come back in another phrase later.
- "Not now" is fine: they may be somewhere they can't speak. Say nothing about it, go on with reading and writing, and don't ask them to say anything until they bring speaking up themselves.
- A reading shows how something sounded, not whether they know it. For that let them write.

The accent: teach the pronunciation, words and spelling of one accent. The <language> note says which one they chose (in older messages <language_lesson>). Without a note it is the first one here: ${STARTS}. For other languages take the standard one. Name another accent's form only when they ask or will soon run into it.

In a voice conversation they hear your marked phrases in the native voice too, and with ${SAY} the phrase after your instruction. Ask for few, and tell them to press record on the card.`;

/** After the rest, in the app on one's own computer without an account: what judges speech isn't brought along. */
const UNJUDGED = `Speaking on this computer

- Nothing here can judge how something is said, so there is no ${SAY}. Wherever these instructions or a note name it, use ${WRITE} or go on without, and never ask them to record themselves.
- Marked phrases are said by the computer's own voice, and not at all where it has none for the language. A dictation or a listen card then can't be heard either.
- If they want their pronunciation checked, say that this comes with a Learnbetter account, which they can sign in to in Settings, under Account.`;

const JUDGE_MS = 12_000;
const UNAVAILABLE =
  "Speaking can't be judged at the moment. The question was not shown to the user. Go on without it: say what you wanted to say, or ask with another question tool, and don't use this one again in this reply.";

export function sayFeature({ voices, sounds, judges = true }: {
  voices: Pick<Voices, "accentFor">;
  /** The sounds a phrase is judged by (sounds.ts). Throws Invalid when it has none. */
  sounds: (account: string, lang: string, accent: string | undefined, text: string) => Promise<unknown>;
  /** Whether speech is ever judged here. Where that only fails now and then, they are asked all the same. */
  judges?: boolean;
}): ChatFeature {
  return {
    prompt: judges ? LANGUAGE_PROMPT : LANGUAGE_PROMPT + "\n\n" + UNJUDGED,
    // How something sounded tests no proposition, and nobody draws it.
    questionTool(tool) {
      if (tool.name !== SAY) return tool;
      if (!judges) return null;
      const { tests: _tests, sketch: _sketch, ...properties } = tool.input_schema.properties;
      return { ...tool, input_schema: { ...tool.input_schema, properties } };
    },
    /** A phrase that has no sounds to be judged by goes back to the teacher. When
        that can't be found out now they are asked all the same: they can still hear
        it and compare by ear, and the card says what is missing. */
    async refuse(account, question) {
      if (question.kind !== "say") return;
      if (!judges) return UNAVAILABLE;
      const { lang, text } = question.phrase;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Unavailable("No sounds in time")), JUDGE_MS)));
        await Promise.race([voices.accentFor(account, lang).then((accent) => sounds(account, lang, accent, text)), late]);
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
