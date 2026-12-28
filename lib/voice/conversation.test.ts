// A whole conversation without a browser: a microphone that is only a number, a
// speaker that takes a moment per sentence, and a chat that answers on request.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ConversationPhase, createConversation, FORGOTTEN_MS, type Partner, PAUSE_MS, type Reply, SURE_MS, THINKING_MS } from "./conversation";
import { createDictation } from "./dictation";
import type { MicOptions } from "./mic";
import { streamingService } from "../../tests/support/transcriber";
import { type Transcriber, type Trouble, VoiceTrouble } from "./types";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance", "Date"] }));
afterEach(() => void vi.useRealTimers());

const ROOM = -65;
const VOICE = -30;

function setUp({ live = false, shares = true, micFails = undefined as Trouble | undefined, service = undefined as Transcriber | undefined } = {}) {
  let db = ROOM;
  let mic: MicOptions | undefined;
  const t = {
    phases: [] as ConversationPhase[],
    troubles: [] as { code: Trouble; again?: () => void }[],
    over: undefined as { code?: Trouble } | undefined,
    said: [] as string[],
    spoke: [] as string[],
    sent: [] as string[],
    /** The words of the last message with their times. */
    timed: [] as { text: string; at: number }[],
    /** Each time they had probably finished: what they had said. */
    ready: [] as string[],
    show: (_: () => void) => {},
    stopped: 0,
    muted: false,
    micClosed: false,
    /** What the transcriber answers, one entry for each stretch of speech. */
    answers: [] as (string | Error)[],
    started: 0,
    cancelled: 0,
    /** Live words. */
    words: (_: string) => {},
    trouble: (_: Trouble) => {},
    reply: undefined as Reply | undefined,
    busy: false,
    changed: () => {},
    speaker: undefined as undefined | Error,
    /** What the speaker's connection was told: "ready" or "stop". */
    line: [] as string[],
    /** The phrases that the speaker knew of, each time it was told. */
    soon: [] as string[],
    /** Sentences a model was asked to put in words, what it says and how long that takes. */
    asked: [] as string[],
    phrased: null as string | null | Error,
    phrasing: 400,
  };
  const transcriber: Transcriber = {
    ownMic: live,
    turns: false,
    start(on) {
      t.started++;
      let last = "";
      if (live) t.words = (text) => on.words!((last = text));
      t.trouble = on.trouble;
      return {
        hear() {},
        async finish() {
          await new Promise((r) => setTimeout(r, 300));
          if (live) return last;
          const answer = t.answers.shift() ?? "";
          if (answer instanceof Error) throw answer;
          return answer;
        },
        cancel: () => void t.cancelled++,
      };
    },
  };
  let stop: (() => void) | undefined;
  const partner: Partner = {
    chat: () => undefined,
    taught: () => [],
    reply: () => t.reply,
    busy: () => t.busy,
    subscribe: (changed, show) => ((t.changed = changed), (t.show = show), () => (t.changed = () => {})),
    soon: (words) => void t.ready.push(words.map((w) => w.text).join(" ")),
    async send(text, words) {
      t.sent.push(text);
      t.timed = words;
      return true;
    },
    stop() {
      t.stopped++;
      setTimeout(() => {
        t.busy = false;
        t.reply = { ...t.reply!, streaming: false };
        t.changed();
      }, 50);
    },
    nameOf: () => undefined,
    apart: (lang) => lang !== "en",
  };
  const conversation = createConversation(
    {
      transcriber: service ?? transcriber,
      shares,
      async openMic(options) {
        if (micFails) throw new VoiceTrouble(micFails);
        mic = options;
        return { level: () => 0, mute: (on) => (t.muted = on), close: () => void (t.micClosed = true) };
      },
      speaker: {
        unlock() {},
        say(text, _, lang) {
          t.said.push((lang ? lang + ": " : "") + text);
          if (t.speaker) return Promise.reject(t.speaker);
          return new Promise((resolve) => {
            const timer = setTimeout(() => (t.spoke.push(text), resolve(true)), 1000);
            stop = () => (clearTimeout(timer), resolve(false));
          });
        },
        prepare: () => void t.line.push("ready"),
        soon: (pieces) => void t.soon.push(pieces.flatMap((p) => (p.lang ? [p.lang + ": " + p.said] : [])).join(", ")),
        stop: () => (t.line.push("stop"), stop?.()),
      },
      sayMaths(maths) {
        t.asked.push(maths);
        return new Promise((resolve, reject) => setTimeout(() => (t.phrased instanceof Error ? reject(t.phrased) : resolve(t.phrased)), t.phrasing));
      },
    },
    partner,
    { phase: (p) => t.phases.push(p), trouble: (code, again) => t.troubles.push({ code, again }), over: (code) => (t.over = { code }) },
  );
  /** Lets time pass, with the microphone at a level. */
  const pass = async (ms: number, level = db) => {
    db = level;
    for (let i = 0; i < ms; i += 50) {
      await vi.advanceTimersByTimeAsync(50);
      // Speech has gaps, and rooms aren't silent.
      if (!t.muted) mic?.heard?.(new Float32Array(800).fill(10 ** (db / 20)), db + ((i / 50) % 2 ? 2 : -2));
    }
    db = ROOM;
  };
  const answer = (patch: Partial<Reply>) => {
    t.reply = { key: "r1", text: "", streaming: true, failed: false, shown: [], ...(patch.key && patch.key !== t.reply?.key ? {} : t.reply), ...patch };
    t.busy = t.reply.streaming;
    t.changed();
  };
  return { ...t, t, conversation, pass, answer, phase: () => t.phases.at(-1) };
}

