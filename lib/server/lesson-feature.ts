// Teaching a language with the words somebody knows (cloud/TEACHER.md, "Teaching a
// language"). The teacher saves which language they learn, reads with their messages
// what they know of it, and may only ask for what they have met or what a card
// introduces. What an answer shows about their words is kept: at once where the app
// can tell (writing.ts), else as the teacher judges it with its next question.
import type { Question } from "@/lib/schema/chat";
import type { Learning, LearningNews } from "@/lib/schema/speech";
import type { WordView } from "@/lib/schema/words";
import { accentCalled, accentsOf, isLanguage, languageName, languagesNamed } from "@/lib/speech/languages";
import { marksIn } from "@/lib/speech/marks";
import { isOther } from "@/lib/speech/scores";
import { cover, placesIn, tokens } from "@/lib/speech/text";
import type { Asking, ChatFeature, ToolContext } from "./ai";
import type { StoredMessage } from "./chats";
import type { Compared } from "./compare";
import { Invalid } from "./errors";
import { accentsOffered, declinedNote, elsewhere, isUnexplored, knewSome, languageNote, stillToAsk, toldOf, wordsNote, type LastSentence } from "./lesson-notes";
import { SAY } from "./saying";
import { checkAnswer, NOT_SHOWN, pendingQuestion, type Hidden } from "./teacher";
import type { Voices } from "./voices";
import { looseFor, unmetIn, wordsProblem } from "./word-check";
import { clearIn, judged, seen, shows, type Asked } from "./word-evidence";
import { countOf, finderOf, grade, introduce, itemsOf, knewBefore, known, minute, said, viewOf, wordsModel, type Model, type New, type Words, type WordsDoc } from "./words";
import { codeOf, HEARING, LANGUAGE, TAUGHT, withFresh, WRITE, type WriteKey } from "./writing";

export const LEARN = "learn_language";

export const LESSON_PROMPT = `Teaching a language

Only for when the user is learning a language with you. A <language> or <words> note with a message comes from Learnbetter: which language they learn, which words and patterns they know, and which are due. It is for you: never mention it, or how many new words a day has.

Which language
- When they say that they are learning one or want to, save it at once with ${LEARN}. When they only write to you in one, or ask for the third time how something is said in it, answer, then ask once whether you should teach it, and save what they say, a no as well. A single question about a word isn't learning a language: just answer it.
- At the start ask in one short message what they want it for, who they want to talk with, if that decides the accent, and, if they have had some before, to write whatever comes back to them. Save what they say, and begin: no course outline, no pathway, no tour of the alphabet or the grammar.
- If they know some of it, find out what: sentences to understand, each clearly harder than the last until some go wrong, with nothing in new. The words they knew go in knows, the others in new of a later sentence.

In a lesson
- Nearly every reply ends with ${WRITE} or ${SAY}. Say two or three sentences at most before the task. Explain a pattern only when the next sentence needs it: two examples, then a rule that is true of all they have had and of the next.
- Build every sentence from words they know, close to their goal, and as a native speaker would say it to the people they want to talk with: the right address and politeness from the first greeting on. Use first what the note says to bring back, then what is due, and make a new sentence each time, never one whose answer is still on their screen.
- Bring in one new word at a time, or two or three while they have hardly any, and always in new: what only your message teaches never reaches their list. Take what their goal needs and goes with words they have. What looks, sounds or means nearly the same as another new word of today, or its opposite, waits for another day, unless they mix the two up already.
- A new word that stands alone begins with copy or ${SAY}, because the card shows what it means. One in a sentence of known words, or a new word order, begins with understand or listen. Then they use it, in the next task or two and again later: in translate, gap and speaking, then in own.
- Patterns, such as word order, questions, tense words or classifiers, and second meanings of words they know go in new too, one at a time.
- After about six tasks, with a beginner once their words do for two lines each, start a conversation unasked. Play somebody from their goal: a line in message or as a listen card, which they answer with own or translate, and that person answers back.
- When all is right, make harder sentences: longer, a question, a no, another person, two clauses. Three in a row that went well mean that it has got too easy, in a conversation too: turn to another subject and other words, with something they can't foresee, before they are bored. Whoever knew some of the language may know many words that you haven't tried.

Their answers
- What a native speaker would accept is right: say so, and show yours as another way.
- Of the mistakes, name the one or two that matter most: the right form, and why in a sentence. Let them use it again two or three tasks later, in another sentence.

In a voice conversation the card's heading and what it shows in their own language are read out, never the answer. What they say instead of typing comes from ${HEARING}.`;

