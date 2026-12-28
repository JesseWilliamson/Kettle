// Reading aloud by ElevenLabs. Each reply is one connection, opened with a pass
// of its own (app/v2/voice), so that its sentences sound as one piece. It is
// opened before there is a reply: then the voice is loaded by the time there is
// something to read, and starts 0.3 s after it instead of 1.3 s. A sentence is
// sent only when the one before it is being read: every letter sent is paid.
// To interrupt it, the connection is closed.
// https://elevenlabs.io/docs/api-reference/text-to-dialogue/ttd-websocket
import { createPasses } from "./passes";
import { type Sound, SOUND_RATE } from "./sound";
import type { VoicePass } from "@/lib/schema/voice";
import { type Speaker, SPENT_MS, type Trouble, troubleOf, VoiceTrouble } from "./types";

/** It phrases long formulas better than Flash v2.5, for the same price. */
const MODEL = "eleven_v4_turbo";
/** An even voice: it explains. */
const SETTINGS = { stability: 0.6, similarity: 0.75 };
/** Without any sound for this long it won't come. */
const SOUND_MS = 8_000;
/** All was played and no more came for this long: that was the sentence. */
const QUIET_MS = 2_500;
/** It hangs up after 20 s without a message; a model may think for longer. */
const ALIVE_MS = 10_000;
const IDLE_MS = 60_000;
const TICK_MS = 40;

type Answer = { audio?: string | null; is_final_audio_for_turn?: boolean; error?: string };
/** `end`: when its sound ends, once all of that is here. */
type Sentence = { text: string; end?: number; sound: Int16Array[] };
type Line = {
  socket?: WebSocket;
  /** The pass it was opened with, and the characters it was sent. */
  id: string;
  characters: number;
  open: boolean;
  voice?: string;
  /** Sentences that are not read yet. */
  sentences: Sentence[];
  /** When the last sound came, and when it ends. */
  soundAt: number;
  until: number;
  /** Half a sample left over. */
  odd?: number;
  usedAt: number;
};

/** To it, brackets hold stage directions ([laughs]), slashes IPA (/ˈpaɪ/) and
    angles tags (<break>). In a reply they never do. */
const plain = (text: string) => text.replace(/\[/g, "(").replace(/\]/g, ")").replace(/[/<>]+/g, " ");