test("listens, sends after a pause, reads the reply while it streams, and listens again", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(1000);
  expect(phase()).toBe("listening");
  t.answers = ["Why is one not prime?"];
  await pass(1500, VOICE);
  await pass(PAUSE_MS - 300);
  expect(t.sent, "a short pause is still thinking").toEqual([]);
  await pass(900);
  expect(t.sent).toEqual(["Why is one not prime?"]);
  expect(phase()).toBe("thinking");
  answer({ text: "Good question. It has" });
  expect(t.said, "the first sentence doesn't wait for the rest").toEqual(["Good question."]);
  expect(phase()).toBe("speaking");
  answer({ text: "Good question. It has only one divisor.", streaming: false, question: { id: "q", kind: "open", question: "What would break?", confidence: true } });
  await pass(4000);
  expect(t.spoke).toEqual(["Good question.", "It has only one divisor.", "What would break?"]);
  expect(phase()).toBe("listening");
  expect(t.started, "nothing is recorded while nobody talks").toBe(1);
});

test("what is said after a pause belongs to it: a new start or an unfinished sentence", async () => {
  const { t, pass } = setUp();
  await pass(500);
  t.answers = ["It doubles.", "No, it's four times.", "Because", "of the square."];
  await pass(800, VOICE);
  // Text is on its way when they go on.
  await pass(PAUSE_MS + 50);
  await pass(800, VOICE);
  await pass(PAUSE_MS + 700);
  expect(t.sent).toEqual(["It doubles. No, it's four times."]);
  const second = setUp();
  await second.pass(500);
  second.t.answers = ["Because", "of the square."];
  await second.pass(800, VOICE);
  await second.pass(PAUSE_MS + 1200);
  expect(second.t.sent, "nobody ends on because").toEqual([]);
  await second.pass(800, VOICE);
  await second.pass(PAUSE_MS + 700);
  expect(second.t.sent).toEqual(["Because of the square."]);
});

test("a voice too quiet for the level still ends its turn", async () => {
  const { t, pass } = setUp({ live: true });
  await pass(500);
  t.words("yes it does");
  await pass(PAUSE_MS + 700);
  expect(t.sent).toEqual(["yes it does"]);
});

