// Reads one finished reply aloud because somebody asked for it. What is said of
// it is the same as in a conversation (aloud.ts), but all of it is there and
// nobody is listened to, so this only goes from one sentence to the next. A
// sentence is passed on as it is: what it is made of concerns aloud.ts and the
// voice.
import type { Sentence } from "./aloud";
import { AHEAD, createPhrasing } from "./phrasing";
import type { Speaker } from "./types";

export function createReading(
  { speaker, sayMaths }: { speaker: Speaker; sayMaths: (maths: string) => Promise<string | null> },
  sentences: Sentence[],
  on: {
    /** The voice can be heard. */
    sounds: () => void;
    /** It came to the end or was stopped, or the voice can't read (`failed`). */
    over: (failed: boolean) => void;
  },
) {
  const queue = [...sentences];
  const phrasing = createPhrasing(sayMaths, () => readOn());
  let reading = false;
  let ended = false;

  function end(failed = false) {
    if (ended) return;
    ended = true;
    on.over(failed);
  }
  function readOn() {
    if (ended) return;
    phrasing.ahead(queue.slice(0, AHEAD));
    speaker.soon?.(queue);
    const [next] = queue;
    const words = next && phrasing.words(next, reading);
    // Its words are on their way.
    if (next && words === undefined) return;
    if (reading) {
      if (!next) return;
      // Only the next one: what is asked for and not heard is paid all the same.
      queue[0] = { ...next, said: words!, maths: undefined };
      return speaker.next?.(words!, next.lang);
    }
    if (!next) {
      speaker.done?.();
      return end();
    }
    queue.shift();
    reading = true;
    speaker.say(words!, () => ended || on.sounds(), next.lang).then(
      (read) => {
        reading = false;
        // Something else on the page needed the voice, or quiet.
        if (!read) return end();
        readOn();
      },
      () => end(true),
    );
    readOn();
  }

  // The voice gets ready while the first sentence waits for its words.
  speaker.prepare?.(sentences);
  readOn();
  return {
    stop() {
      if (ended) return;
      ended = true;
      // First, so that whoever comes next has the voice.
      speaker.stop();
      on.over(false);
    },
  };
}
export type Reading = ReturnType<typeof createReading>;