export function elevenSpeaker({
  host,
  pass,
  used,
  made,
  sound,
  Socket = WebSocket,
}: {
  host: string;
  pass: () => Promise<VoicePass>;
  /** Told once for each pass: how many characters it was sent. */
  used: (id: string, characters: number) => void;
  /** Given the sound of each sentence once it is complete. */
  made?: (text: string, sound: Int16Array[]) => void;
  sound: Sound;
  Socket?: typeof WebSocket;
}): Speaker {
  const passes = createPasses(pass, ({ id }) => used(id, 0));
  let line: Line | undefined;
  let current: { sentence: Sentence; since: number; sounds?: () => void; settle: (read: boolean) => void; fail: (e: unknown) => void } | undefined;
  let ticking: ReturnType<typeof setInterval> | undefined;
  /** This sentence was tried on another connection already. */
  let again = false;
  /** So was this reply, from where a connection broke off that had begun to read it. */
  let renewed = false;

  function hangUp() {
    const mine = line;
    line = undefined;
    clearInterval(ticking);
    if (!mine?.socket) return;
    mine.socket.onopen = mine.socket.onmessage = mine.socket.onclose = null;
    mine.socket.close();
    used(mine.id, mine.characters);
  }
  function call() {
    const mine: Line = (line = { id: "", characters: 0, open: false, sentences: [], soundAt: 0, until: 0, usedAt: Date.now() });
    ticking = setInterval(tick, TICK_MS);
    passes.take().then(
      ({ token, id, voice, spare }) => {
        if (line !== mine) return used(id, 0);
        mine.id = id;
        // A voice that gave no sound may have been withdrawn.
        mine.voice = (again && spare) || voice;
        const query = new URLSearchParams({ model_id: MODEL, output_format: "pcm_" + SOUND_RATE, single_use_token: token });
        const ws = (mine.socket = new Socket(host + "/v1/text-to-dialogue/stream-input?" + query));
        ws.onopen = () => {
          ws.send(JSON.stringify({ voices: [mine.voice], voice_settings: SETTINGS }));
          mine.open = true;
          mine.sentences.forEach(({ text }) => request(mine, text));
        };
        ws.onmessage = ({ data }) => {
          try {
            took(mine, JSON.parse(data));
          } catch {
            lost("down");
          }
        };
        ws.onclose = () => lost("down");
      },
      (e) => line === mine && lost(troubleOf(e)),
    );
    return mine;
  }
  function request(line: Line, sentence: string) {
    const text = plain(sentence) + " ";
    line.characters += text.length;
    line.socket!.send(JSON.stringify({ inputs: [{ text, voice_id: line.voice, new_turn: false }], flush: true }));
  }
  function add(text: string): Sentence {
    const mine = line ?? call();
    mine.usedAt = Date.now();
    const sentence = { text, sound: [] };
    mine.sentences.push(sentence);
    if (mine.open) request(mine, text);
    return sentence;
  }
  function took(mine: Line, { audio, is_final_audio_for_turn, error }: Answer) {
    if (error) return lost("down");
    // Each flush is answered with its sound and then with this.
    const sentence = mine.sentences.find((s) => s.end === undefined);
    if (is_final_audio_for_turn && sentence) {
      sentence.end = mine.until;
      made?.(sentence.text, sentence.sound);
    }
    if (!audio) return;
    const text = atob(audio);
    const start = mine.odd === undefined ? 0 : 1;
    const bytes = new Uint8Array(start + text.length);
    if (start) bytes[0] = mine.odd!;
    for (let i = 0; i < text.length; i++) bytes[start + i] = text.charCodeAt(i);
    mine.odd = bytes.length % 2 ? bytes[bytes.length - 1] : undefined;
    const samples = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    sentence?.sound.push(samples);
    mine.until = sound.play(samples);
    mine.soundAt = Date.now();
  }
  function tick() {
    const mine = line;
    if (!mine) return;
    const now = Date.now();
    if (!current) {
      if (now - mine.usedAt > IDLE_MS) return hangUp();
    } else {
      const { sentence, since, sounds, settle } = current;
      // The sentences before it are over, so what is still to be played is this one.
      if (sounds && sound.now() < mine.until) {
        current.sounds = undefined;
        sounds();
      }
      const played = !!mine.soundAt && sound.now() >= mine.until;
      if (mine.soundAt && !sound.runs() && now - mine.soundAt > 2_000) return giveUp("down");
      const quiet = played && now - Math.max(since, mine.soundAt) > QUIET_MS && sound.now() >= mine.until + QUIET_MS / 1000;
      if (quiet || (sentence.end !== undefined && sound.now() >= sentence.end)) {
        mine.sentences.splice(0, mine.sentences.indexOf(sentence) + 1);
        mine.usedAt = now;
        return settle(true);
      }
      if (now - Math.max(since, mine.soundAt) > SOUND_MS && (!mine.soundAt || played)) return lost("down");
    }
    if (mine.open && now - keptAt > ALIVE_MS) {
      keptAt = now;
      mine.socket!.send('{"keep_alive":true}');
    }
  }
  let keptAt = 0;
  function lost(why: Trouble) {
    const silent = !line?.soundAt;
    // Once more, with a pass of its own.
    if (current && why === "down" && !(silent ? again : renewed)) {
      if (silent) again = true;
      else renewed = true;
      hangUp();
      // It reads the sentence from its start: nobody knows how much of it was heard.
      sound.stop();
      current.sentence = add(current.sentence.text);
      current.since = Date.now();
    } else giveUp(why);
  }
  function giveUp(why: Trouble) {
    hangUp();
    if (!current) return;
    sound.stop();
    current.fail(new VoiceTrouble(why));
  }
  return {
    unlock: () => sound.unlock(),
    prepare: () => void (line || call()),
    drop: passes.drop,
    say(text, sounds) {
      const first = line?.sentences[0];
      again = false;
      const sentence = first?.text === text ? first : add(text);
      return new Promise((resolve, reject) => {
        const over = (end: () => void) => {
          current = undefined;
          end();
        };
        current = { sentence, since: Date.now(), sounds, settle: (read) => over(() => resolve(read)), fail: (e) => over(() => reject(e)) };
      });
    },
    // Also while something else is heard, such as a phrase (phrases.ts).
    next(text) {
      if (line && line.sentences.at(-1) === current?.sentence) add(text);
    },
    done() {
      renewed = false;
      hangUp();
    },
    stop() {
      renewed = false;
      hangUp();
      sound.stop();
      current?.settle(false);
    },
  };
}

/** Reads with one voice, and with the other from where that fails until the
    next conversation or reply that is asked for, so that none is cut short. */
export function speakerWithFallback(first: Speaker, second: Speaker, switched: (why: Trouble) => void): Speaker {
  let failed = false;
  /** Until then it would only be refused again, and `switched` was told. */
  let spentUntil = 0;
  return {
    unlock() {
      failed = Date.now() < spentUntil;
      first.unlock();
      second.unlock();
    },
    prepare: (pieces) => void (failed || first.prepare?.(pieces)),
    drop: () => first.drop?.(),
    next: (text, lang) => void (failed || first.next?.(text, lang)),
    soon: (pieces) => void (failed || first.soon?.(pieces)),
    done: () => first.done?.(),
    async say(text, sounds, lang) {
      if (!failed)
        try {
          return await first.say(text, sounds, lang);
        } catch (e) {
          const why = troubleOf(e);
          failed = true;
          if (why === "limit" || why === "budget") spentUntil = Date.now() + SPENT_MS;
          first.stop();
          switched(why);
        }
      return second.say(text, sounds, lang);
    },
    stop() {
      first.stop();
      second.stop();
    },
  };
}