test("the voice is made ready as the person ends, and stays so until the reply is read", async () => {
  const { transcriber } = streamingService(["why is that"]);
  const { t, pass, answer, phase } = setUp({ service: transcriber });
  await pass(1000);
  expect(t.line).toEqual([]);
  await pass(1000, VOICE);
  await pass(1300);
  expect([t.sent, t.line], "before the turn is over").toEqual([[], ["ready"]]);
  await pass(1000);
  expect(t.sent).toEqual(["why is that"]);
  answer({ text: "" });
  await pass(300);
  // A noise that was nobody.
  await pass(300, VOICE);
  expect(phase()).toBe("listening");
  answer({ text: "Because it is. " });
  await pass(16_000);
  expect(t.spoke).toEqual(["Because it is."]);
  expect(t.line, "nothing hung it up").not.toContain("stop");
  // A reply to something typed while it reads ends the old one and is ready too.
  answer({ text: "Because it is. And so on. " });
  t.line.length = 0;
  answer({ key: "typed", text: "Another." });
  expect(t.line).toEqual(["stop", "ready"]);
});

test("talking over it stops the voice, and the reply that is still streaming", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(500);
  answer({ text: "One sentence here. Another sentence here. " });
  await pass(600);
  t.answers = ["Wait, what is a divisor?"];
  await pass(900, VOICE);
  expect(phase()).toBe("listening");
  expect(t.spoke).toEqual([]);
  await pass(PAUSE_MS + 900);
  expect(t.stopped).toBe(1);
  expect(t.sent).toEqual(["Wait, what is a divisor?"]);
  await pass(3000);
  expect(t.said, "the rest of the old reply stays unread").toEqual(["One sentence here."]);
});

test("a cough or its own echo doesn't end the reading: it goes back to the sentence", async () => {
  for (const heard of ["", "sentence here it is long"]) {
    const { t, pass, answer, phase } = setUp();
    await pass(500);
    answer({ text: "This first sentence here it is long. And a second.", streaming: false });
    await pass(800);
    t.answers = [heard];
    await pass(500, VOICE);
    expect(phase()).toBe("listening");
    await pass(PAUSE_MS + 700);
    await pass(3500);
    expect(t.sent).toEqual([]);
    expect(t.spoke).toEqual(["This first sentence here it is long.", "And a second."]);
    expect(phase()).toBe("listening");
  }
});

const lesson = 'You say [xin chào](say:vi "hello") to anyone, and [hi](say:en "chào") to me.';
test("a phrase is read in its language, and the voice knows of it before its sentence is complete", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(500);
  answer({ text: "Good. " + lesson.slice(0, 40) });
  expect(t.said, "nothing of a sentence that isn't all there").toEqual(["Good."]);
  expect(t.soon.at(-1)).toBe("vi: xin chào");
  answer({ text: "Good. " + lesson, streaming: false });
  await pass(5000);
  expect(t.said, "one in the language of the rest stays in its sentence").toEqual(["Good.", "You say", "vi: xin chào", "to anyone, and hi to me."]);
  expect(phase()).toBe("listening");
});

test("stopped in the middle of a phrase, it goes back to that phrase in its language", async () => {
  for (const by of ["a cough", "a sound on the page"]) {
    const { t, pass, answer, conversation, phase } = setUp();
    await pass(500);
    answer({ text: lesson, streaming: false });
    await pass(1300);
    expect(t.said.at(-1)).toBe("vi: xin chào");
    if (by === "a cough") {
      t.answers = [""];
      await pass(500, VOICE);
      expect(phase()).toBe("listening");
      await pass(PAUSE_MS + 700);
    } else {
      const giveBack = conversation.lend(false);
      await pass(2000);
      expect(t.line.at(-1)).toBe("stop");
      giveBack();
    }
    await pass(3500);
    expect(t.said, by).toEqual(["You say", "vi: xin chào", "vi: xin chào", "to anyone, and hi to me."]);
    expect(t.spoke, by).toEqual(["You say", "xin chào", "to anyone, and hi to me."]);
    expect(phase(), by).toBe("listening");
  }
});

test("its own voice in another language is an echo too", async () => {
  const { t, pass, answer } = setUp();
  await pass(500);
  answer({ text: lesson, streaming: false });
  await pass(1300);
  t.answers = ["You say xin chào"];
  await pass(500, VOICE);
  await pass(PAUSE_MS + 700);
  await pass(3500);
  expect(t.sent).toEqual([]);
  expect(t.spoke.at(-1)).toBe("to anyone, and hi to me.");
});