const LEARN_TOOL = {
  name: LEARN,
  description:
    "Save that the user is learning a language, or what changed about it: the accent, how much they know, what they want it for, words they know already. Also save when they don't want to be taught it, and when they stop. They see that it was saved, and can change it under Settings → Languages. Call it on its own, before you ask them anything. Returns the words they know, and what to do next.",
  inputSchema: {
    type: "object",
    properties: {
      language: LANGUAGE,
      learning: { type: "string", enum: ["yes", "no", "stop"], description: "yes: they are learning it. no: they don't want you to teach it, so you won't ask again. stop: they are giving it up; their words are kept." },
      accent: { type: "string", description: "Only when they said which, or whom they want to talk with: Hanoi, Saigon or Huế for Vietnamese, Latin American or European for Spanish." },
      level: { type: "string", enum: ["new", "some", "good"], description: "What they knew when they began with you. new: next to nothing. some: words and simple sentences. good: enough to get by. Leave it out until you know." },
      goal: { type: "string", description: "What they want it for, in a few words of theirs: talk with my partner's parents." },
      knows: { type: "array", items: { type: "string" }, description: 'Words they surely know already, because they said so or have just shown it, each with its meaning: "một = one". At most 100 in one call.' },
    },
    required: ["language", "learning"],
    additionalProperties: false,
  },
};

/** A lesson goes on after a reply or two that say nothing in the language. */
const RECENT = 3;
/** The note on what they know is given again after this long. */
const AGAIN = { messages: 60, hours: 12 };
const NOT_SAVED = (lang: string) =>
  `It isn't saved that they are learning ${languageName(lang)}, so there is no list of words to check this against. If they said that they are learning it, save that with ${LEARN} and then ask again. Otherwise go on without this tool.${NOT_SHOWN}`;

const SAVED = "Saved. They see that it was, and can change it under Settings → Languages.";

type Lesson = { lang: string; hidden: Hidden };
/** The question of a lesson that a message asked. */
function lessonOf(message: StoredMessage | undefined): Lesson | undefined {
  const { question, hidden } = message ?? {};
  if (question?.kind === "write") return { lang: question.lang, hidden: (hidden ?? {}) as Hidden };
  if (question?.kind === "say") return { lang: question.phrase.lang, hidden: (hidden ?? {}) as Hidden };
}
/** The languages that a reply taught, or saved something about. */
const languagesIn = (reply: StoredMessage): string[] => [lessonOf(reply)?.lang ?? [], reply.learning?.map((l) => l.lang) ?? [], marksIn(reply.text).map((p) => p.lang)].flat();
const askedOf = ({ write }: Hidden): Asked | undefined => write && { ...write, fresh: write.new.map((n) => n.word) };

/** What comparing an answer shows about each word of it. Handwriting can't be compared. */
const counted = (doc: WordsDoc, lang: string, asked: Asked | undefined, answer: StoredMessage["answer"], model: Model) =>
  asked && answer?.check && answer.check.how !== "hand" ? seen(doc, lang, asked, answer.check.how === "shown" ? "shown" : (answer.check as Compared), model) : [];
