// A conversation: listen, notice that the person has finished, send, read the
// reply aloud while it streams, listen again. It knows a chat only as a Partner
// (partner.ts) and sound only through the parts in types.ts, so it runs in
// tests without a browser. See cloud/VOICE.md.
import type { Question } from "@/lib/schema/chat";
import type { Word } from "@/lib/schema/timeline";
import { type Apart, createReader, type Find, type NameOf, type Sentence } from "./aloud";
import type { VoiceEnvironment } from "./dictation";
import { createHearing, createOverhearing } from "./hearing";
import type { Mic } from "./mic";
import { RATE } from "./pcm";
import { AHEAD, createPhrasing } from "./phrasing";
import { refuses, type Speaker, type Trouble, troubleOf, type Utterance } from "./types";
import { createTimes } from "./when";
import { isEcho, unfinished } from "./words";

/** writing: what was said is becoming text. paused: that failed, and can be tried again. */
export type ConversationPhase = "starting" | "listening" | "writing" | "thinking" | "speaking" | "paused";
export type Reply = {
  /** Stays the same while the reply streams and after. */
  key: string;
  text: string;
  streaming: boolean;
  failed: boolean;
  /** Pages and diagrams in it. */
  shown: string[];
  question?: Question;
};
export type Partner = {
  /** The chat's id, once it has one. */
  chat(): string | undefined;
  /** The languages it teaches now. */
  taught(): string[];
  /** The reply at the end of the chat, if this page asked for it. */
  reply(): Reply | undefined;
  busy(): boolean;
  /** `show` is given what the reply puts on the whiteboard or the calculator, to be run when the voice has come that far. */
  subscribe(changed: () => void, show: (run: () => void) => void): () => void;
  /** They have probably finished, with these words: what goes along can be made ready. */
  soon?(words: Word[]): void;
  /** Sends what was said, with whatever is attached. False when it couldn't. */
  send(text: string, words: Word[]): Promise<boolean>;
  stop(): void;
  nameOf: NameOf;
  apart: Apart;
  find?: Find;
};

/** This much quiet ends a turn. People who learn stop to think, so it is longer
    than an assistant's, and much longer after "because…" or "um". */
export const PAUSE_MS = 1_700;
export const THINKING_MS = 4_200;
/** Quiet after a service has said that the person has finished: they may add
    something, as people do who explain. */
export const SURE_MS = 1_500;
/** Quiet after which they have probably finished, where no service says so. */
const SOON_MS = 600;
/** The longest quiet a service that decides itself is waited for. */
const SILENT_MS = 8_000;
/** A noise without a word for this long was nobody, and costs money. */
const WORDLESS_MS = 12_000;
/** Sound kept from before a voice was noticed, so its first word isn't cut. */
const BEFORE_MS = 700;
/** Quiet after its own voice, before it listens. */
const BREATH_MS = 250;
/** Pieces it knows its own voice by. A sentence with phrases has several. */
const KNOWN = 8;
/** Nobody said anything for this long: it ends. */
export const FORGOTTEN_MS = 10 * 60_000;