test("what to say is heard before they are listened to", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(500);
  const question = { id: "q", kind: "say" as const, question: "Greet him.", phrase: { lang: "vi", text: "Xin chào anh" } };
  answer({ text: "Your turn.", question, streaming: false });
  await pass(2900);
  expect(phase()).toBe("speaking");
  await pass(600);
  expect(t.said).toEqual(["Your turn.", "Greet him.", "vi: Xin chào anh"]);
  expect(phase()).toBe("listening");
});

test("a tap interrupts too, and the reply goes on without a voice", async () => {
  const { t, pass, answer, conversation, phase } = setUp();
  await pass(500);
  answer({ text: "One. Two. " });
  await pass(200);
  conversation.interrupt();
  expect(phase()).toBe("listening");
  answer({ text: "One. Two. Three. ", streaming: false });
  await pass(3000);
  expect(t.said).toEqual(["One."]);
  expect(t.stopped).toBe(0);
});

test("a message sent by hand, or an answer on a card, is read out as well", async () => {
  const { t, pass, answer } = setUp();
  await pass(500);
  await pass(300, VOICE);
  answer({ key: "typed", text: "I read this. " });
  await pass(200);
  expect(t.said).toEqual(["I read this."]);
  expect(t.sent, "what was half said goes").toEqual([]);
  expect(t.cancelled).toBeGreaterThan(0);
});

test("the microphone can be off: what was said counts, and it waits", async () => {
  const { t, pass, conversation, phase } = setUp();
  await pass(500);
  t.answers = ["That's all."];
  await pass(500, VOICE);
  conversation.mute(true);
  await pass(500);
  expect(t.sent).toEqual(["That's all."]);
  expect(t.muted).toBe(true);
  conversation.mute(false);
  expect(phase()).toBe("thinking");
});

test("a failure keeps the sound for another try", async () => {
  const { t, pass, phase } = setUp();
  await pass(500);
  t.answers = [new VoiceTrouble("service"), "Here again."];
  await pass(500, VOICE);
  await pass(PAUSE_MS + 700);
  expect(phase()).toBe("paused");
  expect(t.troubles[0].code).toBe("service");
  t.troubles[0].again!();
  await pass(500);
  expect(t.sent).toEqual(["Here again."]);
});

test("it ends when nothing is said, when the microphone goes, and when it may not listen", async () => {
  const forgotten = setUp();
  await forgotten.pass(FORGOTTEN_MS + 1000);
  expect(forgotten.t.over).toEqual({ code: "quiet" });
  expect(forgotten.t.micClosed).toBe(true);
  const refused = setUp({ micFails: "blocked" });
  await refused.pass(100);
  expect(refused.t.over).toEqual({ code: "blocked" });
});

test("a browser that can't read aloud says so once and goes on", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(500);
  t.speaker = new VoiceTrouble("mute");
  answer({ text: "One. Two. Three.", streaming: false });
  await pass(500);
  expect(t.troubles.map((x) => x.code)).toEqual(["mute"]);
  expect(phase()).toBe("listening");
});

test("the browser's own recognition: words tell the pause where there is no level", async () => {
  const { t, pass, answer, phase, conversation } = setUp({ live: true, shares: false });
  await pass(100);
  expect(phase()).toBe("listening");
  t.words("it doubles because");
  await pass(PAUSE_MS + 1000);
  expect(t.sent, "still thinking").toEqual([]);
  t.words("it doubles because of the root");
  await pass(PAUSE_MS + 1200);
  expect(t.sent).toEqual(["it doubles because of the root"]);
  answer({ text: "Right.", streaming: false });
  expect(t.started, "it doesn't hear itself").toBe(1);
  await pass(1500);
  expect(t.started).toBe(2);
  conversation.end();
  expect(t.over).toEqual({ code: undefined });
  expect(THINKING_MS).toBeGreaterThan(PAUSE_MS * 2);
});