/** What the app can tell by itself from an answer goes on the list. */
function withAnswer(doc: WordsDoc, message: StoredMessage, answer: StoredMessage["answer"], at: number, model: Model): WordsDoc {
  const { lang, hidden } = lessonOf(message)!;
  if (message.question?.kind === "say") return answer?.reading && !isOther(answer.reading) ? said(doc, clearIn(doc, lang, message.question.phrase.text, answer.reading), at) : doc;
  const asked = askedOf(hidden);
  return asked ? grade(doc, counted(doc, lang, asked, answer, model), shows(asked.task), at, model) : doc;
}
/** Whether that leaves nothing for the teacher to judge. */
const isJudged = (answer: StoredMessage["answer"]) => !!answer?.pass || !!answer?.reading || (!!answer?.check && answer.check.how !== "other" && answer.check.how !== "hand");

/** Words of a sentence that they understood, though nobody had listed them: they knew
    those before. Of several unknown syllables of Vietnamese nobody here can tell
    which belong together, so only one or two are a word. */
const understoodIn = (doc: WordsDoc, lang: string, { sentence, new: fresh, meaning }: WriteKey) =>
  unmetIn(doc, lang, sentence, fresh, meaning).filter((text) => lang !== "vi" || tokens(lang, text).length <= 2).map((word) => ({ word }));

/** They have just read these in a card, so they are still on the screen. */
const NEAR = 4;
/** Why a sentence isn't worth asking for: they had it right before, or its answer is
    there to be read. `text`: what the reply says before the card. */
function isKnownAlready(doc: WordsDoc, lang: string, { task, sentence, also = [], new: fresh }: WriteKey, text: string, messages: StoredMessage[]): string | undefined {
  if (task === "copy" || task === "own") return;
  const name = (text: string) => tokens(lang, text).map((t) => t.norm).join(" ");
  const answers = [sentence, ...also];
  const isOne = (other: string) => answers.some((answer) => name(answer) === name(other));
  // One that is all new stands on the card, with what it means.
  const isNew = fresh.some(({ word, as }) => isOne(as ?? word));
  if (isNew && (task === "understand" || task === "listen"))
    return "It is all in new, so the card shows what it means, and there is nothing to find out. Let them copy it or say it, or put it in a sentence with words they know.";
  const cards = messages.slice(-AGAIN.messages).flatMap((message, i, all) => {
    const [lesson, answer] = [lessonOf(message), all[i + 1]?.answer];
    // Whoever couldn't listen, or didn't want to speak, has it still before them.
    if (!lesson || lesson.lang !== lang || !answer || answer.pass === "later" || (message.question!.kind === "say" && !answer.reading)) return [];
    const { write } = lesson.hidden;
    const theirs = message.question!.kind === "say" ? [message.question!.phrase.text] : write && write.task !== "own" ? [write.sentence, answer.check?.right ?? ""] : [];
    return [{ isSame: theirs.some(isOne), wasRight: answer.check?.how === "right", isNear: i >= all.length - NEAR }];
  });
  const last = cards.at(-1);
  if (last?.isSame && last.isNear) return "They have just had this sentence and still see its answer. Write another one.";
  // A set phrase, such as a greeting, has to come back like any word, and there is no other sentence with it.
  const isPhrase = cover(lang, sentence, itemsOf(lang, doc)).found.some((f) => f.to - f.from === tokens(lang, sentence).length);
  if (!isPhrase && cards.some((card) => card.isSame && card.wasRight)) return "They have had this sentence and got it right. Make another one with the same words.";
  if (task !== "understand" && !isNew && answers.some((answer) => placesIn(lang, text, answer))) return "Your message shows this sentence, and so the answer. Ask for another one.";
}

/** Whether they have just written it themselves, as in "How do I say … right?" */
function theirOwn(lang: string, sentence: string, message: StoredMessage | undefined): boolean {
  const theirs = message?.answer ? (message.answer.text ?? "") : (message?.text ?? "");
  return !!theirs && cover(lang, theirs, [{ key: "it", texts: [sentence] }]).found.some((f) => f.sure && f.to - f.from === tokens(lang, sentence).length);
}