export function createConversation(
  { transcriber, openMic, shares, speaker, sayMaths }: VoiceEnvironment & { speaker: Speaker; sayMaths: (maths: string) => Promise<string | null> },
  partner: Partner,
  on: {
    phase: (phase: ConversationPhase) => void;
    /** Something to tell the person; the conversation goes on. */
    trouble: (trouble: Trouble, again?: () => void) => void;
    over: (trouble?: Trouble) => void;
  },
) {
  const now = () => performance.now();
  const hearing = createHearing();
  const overhearing = createOverhearing();
  let phase: ConversationPhase = "starting";
  let ended = false;
  let muted = false;
  /** How many others on the page have the microphone, or need quiet (`lend`). */
  let lent = 0;
  /** Changes when they get it. */
  let lendings = 0;
  let mic: Mic | undefined;
  let lastHeard = now();
  /** Changes whenever what was under way no longer counts. */
  let turn = 0;

  // Hearing -------------------------------------------------------------------
  let before: Float32Array[] = [];
  let part: Utterance | undefined;
  let words = "";
  let times = createTimes();
  let wordsAt = 0;
  /** The service says that the person has finished. */
  let theirEnd = false;
  /** The words with which they had probably finished. */
  let enough = "";
  /** The last piece had its words before it ended. */
  let knew = false;
  /** What was said in this turn, piece by piece; undefined while it is written. */
  let said: (string | undefined)[] = [];
  /** The same, word by word with the times. */
  let spoken: Word[][] = [];
  let waiting: ReturnType<typeof setTimeout> | undefined;

  // Reading -------------------------------------------------------------------
  let seen = partner.reply()?.key;
  let reader: ReturnType<typeof createReader> | undefined;
  let finished = false;
  let queue: Sentence[] = [];
  const phrasing = createPhrasing(sayMaths, () => ended || readOn());
  let reading: Pick<Sentence, "said" | "lang"> | undefined;
  /** The last things read, to know its own voice by. */
  let readAloud: string[] = [];
  /** How far in the reply the voice has come, and what is to be shown further on. */
  let reached = 0;
  let toShow: { at: number; run: () => void }[] = [];
  /** Someone talked over it: it goes on if that was nothing. */
  let held = false;
  /** This browser can't read aloud: replies are only shown. */
  let silent = false;
  /** Resolves once a reply that was stopped has let go of the chat. */
  let whenFree: (() => void) | undefined;

  function to(next: ConversationPhase) {
    if (ended || phase === next) return;
    phase = next;
    on.phase(next);
  }
  function drop() {
    turn++;
    clearTimeout(waiting);
    part?.cancel();
    part = undefined;
    said = [];
    spoken = [];
    // It won't be read, or not now, and the teacher takes it to be there.
    reach();
  }

  function listen() {
    drop();
    held = false;
    before = [];
    hearing.again();
    to("listening");
    if (muted || lent) return;
    transcriber.prepare?.();
    if (transcriber.ownMic) begin();
  }
  function begin() {
    clearTimeout(waiting);
    words = enough = "";
    const heardAt = (times = createTimes());
    wordsAt = now();
    theirEnd = false;
    const mine = transcriber.start({
      words(text) {
        if (part !== mine) return;
        words = text;
        heardAt.hear(text);
        theirEnd = false;
        lastHeard = wordsAt = now();
      },
      turn() {
        if (part !== mine) return;
        theirEnd = true;
        soon();
        // The voice takes a second to get ready, and a reply may be faster.
        if (!silent) speaker.prepare?.();
        check();
      },
      trouble(code) {
        if (part !== mine) return;
        // It keeps what it had, which may be the whole of it.
        if ((code === "service" || code === "long" || refuses(code)) && words) endPart();
        else if (code === "long") listen();
        else if (mic && (code === "device" || code === "taken")) {
          // The browser couldn't share the microphone after all: go without the level.
          mic.close();
          mic = undefined;
          listen();
        }
        else end(code);
      },
    });
    part = mine;
    if (!transcriber.ownMic) before.forEach((samples) => mine.hear(samples));
    before = [];
    to("listening");
  }
  function heard(samples: Float32Array, db: number) {
    if (ended || muted || lent) return;
    const at = now();
    const ms = (samples.length / RATE) * 1000;
    before.push(samples);
    while (before.length * ms > BEFORE_MS) before.shift();
    if (phase === "speaking") {
      hearing.learn(db, at);
      return void (overhearing.hear(db, at, ms) && interrupt(true));
    }
    if (phase === "starting" || phase === "paused") return;
    const started = hearing.hear(db, at, ms);
    if (hearing.talking()) lastHeard = Math.max(lastHeard, at - hearing.quietFor(at));
    if (phase === "thinking") return void (started && interrupt(true));
    if (part) part.hear(samples);
    else if (started) begin();
    check();
  }
  function soon() {
    if (!words || words === enough) return;
    enough = words;
    partner.soon?.([...spoken.flatMap((piece) => piece ?? []), ...times.of(words, part?.when?.())]);
  }
  /** Ends the turn once it has been quiet for long enough. */
  function check() {
    if (ended || muted || lent) return;
    const at = now();
    if (phase === "listening" && at - lastHeard > FORGOTTEN_MS) return end("quiet");
    if (phase !== "listening" || !part) return;
    if (!transcriber.ownMic) {
      // A service that knows when the person has finished is asked, but nobody
      // ends on "because". Without words, or when it says nothing, the pause
      // decides after all.
      if (!words && transcriber.turns && at - wordsAt > WORDLESS_MS) return held ? goOn() : listen();
      const pause = unfinished(words) ? THINKING_MS : !transcriber.turns || !words ? PAUSE_MS : theirEnd ? SURE_MS : SILENT_MS;
      if (!transcriber.turns && hearing.quietFor(at) >= SOON_MS) soon();
      return void (hearing.quietFor(at) >= pause && endPart());
    }
    if (!words) {
      // A sound without words; it may still have been the page's own voice.
      if (held && at - wordsAt > THINKING_MS) goOn();
      return;
    }
    if (at - wordsAt >= SOON_MS) soon();
    const pause = unfinished(words) ? THINKING_MS : PAUSE_MS;
    // Words arrive after they are said, so without a level it waits a little
    // more, and also for a voice too quiet to stand out from the room.
    if (mic && hearing.talking() ? hearing.quietFor(at) >= pause && at - wordsAt >= 500 : at - wordsAt >= pause + 300) endPart();
  }
  function endPart() {
    const mine = part;
    if (!mine) return;
    part = undefined;
    knew = !!words;
    hearing.again();
    const slot = said.push(undefined) - 1;
    const heardAt = times;
    to("writing");
    const started = turn;
    const write = () =>
      mine.finish().then(
        (text) => {
          if (ended || started !== turn) return mine.cancel();
          said[slot] = text.trim();
          spoken[slot] = heardAt.of(text, mine.when?.());
          // They went on in the meantime.
          if (part || said.includes(undefined)) return;
          decide(said.filter(Boolean).join(" "));
        },
        (e) => {
          if (ended || started !== turn) return;
          if (refuses(troubleOf(e))) return end(troubleOf(e));
          to("paused");
          on.trouble(troubleOf(e), () => {
            if (ended || started !== turn) return;
            to("writing");
            void write();
          });
        },
      );
    void write();
  }
  function decide(text: string) {
    if (!text || (held && isEcho(text, readAloud.join(" ")))) return held ? goOn() : listen();
    // Where the words were known the pause was right already.
    if (transcriber.ownMic || transcriber.turns || knew || muted || !unfinished(text)) return void submit(text);
    // "It doubles, because…": more is probably coming.
    to("listening");
    waiting = setTimeout(() => void submit(text), THINKING_MS - PAUSE_MS);
  }
  async function submit(text: string) {
    const words = spoken.flat();
    drop();
    held = false;
    queue = [];
    // What is left of the last reply isn't read any more.
    reader = undefined;
    to("thinking");
    if (!silent) speaker.prepare?.();
    const mine = turn;
    if (partner.busy()) {
      partner.stop();
      if (partner.busy()) await new Promise<void>((resolve) => (whenFree = resolve));
    }
    if (ended || mine !== turn) return;
    lastHeard = now();
    if (!(await partner.send(text, words)) && !ended && mine === turn) listen();
  }

  // The reply -------------------------------------------------------------------
  /** The voice begins a sentence that ends at `to`, or won't go on. */
  function reach(to = Infinity) {
    if (to < Infinity) reached = Math.max(reached, to);
    const due = toShow.filter(({ at }) => at <= to);
    toShow = toShow.filter(({ at }) => at > to);
    due.forEach(({ run }) => run());
  }
  /** What is shown now in the reply belongs to the sentence before it, and comes with that. */
  function show(run: () => void) {
    changed();
    const text = partner.reply()?.text.trimEnd() ?? "";
    if (ended || silent || held || !reader || reached >= text.length) return run();
    // That sentence is over, though nothing comes after it yet.
    queue.push(...reader.read(text, true));
    toShow.push({ at: text.length, run });
    readOn();
  }
  function changed() {
    if (ended) return;
    if (!partner.busy()) whenFree?.();
    const reply = partner.reply();
    if (!reply) return;
    if (reply.key !== seen) {
      seen = reply.key;
      // Also when it was typed, or answered on a card, in the meantime.
      drop();
      reached = 0;
      // What is ready for this reply stays: stopping would hang up.
      if (reading) speaker.stop();
      if (!silent) speaker.prepare?.();
      reading = undefined;
      held = false;
      queue = [];
      readAloud = [];
      finished = false;
      reader = createReader(partner.nameOf, partner.apart, partner.find);
      hearing.again();
      to("thinking");
    }
    if (!reader) return;
    queue.push(...reader.read(reply.text, !reply.streaming));
    if (!reply.streaming && !finished) {
      finished = true;
      queue.push(...reader.ending(reply));
    }
    readOn();
  }
  function readOn() {
    if (ended || held || lent) return;
    if (!silent) {
      phrasing.ahead(queue.slice(0, AHEAD));
      // Phrases too while the rest of their sentence is still being written.
      speaker.soon?.([...queue, ...(reader?.coming(partner.reply()?.text ?? "") ?? [])]);
    }
    // Only the next one: what is asked for and not heard is paid all the same.
    if (reading) {
      const words = queue.length ? phrasing.words(queue[0], true) : undefined;
      if (words === undefined) return;
      const { to, lang } = queue[0];
      queue[0] = { said: words, to, lang };
      return void speaker.next?.(words, lang);
    }
    if (phase === "listening" || phase === "writing" || phase === "paused") return;
    if (silent) {
      queue = [];
      reach();
    }
    const next = queue.length ? phrasing.words(queue[0]) : undefined;
    // Its words are on their way.
    if (queue.length && next === undefined) return;
    const { to: end, lang } = queue.shift() ?? {};
    if (next === undefined) {
      // All there is has been read.
      reach();
      if (!finished || !reader) return to("thinking");
      const mine = ++turn;
      reader = undefined;
      speaker.done?.();
      setTimeout(() => !ended && mine === turn && !held && listen(), phase === "speaking" ? BREATH_MS : 0);
      return;
    }
    const piece = (reading = { said: next, lang });
    readAloud = [...readAloud.slice(-KNOWN + 1), next];
    if (phase !== "speaking") overhearing.begin(now());
    to("speaking");
    if (end !== undefined) reach(end);
    const mine = turn;
    speaker.say(next, undefined, lang).then(
      () => {
        if (ended || mine !== turn || reading !== piece) return;
        reading = undefined;
        lastHeard = now();
        readOn();
      },
      () => {
        if (ended || mine !== turn) return;
        reading = undefined;
        silent = true;
        on.trouble("mute");
        readOn();
      },
    );
    readOn();
  }
  function interrupt(byVoice: boolean) {
    if (ended || (phase !== "speaking" && phase !== "thinking")) return;
    const cut = reading;
    drop();
    reading = undefined;
    if (cut) speaker.stop();
    if (!byVoice) {
      reader = undefined;
      queue = [];
      return listen();
    }
    if (cut) queue.unshift(cut);
    held = true;
    hearing.again();
    hearing.begin(now());
    lastHeard = now();
    begin();
  }
  /** What sounded like someone was nobody: back to the sentence it stopped at. */
  function goOn() {
    drop();
    held = false;
    hearing.again();
    overhearing.begin(now(), true);
    to("thinking");
    if (!reader && !queue.length) return listen();
    readOn();
  }

  // The whole ---------------------------------------------------------------------
  /** Opens the microphone and goes on: listens, or reads what waits to be read. */
  function open() {
    const mine = lendings;
    const ready = () => (phase === "thinking" ? readOn() : (phase === "starting" || phase === "listening") && listen());
    if (transcriber.ownMic && !shares) return void ready();
    openMic({ calls: true, heard, ended: () => (transcriber.ownMic ? (mic = undefined) : end("taken")) }).then(
      (opened) => {
        if (ended || mine !== lendings) return opened.close();
        mic = opened;
        mic.mute(muted);
        ready();
      },
      (e) => {
        if (ended || mine !== lendings) return;
        // Recognition may still get it, without a level.
        if (transcriber.ownMic && troubleOf(e) !== "blocked") ready();
        else end(troubleOf(e));
      },
    );
  }
  function end(trouble?: Trouble) {
    if (ended) return;
    ended = true;
    turn++;
    clearInterval(ticking);
    clearTimeout(waiting);
    off();
    reach();
    part?.cancel();
    speaker.stop();
    mic?.close();
    on.over(trouble);
  }
  const off = partner.subscribe(changed, show);
  // Without the microphone's sound there is nothing else to go by.
  const ticking = setInterval(() => !mic && check(), 200);
  speaker.unlock();
  on.phase("starting");
  open();

  return {
    end: () => end(),
    fail: end,
    /** The person taps to talk now. */
    interrupt: () => phase === "speaking" && interrupt(false),
    /** Closes the microphone for a while. What was being said counts. */
    mute(on: boolean) {
      if (ended || muted === on) return;
      muted = on;
      mic?.mute(on);
      lastHeard = now();
      if (phase !== "listening") return;
      if (!on) return said.length ? undefined : listen();
      if (part && (transcriber.ownMic ? words : hearing.talking())) endPart();
      else if (!said.length) drop();
    },
    /**
     * Closes the microphone and keeps quiet until the function it gives is
     * called. A reply that is being read goes on afterwards at the sentence it
     * stopped at. `skip`: it doesn't, and what was just said no longer counts.
     */
    lend(skip: boolean) {
      if (ended) return () => {};
      lent++;
      lendings++;
      if (reading) {
        speaker.stop();
        queue.unshift(reading);
        reading = undefined;
      }
      if (skip && !partner.busy()) {
        drop();
        queue = [];
        reader = undefined;
        held = false;
        to("listening");
      } else if (phase === "speaking") {
        // In the breath after the last sentence there is nothing left to go on with.
        drop();
        to(reader || queue.length ? "thinking" : "listening");
      } else if (phase === "listening") {
        // As when the microphone is turned off: what was being said counts.
        if (part && (transcriber.ownMic ? words : hearing.talking())) endPart();
        else if (held) goOn();
        else if (!said.length) drop();
      }
      mic?.close();
      mic = undefined;
      let mine = true;
      return () => {
        if (!mine) return;
        mine = false;
        if (--lent || ended) return;
        lastHeard = now();
        open();
      };
    },
    level: () => mic?.level(),
    reading: () => phase === "speaking",
    /** Whether some of this reply is still to be read. */
    reads: (key?: string) => !!key && key === seen && (!!reader || !!queue.length || !!reading),
  };
}
export type Conversation = ReturnType<typeof createConversation>;