// A service that streams words and decides itself when the person has finished ------
test("a streaming service: its own end of the turn counts, but nobody ends on 'because'", async () => {
  const { transcriber, state } = streamingService(["it doubles because", "no it does not"]);
  const { t, pass, answer, phase } = setUp({ service: transcriber });
  await pass(1000);
  expect(state.seconds, "silence isn't sent").toEqual([]);
  await pass(1000, VOICE);
  await pass(THINKING_MS - 300);
  expect(t.sent, "it was sure, but this is still thinking").toEqual([]);
  await pass(600);
  expect(t.sent).toEqual(["it doubles because"]);
  answer({ text: "Not quite. Try again.", streaming: false });
  await pass(3000);
  expect(t.spoke).toEqual(["Not quite.", "Try again."]);
  expect(state.seconds, "nothing is sent while it reads").toHaveLength(1);
  expect(phase()).toBe("listening");
  await pass(1000, VOICE);
  await pass(SURE_MS + 150);
  expect(SURE_MS + 150, "sooner than the page would").toBeLessThan(PAUSE_MS);
  expect(t.sent[1]).toBe("no it does not");
  expect(state).toMatchObject({ broken: [], open: 0 });
});

test("a streaming service: the end is where it says, not where the page would put it", async () => {
  const { transcriber, state } = streamingService(["one two three four"], { turnAfter: 3000 });
  const { t, pass } = setUp({ service: transcriber });
  await pass(500);
  await pass(500, VOICE);
  await pass(PAUSE_MS + 700);
  expect(t.sent, "still thinking, it says").toEqual([]);
  await pass(600, VOICE);
  await pass(3400);
  expect(t.sent).toEqual(["one two three four"]);
  expect(state).toMatchObject({ broken: [], open: 0 });
  expect(state.seconds).toHaveLength(1);
});

test("a streaming service that never says so is not waited for for ever", async () => {
  const { transcriber } = streamingService(["one two"], { silent: true });
  const { t, pass } = setUp({ service: transcriber });
  await pass(500);
  await pass(800, VOICE);
  await pass(5000);
  expect(t.sent).toEqual([]);
  await pass(4000);
  expect(t.sent).toEqual(["one two"]);
});

test("a streaming service that fails keeps the sound for another try", async () => {
  const { transcriber, state } = streamingService(["here it goes"]);
  state.failures = 1;
  const { t, pass, phase } = setUp({ service: transcriber });
  await pass(500);
  await pass(800, VOICE);
  await pass(SURE_MS + 150);
  expect(phase()).toBe("paused");
  t.troubles[0].again!();
  await pass(200);
  expect(t.sent).toEqual(["here it goes"]);
});

test("dictation with a streaming service: its turns end nothing, and a failure can be tried again", async () => {
  const { transcriber, state } = streamingService(["two words more"]);
  state.failures = 1;
  const ends: any[] = [];
  let heard!: MicOptions["heard"];
  const dictation = createDictation(
    { shares: true, transcriber, openMic: async (o) => ((heard = o.heard), { level: () => 1, mute() {}, close() {} }) },
    { phase() {}, over: (end) => ends.push(end) },
  );
  await vi.advanceTimersByTimeAsync(400);
  for (const [loud, n] of [[0.3, 8], [0, 40], [0.3, 8]]) for (let i = 0; i < n; i++) heard!(new Float32Array(800).fill(loud), 0);
  expect(ends, "a pause is no end here").toEqual([]);
  expect(dictation.wordsAt()).toBeGreaterThan(0);
  dictation.finish();
  await vi.advanceTimersByTimeAsync(200);
  expect(ends[0]).toMatchObject({ trouble: "service" });
  ends[0].again();
  await vi.advanceTimersByTimeAsync(200);
  expect(ends[1].text).toBe("two words more");
  expect(ends[1].said.map((w: { text: string }) => w.text)).toEqual(["two", "words", "more"]);
  expect(state).toMatchObject({ broken: [], open: 0 });
});

