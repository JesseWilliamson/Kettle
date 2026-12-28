// The phrases of a language being learnt, in the middle of a reply that the usual
// voice reads (aloud.ts cuts it at them). ElevenLabs' quick model takes one voice
// for each connection, so a phrase isn't asked for there: it is the sound that a
// click on it plays, made once and free ever after (lib/speech/voice.ts). It goes
// into the same `Sound` as the usual voice. So the two follow one another without
// a hole, one stop ends both, and a conversation doesn't hear itself: browsers take
// out of the microphone only what the page itself plays.
import type { Sound } from "./sound";
import { type Speaker, VoiceTrouble } from "./types";

/** Phrases that are asked for before their turn. Each takes a second or two, and is
    paid for even if nobody hears it. */
const AHEAD = 3;
/** Silence for a phrase that isn't there in time (ms). Then the usual voice reads its
    words. A pause does less harm to a learner than the wrong sound. */
export const LATE_MS = 2_500;
/** What a phrase usually takes to be made, and a letter to be read (ms). */
const MAKING_MS = 1_500;
const LETTER_MS = 60;
/** Sound that the browser holds for this long won't be heard at all. */
const HELD_MS = 2_000;
const TICK_MS = 40;

type Asked = { sound?: AudioBuffer; failed?: true; settled: Promise<void> };

/** Reads what has a language with `spoken`, and the rest with the usual voice. Where
    a phrase has no sound the usual voice reads that too. */
export function speakerWithPhrases(usual: Speaker, sound: Sound, spoken: (phrase: { lang: string; text: string }) => Promise<AudioBuffer>): Speaker {
  /** Those of this reply. One that failed isn't tried again until the next. */
  const asked = new Map<string, Asked>();
  /** What is about to be read, and the phrase after it if that comes at once. */
  let first: Asked | undefined;
  let begun = false;
  /** What is waited for, or the phrase that is heard; and what follows it. */
  let current: { heard: boolean; next?: [text: string, lang?: string]; stop: () => void } | undefined;
  /** The phrase that is read next, by the usual voice if it fails. */
  let following: object | undefined;

  function ask(text: string, lang: string): Asked {
    const key = lang + " " + text;
    let mine = asked.get(key);
    if (!mine) {
      const made: Asked = { settled: spoken({ lang, text }).then((sound) => void (made.sound = sound), () => void (made.failed = true)) };
      asked.set(key, (mine = made));
    }
    return mine;
  }
  function next(text: string, lang?: string) {
    // The usual voice would be heard before what isn't there yet.
    if (current && !current.heard) return void (current.next = [text, lang]);
    const mine = lang ? ask(text, lang) : undefined;
    const me = (following = {});
    const give = () => {
      if (following !== me) return;
      // Its connection may not have been needed until now, or was lost meanwhile.
      if (current) usual.prepare?.();
      usual.next?.(text);
    };
    if (!mine || mine.failed) give();
    else void mine.settled.then(() => mine.failed && give());
  }
  /** Reads it once `phrase` is there, or has failed, or `late` is over. */
  function say(text: string, phrase: Asked, late: number, itself: boolean, sounds?: () => void): Promise<boolean> {
    return new Promise((resolve, reject) => {
      let waiting: ReturnType<typeof setTimeout> | undefined;
      let ticking: ReturnType<typeof setInterval> | undefined;
      const me: NonNullable<typeof current> = (current = { heard: false, stop: () => over(() => resolve(false)) });
      function over(end: () => void) {
        clearTimeout(waiting);
        clearInterval(ticking);
        if (current === me) current = undefined;
        end();
      }
      function begin() {
        if (current !== me || me.heard) return;
        clearTimeout(waiting);
        if (itself && phrase.sound) {
          me.heard = true;
          const end = sound.whole(phrase.sound);
          const since = Date.now();
          ticking = setInterval(() => {
            if (sound.now() >= end) over(() => resolve(true));
            else if (!sound.runs() && Date.now() - since > HELD_MS) over(() => reject(new VoiceTrouble("down")));
          }, TICK_MS);
          sounds?.();
        } else over(() => resolve(usual.say(text, sounds)));
        if (me.next) next(...me.next);
      }
      if (phrase.sound || phrase.failed) return begin();
      void phrase.settled.then(begin);
      waiting = setTimeout(begin, late);
    });
  }
  function reset() {
    asked.clear();
    first = following = undefined;
    begun = false;
  }
  return {
    unlock: () => usual.unlock(),
    prepare: () => usual.prepare?.(),
    drop: () => usual.drop?.(),
    say(text, sounds, lang) {
      following = undefined;
      const opening = !begun;
      begun = true;
      if (lang) return say(text, ask(text, lang), LATE_MS, true, sounds);
      // "The word" is said sooner than its phrase is made. The silence is better
      // before the first word of a reply than in the middle of its first sentence.
      const early = MAKING_MS - text.length * LETTER_MS;
      return opening && first && early > 0 ? say(text, first, early, false, sounds) : usual.say(text, sounds);
    },
    next,
    soon(pieces) {
      const phrases = pieces.filter((p) => p.lang).slice(0, AHEAD).map(({ said, lang }) => ask(said, lang!));
      first = pieces[1]?.lang ? phrases[0] : undefined;
    },
    done() {
      reset();
      usual.done?.();
    },
    stop() {
      reset();
      usual.stop();
      sound.stop();
      current?.stop();
    },
  };
}