export function lessonFeature({ voices, words, now = minute }: {
  voices: Pick<Voices, "lessons" | "learn" | "decline">;
  words: Pick<Words, "read" | "update">;
  now?: () => number;
}): ChatFeature {
  /** A chat goes on without the list of words, whatever is wrong with it. */
  const orNothing = <T>(run: Promise<T>): Promise<T | undefined> =>
    run.catch((e) => {
      console.error("words", e?.name, e?.message);
      return undefined;
    });

  /** The note for one language: all they know, or only what to bring back when the chat has that already. */
  async function noteOn(account: string, learner: Learning, messages: StoredMessage[], input: Record<string, unknown>): Promise<string> {
    const { lang, accent, level } = learner;
    const [stored, model] = await Promise.all([words.read(account, lang), wordsModel()]);
    const at = now();
    const last = messages.at(-1);
    const lesson = lessonOf(last);
    let doc = stored;
    let answer: StoredMessage["answer"];
    if (lesson?.lang === lang && input.answer) {
      // This answer is stored a moment later. The teacher should read what comes of it now.
      try {
        answer = checkAnswer(last!.question!, input.answer, true, lesson.hidden);
      } catch {}
      doc = withAnswer(stored, last!, answer, at, model);
    }
    const key = lesson?.lang === lang ? lesson.hidden.write : undefined;
    const sentence: LastSentence = {};
    if (key && knewSome(level)) {
      // What they wrote or read right they may well have known. Copying shows nothing, and neither does giving up.
      const text = key.task === "own" ? (answer?.text ?? "") : key.sentence;
      if (answer && !answer.pass && key.task !== "copy" && key.task !== "dictation") sentence.unlisted = unmetIn(doc, lang, text, key.new, key.meaning);
    } else if (key && key.task !== "own") {
      const unmet = unmetIn(doc, lang, key.sentence, key.new, key.meaning);
      if (unmet.length > looseFor(doc, level)) sentence.unmet = unmet;
    }
    const recent = messages.slice(-AGAIN.messages).filter((m) => m.context && Date.now() - Date.parse(m.at) < AGAIN.hours * 60 * 60_000);
    const told = recent.map((m) => toldOf(m.context!, lang)).findLast(Boolean);
    const isTold = told && (!accentsOffered(lang) || told.accent === accent);
    const isUnderway = messages.some((m) => lessonOf(m)?.lang === lang);
    return isTold ? wordsNote(learner, doc, at, model, sentence) : languageNote(learner, doc, at, model, sentence, isUnderway);
  }

  /** What was said with the next question about the last answer, and the words that the new one brings in. */
  async function keep(account: string, learner: Learning, question: Question, { hidden, messages }: Asking): Promise<{ question: Question; hidden: Hidden; events: { lang: string; words: WordView[] }[] }> {
    const [before, message] = [messages.at(-2), messages.at(-1)];
    const { lang } = lessonOf({ question, hidden } as unknown as StoredMessage)!;
    const { last_answer: last, new: fresh } = hidden.write ?? hidden.lesson!;
    const lastOne = lessonOf(before);
    const lastLang = lastOne?.lang ?? lang;
    const model = await wordsModel();
    const at = now();
    const answer = message?.answer;
    const typed = answer ? (answer.text ?? "") : (message?.text ?? "");
    /** Words that went wrong in this very answer. */
    const slipped = new Set<string>();
    /** The judgement, and what the app counted itself, whose words may stand differently now. */
    const withJudgement = (doc: WordsDoc): { doc: WordsDoc; keys: string[] } => {
      const asked = lastOne && askedOf(lastOne.hidden);
      const mine = counted(doc, lastLang, asked, answer, model);
      // A question about a word isn't a use of it, so what they write in the chat counts only when the teacher says so.
      const isOver = isJudged(answer) || (before?.question?.kind === "say" && answer) || (!answer && last.went === "none");
      const theirs = isOver ? [] : judged(doc, lastLang, asked, typed, last, model);
      const graded = grade(doc, theirs, asked ? shows(asked.task) : "use", at, model);
      const how = asked && shows(asked.task) === "understand" ? "understand" : "use";
      let next = last.knows ? knewBefore(graded, lastLang, last.knows, how, at, model, false) : graded;
      // Whoever knew some of it, and understood a sentence, knew its words, also when the teacher forgets to say which.
      const key = lastOne?.hidden.write;
      const wasRight = answer?.check ? answer.check.how === "right" || (answer.check.how === "other" && last.went === "right") : false;
      if (key && how === "understand" && wasRight && lastLang === lang && knewSome(learner.level)) next = known(next, lastLang, understoodIn(next, lastLang, key), "understand", at, model, false);
      const grades = [...mine, ...theirs];
      for (const { key, note } of grades) if (note) slipped.add(key);
      return { doc: next, keys: [...grades.map((g) => g.key), ...Object.keys(next.words).filter((key) => next.words[key] !== graded.words[key])] };
    };
    const events: { lang: string; words: WordView[] }[] = [];
    const tell = (lang: string, doc: WordsDoc, keys: string[]) => {
      const views = [...new Set(keys)]
        .filter((key) => Object.hasOwn(doc.words, key) && doc.words[key].k !== "name")
        .map((key) => {
          const { slip, ...view } = viewOf(doc, key, model);
          return { ...view, ...(slip && slipped.has(key) && { slip }) };
        });
      if (views.length) events.push({ lang, words: views });
    };
    let changed: string[] = [];
    if (lastLang !== lang) {
      const doc = await words.update(account, lastLang, (doc) => {
        const next = withJudgement(doc);
        changed = next.keys;
        return next.doc;
      });
      tell(lastLang, doc, changed);
    }
    let onCard: New[] = fresh;
    const doc = await words.update(account, lang, (doc) => {
      const next = lastLang === lang ? withJudgement(doc) : { doc, keys: [] };
      const { same } = finderOf(lang, next.doc);
      // What they have met already isn't new, but another form of it is.
      onCard = fresh.filter(({ word, as }) => !same(word) || (as && !same(as)));
      const after = introduce(next.doc, lang, fresh, at, model);
      const find = finderOf(lang, after);
      changed = [...next.keys, ...onCard.flatMap((n) => find.same(n.word) ?? [])];
      return after;
    });
    tell(lang, doc, changed);
    // Another answer that is as right may be shown to them, so it can't have words they haven't met either.
    const { write } = hidden;
    const also = write?.also?.filter((other) => unmetIn(doc, lang, other, [], write.meaning).length <= looseFor(doc, learner.level));
    return { question: withFresh(question, onCard), hidden: write?.also ? { ...hidden, write: { ...write, also: also?.length ? also : undefined } } : hidden, events };
  }

  /** Saves what they said about a language. Returns what the teacher does next. */
  async function learn(input: Record<string, unknown>, ctx: ToolContext): Promise<string> {
    const lang = codeOf(input.language);
    if (!isLanguage(lang)) throw new Invalid(`There are no cards and no voice for that language here, so it can't be saved. There are for: ${TAUGHT}. Teach it without cards, in your replies.`);
    const name = languageName(lang);
    const tell = (did: LearningNews["did"], accent?: string) => {
      const before = ctx.reply.learning?.find((l) => l.lang === lang);
      // Saved and then added to, in one reply, is saved.
      const news: LearningNews = { lang, did: did === "changed" && before?.did === "saved" ? "saved" : did, ...(accent && accentsOffered(lang) && { accent }) };
      ctx.reply.learning = [...(ctx.reply.learning ?? []).filter((l) => l.lang !== lang), news];
      ctx.emit({ type: "learning", learning: news });
    };
    if (input.learning === "no" || input.learning === "stop") {
      await voices.decline(ctx.account, lang);
      tell(input.learning === "no" ? "declined" : "stopped");
      return input.learning === "no" ? `Saved: they don't want to be taught ${name}. Don't offer it again. Go on with what they wanted.` : `Saved: they have stopped learning ${name}. Their words are kept in case they come back. Say so in a few words, and don't bring it up again.`;
    }
    const { learning } = await voices.lessons(ctx.account);
    const before = learning.find((l) => l.lang === lang);
    const wish = typeof input.accent === "string" ? input.accent.trim() : "";
    const accent = wish && accentsOf(lang).length > 1 ? accentCalled(lang, wish) : undefined;
    if (wish && accentsOffered(lang) && !accent) throw new Invalid(`There is no voice with the accent "${wish.slice(0, 40)}". Call this again with accent as one of: ${accentsOffered(lang)}. Leave it out if they didn't say.`);
    const level = input.level === "new" || input.level === "some" || input.level === "good" ? input.level : undefined;
    const goal = typeof input.goal === "string" ? input.goal.toWellFormed().replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const changes = { ...(accent && accent !== before?.accent && { accent }), ...(level && level !== before?.level && { level }), ...(goal && goal !== before?.goal && { goal }) };
    const isNews = !before || Object.keys(changes).length > 0;
    const learner = isNews ? (await voices.learn(ctx.account, { set: { lang, ...changes } })).find((l) => l.lang === lang)! : before;
    if (isNews) tell(before ? "changed" : "saved", learner.accent);
    const knows = (Array.isArray(input.knows) ? input.knows : []).filter((line): line is string => typeof line === "string").slice(0, 100);
    const [model, at] = [await wordsModel(), now()];
    const doc = await orNothing(knows.length ? words.update(ctx.account, lang, (doc) => knewBefore(doc, lang, knows, "use", at, model)) : words.read(ctx.account, lang));
    // A goal or an accent that comes up in the middle of a lesson doesn't begin it again.
    const isUnderway = !!before && !changes.level && !!(changes.goal || changes.accent) && !!doc && countOf(doc) > 0;
    const open = stillToAsk(learner);
    const next = open
      ? `Now ask them, in one short message: ${open}. Leave out what they have said already. Then save their answer with ${LEARN}, and begin.`
      : isUnexplored(learner, doc) && !isUnderway
        ? `First find out what they know: end this reply with ${WRITE}, task understand, with nothing in new.`
        : `Go on with the lesson: end this reply with ${WRITE} or ${SAY}.`;
    return [isNews ? SAVED : "", next, doc ? languageNote(learner, doc, at, model, {}, isUnderway) : ""].filter(Boolean).join("\n\n");
  }

  return {
    prompt: LESSON_PROMPT,
    tools: [
      {
        ...LEARN_TOOL,
        run: learn,
        label: ({ language, learning }, output) => ({
          label: learning !== "yes" ? "Saved your choice" : String(output).startsWith(SAVED) ? "Saved to your languages" : "Looked at your words",
          detail: isLanguage(codeOf(language)) ? languageName(codeOf(language)) : undefined,
        }),
      },
    ],
    // Nothing of a lesson tests a proposition or is part of a pathway, and `by` says whether they draw.
    questionTool(tool) {
      if (tool.name !== WRITE) return tool;
      const { tests: _tests, sketch: _sketch, piece: _piece, shown: _shown, ...properties } = tool.input_schema.properties;
      return { ...tool, input_schema: { ...tool.input_schema, properties } };
    },
    /** What they know of the language that the chat is about. Others cost one look at what they learn, in a new chat. */
    async begin({ account, chat, input }) {
      const { messages } = chat;
      if (chat.review) return;
      const text = input.answer == null && typeof input.text === "string" ? input.text : "";
      const named = languagesNamed(text);
      const about = new Set([...named, ...messages.filter((m) => m.role === "assistant").slice(-RECENT).flatMap(languagesIn)]);
      if (messages.length && !about.size) return;
      const context = await orNothing(
        voices.lessons(account).then(async ({ learning, declined }) => {
          const here = learning.filter((l) => about.has(l.lang));
          const notes = await Promise.all(here.map((l) => orNothing(noteOn(account, l, messages, input))));
          const no = declined.filter((lang) => named.includes(lang));
          return [...notes, ...(!messages.length && !here.length && learning.length ? [elsewhere(learning)] : []), ...(no.length ? [declinedNote(no)] : [])].filter(Boolean).join("\n");
        }),
      );
      return context ? { context } : undefined;
    },
    async answered(account, { messages }) {
      const [asked, message] = [messages.at(-2), messages.at(-1)];
      const lesson = lessonOf(asked);
      if (!lesson || !message?.answer || (!message.answer.check && !message.answer.reading)) return;
      if (!(await voices.lessons(account)).learning.some((l) => l.lang === lesson.lang)) return;
      const [model, at] = [await wordsModel(), now()];
      await words.update(account, lesson.lang, (doc) => withAnswer(doc, asked!, message.answer, at, model));
    },
    /** A sentence with words they haven't met goes back, and so does one that they
        have had already, once in a reply. The next one is shown whatever it has, and
        the teacher hears of it with their answer. */
    async refuse(account, question, { hidden, messages, text, sentBack }) {
      const lesson = lessonOf({ question, hidden } as unknown as StoredMessage);
      const part = hidden.write ?? hidden.lesson;
      if (!lesson || !part || sentBack) return;
      return orNothing(
        (async () => {
          const { lang } = lesson;
          const learner = (await voices.lessons(account)).learning.find((l) => l.lang === lang);
          if (!learner) return question.kind === "write" ? NOT_SAVED(lang) : undefined;
          const stored = await words.read(account, lang);
          const again = hidden.write && isKnownAlready(stored, lang, hidden.write, text, messages);
          if (again) {
            console.log("sentence refused", lang);
            return again + NOT_SHOWN;
          }
          const [sentence, meaning] = hidden.write ? [hidden.write.sentence, hidden.write.meaning] : question.kind === "say" ? [question.phrase.text, question.phrase.meaning ?? ""] : ["", ""];
          if (theirOwn(lang, sentence, messages.at(-1))) return;
          // What somebody understands is found out with words that nobody has listed yet.
          if (knewSome(learner.level) && (hidden.write?.task === "understand" || hidden.write?.task === "listen")) return;
          // What it says in this very call that they know counts already.
          const { knows } = part.last_answer;
          const doc = knows && (lessonOf(messages.at(-2))?.lang ?? lang) === lang ? knewBefore(stored, lang, knows, "use", now(), await wordsModel(), false) : stored;
          // Nobody sees the example of a good answer, only which words to use.
          const problem = wordsProblem(doc, lang, hidden.write?.task === "own" ? "" : sentence, part.new, { loose: looseFor(doc, learner.level), meaning });
          if (!problem) return;
          // How often it happens, and nothing of what was said.
          console.log("words refused", lang, JSON.stringify({ unmet: problem.unmet.length, fresh: problem.fresh }));
          return problem.text + NOT_SHOWN;
        })(),
      );
    },
    async asked(ctx, _input, asking) {
      const { question, hidden, sentBack } = asking;
      const lesson = lessonOf({ question, hidden } as unknown as StoredMessage);
      const part = hidden.write ?? hidden.lesson;
      if (!lesson || !part) return;
      const kept = await orNothing(
        (async () => {
          const { learning } = await voices.lessons(ctx.account);
          const learner = learning.find((l) => l.lang === lesson.lang);
          return learner && keep(ctx.account, learner, question, asking);
        })(),
      );
      // How well the teacher keeps to its part, without anything that was said.
      console.log("lesson", lesson.lang, JSON.stringify({ task: hidden.write?.task ?? "say", sentBack, fresh: part.new.length, went: part.last_answer.went }));
      for (const { lang, words } of kept?.events ?? []) ctx.emit({ type: "words", lang, words });
      return kept && { question: kept.question, hidden: kept.hidden };
    },
  };
}