test("dictation: words, none, a failure that can be tried again, and cancelling", async () => {
  const run = (answers: (string | Error)[], live = false) => {
    const ends: any[] = [];
    const phases: string[] = [];
    let closed = 0;
    const dictation = createDictation(
      {
        shares: true,
        openMic: async () => ({ level: () => 0.5, mute() {}, close: () => void closed++ }),
        transcriber: { ownMic: live, turns: false, start: () => ({ hear() {}, cancel() {}, finish: async () => { const a = answers.shift()!; if (a instanceof Error) throw a; return a; } }) },
      },
      { phase: (p) => phases.push(p), over: (end) => ends.push(end) },
    );
    return { dictation, ends, phases, closed: () => closed };
  };
  const ok = run(["Some words."]);
  await vi.advanceTimersByTimeAsync(10);
  expect(ok.dictation.level()).toBe(0.5);
  ok.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(ok.phases).toEqual(["starting", "listening", "writing"]);
  expect(ok.ends).toEqual([{ text: "Some words.", trouble: undefined }]);
  expect(ok.closed()).toBe(1);
  const none = run([" "]);
  await vi.advanceTimersByTimeAsync(10);
  none.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(none.ends[0].trouble).toBe("unheard");
  const failed = run([new VoiceTrouble("service"), "At last."]);
  await vi.advanceTimersByTimeAsync(10);
  failed.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(failed.ends[0].trouble).toBe("service");
  failed.ends[0].again();
  await vi.advanceTimersByTimeAsync(10);
  expect(failed.ends[1].text).toBe("At last.");
  const cancelled = run(["never"]);
  await vi.advanceTimersByTimeAsync(10);
  cancelled.dictation.cancel();
  cancelled.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(cancelled.ends).toEqual([{}]);
});

test("dictation: when each word was said, as far as that is known", async () => {
  const begun = Date.now();
  const dictate = (when?: () => { text: string; at: number }[]) => {
    const ends: any[] = [];
    let words!: (text: string) => void;
    const dictation = createDictation(
      {
        shares: false,
        openMic: async () => ({ level: () => 0, mute() {}, close() {} }),
        transcriber: { ownMic: true, turns: false, start: (on) => ((words = on.words!), { hear() {}, cancel() {}, finish: async () => "this bit is wrong", when }) },
      },
      { phase() {}, over: (end) => ends.push(end) },
    );
    return { dictation, ends, words: (text: string) => words(text) };
  };
  const live = dictate();
  await vi.advanceTimersByTimeAsync(3000);
  live.words("this bit");
  await vi.advanceTimersByTimeAsync(5000);
  live.words("this bit is wrong");
  live.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  const { said } = live.ends[0];
  expect(said.map((w: any) => w.text)).toEqual(["this", "bit", "is", "wrong"]);
  for (const [i, [from, to]] of [[2, 3], [2, 3], [7, 8], [7, 8]].entries()) expect(said[i].at - begun, said[i].text).toSatisfy((ms: number) => ms >= from * 1000 && ms <= to * 1000);
  const exact = ["this", "bit", "is", "wrong"].map((text, i) => ({ text, at: begun + i * 1000 }));
  const service = dictate(() => exact);
  service.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(service.ends[0].said).toEqual(exact);
  const silent = dictate();
  await vi.advanceTimersByTimeAsync(3000);
  silent.dictation.finish();
  await vi.advanceTimersByTimeAsync(10);
  expect(silent.ends[0], "only the text at the end: it would be a guess").toEqual({ text: "this bit is wrong", trouble: undefined });
});

test("maths is put in better words while something else is read, and nobody waits for them for long", async () => {
  const { t, pass, answer } = setUp();
  await pass(500);
  t.phrased = "x squared is four.";
  answer({ text: "First this. So $x^2 = 4$. Then that. And $y^2 = 9$. Then $z^2 = 1$. Go $w^2$." });
  expect(t.asked, "a few sentences ahead, only those with maths").toEqual(["So $x^2 = 4$.", "And $y^2 = 9$."]);
  await pass(1100);
  expect(t.said.at(-1)).toBe("x squared is four.");
  // The next answers take too long, or never come.
  t.phrasing = 20_000;
  t.phrased = new Error("down");
  await pass(4000);
  expect(t.said).toEqual(["First this.", "x squared is four.", "Then that.", "x squared is four.", "Then z squared equals one."]);
  expect(t.asked).toEqual(["So $x^2 = 4$.", "And $y^2 = 9$.", "Then $z^2 = 1$."]);
});

test("a first sentence with maths waits for its words for a moment, then uses the rules'", async () => {
  const { t, pass, answer, phase } = setUp();
  await pass(500);
  t.phrasing = 60_000;
  answer({ text: "So $x^2 = 4$. Right?", streaming: false });
  await pass(1000);
  expect([t.said, phase()]).toEqual([[], "thinking"]);
  await pass(700);
  expect(t.said).toEqual(["So x squared equals four."]);
  await pass(2500);
  expect(t.spoke).toEqual(["So x squared equals four.", "Right?"]);
  expect(phase()).toBe("listening");
});

test("while something else has the microphone it is closed, and nothing is said into it by mistake", async () => {
  const { t, pass, phase, conversation } = setUp();
  await pass(1000);
  await pass(600, VOICE);
  const giveBack = conversation.lend(true);
  expect(t.micClosed).toBe(true);
  t.answers = ["Xin chào."];
  await pass(4000, VOICE);
  await pass(3000);
  expect(t.sent, "what is said to the card isn't a message").toEqual([]);
  expect(phase()).toBe("listening");
  t.micClosed = false;
  giveBack();
  giveBack();
  await pass(500);
  expect(t.micClosed, "it is open again").toBe(false);
  t.answers = ["What does it mean?"];
  await pass(1500, VOICE);
  await pass(PAUSE_MS + 600);
  expect(t.sent).toEqual(["What does it mean?"]);
});

test("a reply waits while a phrase is heard, and goes on at the sentence it stopped at", async () => {
  const { t, pass, answer, phase, conversation } = setUp();
  await pass(500);
  answer({ text: "One thing. Two things. Three things.", streaming: false });
  await pass(1100);
  expect(t.said).toEqual(["One thing.", "Two things."]);
  const first = conversation.lend(false);
  const second = conversation.lend(false);
  await pass(3000);
  expect(t.said.length, "quiet meanwhile").toBe(2);
  first();
  await pass(500);
  expect(t.said.length, "somebody still has it").toBe(2);
  second();
  await pass(3500);
  expect(t.said).toEqual(["One thing.", "Two things.", "Two things.", "Three things."]);
  expect(phase()).toBe("listening");
});

test("asked to wait just after its last sentence, it listens when that is over", async () => {
  for (const after of [900, 1050, 1200, 1500]) {
    const { t, pass, answer, phase, conversation } = setUp();
    await pass(500);
    answer({ text: "One thing.", streaming: false });
    await pass(after);
    const giveBack = conversation.lend(false);
    await pass(3000);
    giveBack();
    await pass(3000);
    expect(phase(), after + " ms after it began").toBe("listening");
    t.answers = ["Go on."];
    await pass(900, VOICE);
    await pass(PAUSE_MS + 900);
    expect(t.sent).toEqual(["Go on."]);
  }
});

test("it knows which reply it still has to read, so that nobody hears that twice", async () => {
  const { t, pass, answer, phase, conversation } = setUp();
  await pass(500);
  expect(conversation.reads(undefined)).toBe(false);
  answer({ text: "One thing. Two things.", streaming: false });
  expect([conversation.reads("r1"), conversation.reads("r0")]).toEqual([true, false]);
  const giveBack = conversation.lend(conversation.reads("r1"));
  expect(conversation.reads("r1"), "what borrowed the voice reads it").toBe(false);
  await pass(1000);
  giveBack();
  await pass(3000);
  expect(t.said).toEqual(["One thing."]);
  expect(phase()).toBe("listening");
});

test("a reply isn't read on once the person records", async () => {
  const { t, pass, answer, phase, conversation } = setUp();
  await pass(500);
  answer({ text: "Say hello. Take your time.", streaming: false });
  await pass(300);
  const giveBack = conversation.lend(true);
  await pass(1000);
  giveBack();
  await pass(2000);
  expect(t.said).toEqual(["Say hello."]);
  expect(phase()).toBe("listening");
});

test("words said before a phrase was played still count", async () => {
  const { t, pass, conversation } = setUp();
  await pass(1000);
  t.answers = ["What does xin chào mean?"];
  await pass(1200, VOICE);
  const giveBack = conversation.lend(false);
  await pass(1000);
  expect(t.sent).toEqual(["What does xin chào mean?"]);
  giveBack();
});

test("a message has the times of its words, over all its pieces", async () => {
  const { service, ...rest } = { service: streamingService(["this side here is", "four long"]) };
  const { t, pass } = setUp({ service: service.transcriber, ...rest });
  await pass(500);
  const begun = Date.now();
  await pass(800, VOICE);
  await pass(6000);
  expect(t.sent).toEqual(["this side here is"]);
  expect(t.timed.map((w) => w.text)).toEqual(["this", "side", "here", "is"]);
  expect(t.timed.every((w, i) => !i || w.at >= t.timed[i - 1].at)).toBe(true);
  // From when they came, so only nearly.
  expect(Math.abs(t.timed[3].at - begun)).toBeLessThan(1200);
});

test("what goes along is made ready once they have probably finished, and again if they go on", async () => {
  const own = setUp({ live: true });
  await own.pass(500);
  own.t.words("yes it");
  await own.pass(400);
  own.t.words("yes it does");
  await own.pass(500);
  expect(own.t.ready, "the next word may still come").toEqual([]);
  await own.pass(500);
  own.t.words("yes it does because it");
  await own.pass(1500);
  expect(own.t.ready).toEqual(["yes it does", "yes it does because it"]);
  expect(own.t.sent, "well before it goes").toEqual([]);
  const { t, pass } = setUp({ service: streamingService(["why is that", "I mean here"]).transcriber });
  await pass(1000);
  await pass(1000, VOICE);
  await pass(1300);
  expect([t.ready, t.sent], "the service says so").toEqual([["why is that"], []]);
  await pass(1000);
  expect(t.sent).toEqual(["why is that"]);
  expect(t.ready).toHaveLength(1);
});

test("what the reply shows waits for the voice to come to the sentence before it", async () => {
  const { t, pass, answer, conversation } = setUp();
  await pass(500);
  t.answers = ["Where is it?"];
  await pass(800, VOICE);
  await pass(PAUSE_MS + 500);
  const seen: string[] = [];
  const show = (what: string) => t.show(() => seen.push(what));
  show("before a word");
  expect(seen, "nothing to wait for").toEqual(["before a word"]);
  answer({ text: "Your first line is fine. Now look here." });
  show("ring");
  answer({ text: "Your first line is fine. Now look here.\n\nWhat is five less?" });
  show("note");
  expect(seen).toHaveLength(1);
  await pass(1100);
  expect(t.said.at(-1)).toBe("Now look here.");
  expect(seen).toEqual(["before a word", "ring"]);
  // Talking over it: the teacher takes the rest to be there.
  await pass(900, VOICE);
  expect(seen).toEqual(["before a word", "ring", "note"]);
  conversation.end();
});

test("a sentence before something that is shown is read without waiting for more, and doesn't hold it up", async () => {
  for (const text of ["I'll put it back.", "I'll put it back.\n\n", "[[w_Source0001]]"]) {
    const { t, pass, answer, conversation } = setUp();
    await pass(500);
    t.answers = ["Where is it?"];
    await pass(800, VOICE);
    await pass(PAUSE_MS + 500);
    answer({ text });
    const seen: string[] = [];
    t.show(() => seen.push("mark"));
    await pass(50);
    expect([t.said, seen], text).toEqual([text[0] === "I" ? ["I'll put it back."] : [], ["mark"]]);
    await pass(3000);
    t.show(() => seen.push("later"));
    expect(seen, "read already").toEqual(["mark", "later"]);
    answer({ text: text + " It is green.", streaming: false });
    await pass(3000);
    expect(t.said.at(-1), "nothing is lost or read twice").toBe("It is green.");
    conversation.end();
  }
});
