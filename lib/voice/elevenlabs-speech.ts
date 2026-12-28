// Speech to text by ElevenLabs (Scribe). Our server makes a pass (app/v2/voice)
// and the page opens a connection of its own with it: 16 kHz sound goes out,
// words come back while they are said. Sound is paid by its length, so there is
// a connection for each stretch of speech and it always closes.
// Text comes in segments: "partial" while it may change, then "committed".
// https://elevenlabs.io/docs/api-reference/speech-to-text/v-1-speech-to-text-realtime
import type { Word } from "@/lib/schema/timeline";
import type { VoicePass } from "@/lib/schema/voice";
import { createPasses } from "./passes";
import { loudness, RATE, toPcm } from "./pcm";
import { type Transcriber, type Trouble, troubleOf, VoiceTrouble } from "./types";

const MODEL = "scribe_v3_live";
/** When it ends a segment in a conversation, at its most patient: when it is
    very sure that the person has finished, or half sure after 2 s of quiet, or
    after 3 s. conversation.ts waits longer still after "because". */
const TURN = { commit_strategy: "turn_prediction", end_of_turn_threshold: "0.9", end_of_turn_silence_ms: "2000", vad_silence_threshold_secs: "3" };
/** One stretch of speech. The pass ends the connection soon after. */
export const LONGEST_MS = 9.5 * 60_000;
const OPENS_MS = 8_000;
const ENDS_MS = 6_000;
/** Pieces it is sent: at least this long, and at most, when it has to catch up. */
const PIECE = RATE / 10;
const MOST = RATE / 2;
/** It starts with two seconds of sound, so less is filled up with silence. */
const LEAST = 2 * RATE;
/** In dictation nobody ends a segment, so the page does: in a gap after so much
    sound, or anywhere after so much. By itself it would after 36 s. */
const GAP_AFTER = 20 * RATE;
const CUT_AFTER = 30 * RATE;
/** Languages it can be told to expect. Any other it finds out itself. */
const LANGUAGES = new Set("af ar be bg bn bs ca cs cy da de el en es et fa fi fr gl gu he hi hr hu hy id is it ja kk kn ko lt lv mi mk ml mr ms ne nl no pa pl pt ro ru sk sl sr sv sw ta te th tr uk ur vi yue zh".split(" "));
/** Those that pass. */
const BUSY = new Set(["rate_limited", "resource_exhausted", "queue_overflow"]);
/** Those that end a connection and say nothing about the next one. */
const ENDED = new Set(["session_time_limit_exceeded", "insufficient_audio_activity"]);
const BROKEN = new Set(["error", "transcriber_error"]);

/** `words`: with their times, in seconds of the connection's sound. */
type Answer = { message_type?: string; text?: string; words?: { text?: string; start?: number; type?: string }[] | null };
const ENDS_SEGMENT = "committed_transcript";
const WITH_TIMES = "committed_transcript_with_timestamps";

/** A language as it writes it: "en" for "en-AU". */
const codeOf = (tag: string) => tag.toLowerCase().split("-")[0].replace(/^n[bn]$/, "no");

/** 16-bit samples as Base64. */
function base64(samples: Int16Array) {
  let text = "";
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function elevenTranscriber({
  host,
  pass,
  chat = () => undefined,
  used,
  language = "",
  others = () => [],
  Socket = WebSocket,
}: {
  /** Such as "wss://api.elevenlabs.io" (lib/server/site.ts). */
  host: string;
  /** Asks our server for a pass; it opens one connection. */
  pass: (chat?: string) => Promise<VoicePass>;
  /** The chat that is being talked in: a pass made ahead may be from another. */
  chat?: () => string | undefined;
  /** Told once for each pass: how much sound it was sent, in seconds. */
  used: (id: string, seconds: number) => void;
  /** The browser's, such as "en-AU". */
  language?: string;
  /** Languages that may well be said in between, such as one the chat teaches. */
  others?: () => string[];
  Socket?: typeof WebSocket;
}): Transcriber {
  const code = codeOf(language);
  /** It doesn't take those, so for as long as the page is open it isn't told of any. */
  let refusesOthers = false;
  const passes = createPasses(
    async () => {
      const from = chat();
      return { ...(await pass(from)), from };
    },
    ({ id }) => used(id, 0),
  );
  function address(token: string, turns: boolean, others: string[]) {
    const query = new URLSearchParams({
      token,
      model_id: MODEL,
      audio_format: "pcm_16000",
      // Dictation has no turns: it ends when the person says so. An "um" there
      // is noise; in a conversation it says that more is coming.
      ...(turns ? { ...TURN, include_timestamps: "true" } : { commit_strategy: "manual", no_verbatim: "true" }),
      ...(LANGUAGES.has(code) && { language_code: code }),
    });
    // Named, they are told apart more surely than with `multilang_mode`, which
    // takes any language for possible and mishears short phrases more often.
    for (const other of others) query.append("secondary_languages", other);
    return host + "/v1/speech-to-text/realtime?" + query;
  }

  return {
    ownMic: false,
    turns: true,
    prepare: passes.prepare,
    drop: passes.drop,
    start({ words, turn, trouble }) {
      /** All of its sound until it is text, for another try. */
      let sound: Int16Array[] = [];
      /** How many pieces of it this connection was sent, and how much in all. */
      let sent = 0;
      let samples = 0;
      /** Where in `sound` each segment ends that we asked for and don't have. */
      let asked: number[] = [];
      /** Since the last segment ended: samples, and how loud they were. */
      let length = 0;
      let loud = 0;
      /** Text that stays, and text that may change. */
      let done = "";
      let partial = "";
      /** When the words that stay were said. */
      let times: Word[] = [];
      /** How many words came before the last segment. */
      let earlier = 0;
      /** The clock when the sound began (ms), how much there was since, how much of it is text, and how much was when this connection began, in samples. */
      let clock = Infinity;
      let total = 0;
      let gone = 0;
      let from = 0;
      /** The end of a segment as it was said first: it comes once with times and once without. */
      let told: { type: string; text: string } | undefined;
      /** The last segment had words and nothing came after it. */
      let settled = false;
      let socket: WebSocket | undefined;
      /** The pass it was opened with. */
      let id = "";
      /** Words to listen for. Without them once it has complained about anything sent. */
      let terms: string[] = [];
      let plain = false;
      /** The other languages this connection was told of. One with them failed, and may have because of them. */
      let expected: string[] = [];
      let doubted = false;
      let open = false;
      let over = false;
      let ending: { resolve: () => void; reject: (e: unknown) => void } | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      /** Connections that failed since the last words. */
      let failures = 0;
      let given: Trouble | undefined;
      let attempt: object | undefined;

      const text = () => [done, partial].filter(Boolean).join(" ");
      const longest = setTimeout(() => !over && !ending && trouble("long"), LONGEST_MS);

      function close() {
        const mine = socket;
        clearTimeout(timer);
        attempt = undefined;
        socket = undefined;
        open = false;
        if (!mine) return;
        mine.onmessage = mine.onclose = null;
        mine.close();
        used(id, samples / RATE);
        samples = 0;
      }
      function stop() {
        clearTimeout(longest);
        over = true;
        sound = [];
        close();
      }
      /** The connection is gone. `again`: when to try another, if at all. */
      function lost(why: Trouble, again?: number) {
        close();
        sent = samples = length = loud = 0;
        asked = [];
        told = undefined;
        if (over) return;
        if (again !== undefined) return void (timer = setTimeout(connect, again));
        given = why;
        if (ending) ending.reject(new VoiceTrouble(why));
        else trouble(why);
      }
      /** It broke off, or never answered: once more, and then it's in trouble. */
      const broke = () => lost(open ? "service" : "down", ++failures <= 1 ? 0 : undefined);

      function send(piece: Int16Array, commit = false) {
        socket!.send(JSON.stringify({ message_type: "input_audio_chunk", audio_base_64: base64(piece), commit, sample_rate: RATE }));
        samples += piece.length;
        length += piece.length;
      }
      function commit() {
        send(new Int16Array(0), true);
        asked.push(sent);
        length = loud = 0;
      }
      function flush() {
        if (!open) return;
        while (sent < sound.length) {
          let end = sent;
          let size = 0;
          while (end < sound.length && size + sound[end].length <= MOST) size += sound[end++].length;
          if (size < PIECE && !ending) return;
          const piece = new Int16Array(size);
          let at = 0;
          for (; sent < end; sent++) {
            piece.set(sound[sent], at);
            at += sound[sent].length;
          }
          send(piece);
          const now = loudness(Float32Array.from(piece));
          const gap = now * 3 < loud;
          loud = Math.max(now, loud * 0.99);
          if (!turn && ((length > GAP_AFTER && gap) || length > CUT_AFTER)) commit();
        }
        if (!ending) return;
        if (samples < LEAST) for (let rest = LEAST - samples; rest > 0; rest -= MOST) send(new Int16Array(Math.min(rest, MOST)));
        // Nothing since the last segment: that one is the end.
        if (length || !asked.length) commit();
        clearTimeout(timer);
        timer = setTimeout(broke, ENDS_MS + (samples / RATE) * 200);
      }
      function connect() {
        const mine = (attempt = {});
        passes.take().then(
          (pass) => {
            if (over || attempt !== mine) return used(pass.id, 0);
            id = pass.id;
            terms = (!plain && pass.from === chat() && pass.terms) || [];
            from = gone;
            expected = doubted || refusesOthers || !LANGUAGES.has(code) ? [] : [...new Set(others().map(codeOf))].filter((c) => c !== code && LANGUAGES.has(c));
            const ws = (socket = new Socket(address(pass.token, !!turn, expected)));
            timer = setTimeout(broke, OPENS_MS);
            ws.onmessage = ({ data }) => {
              let answer: Answer;
              try {
                answer = JSON.parse(data);
              } catch {
                return;
              }
              heard(answer);
            };
            ws.onclose = () => {
              // An address that is refused never opens.
              doubted ||= !open && !!expected.length;
              broke();
            };
          },
          (e) => attempt === mine && lost(troubleOf(e), troubleOf(e) === "service" && ++failures <= 1 ? 0 : undefined),
        );
      }
      function said(change: () => void) {
        const before = text();
        change();
        if (text() === before) return;
        failures = 0;
        words?.(text());
      }
      /** Times that make no sense are left out: those of the words' coming are near enough. */
      function timed(words: Answer["words"]) {
        const known = (words ?? []).filter((w) => w.type !== "spacing" && w.text?.trim());
        const next = known.map((w) => ({ text: w.text!.trim(), at: Math.round(clock + (from / RATE + (w.start ?? NaN)) * 1000) }));
        // Only as long as none is missing before them.
        if (times.length !== earlier) return;
        if (next.some(({ at }, i) => !(at >= (next[i - 1] ?? times.at(-1) ?? { at: clock }).at - 200 && at <= Date.now()))) return;
        times.push(...next);
      }
      function heard({ message_type: type = "", text: heard = "", words: spoken }: Answer) {
        if (type === "session_started") {
          clearTimeout(timer);
          open = true;
          // Without them it works: it was no bad connection.
          if (doubted) refusesOthers = true;
          // Before any sound, so they count from the first word. Not in the
          // address, which ends up in logs; and a list it refuses ends nothing.
          if (terms.length) socket!.send(JSON.stringify({ message_type: "update_keyterms", keyterms: terms }));
          return flush();
        }
        if (type === "partial_transcript") {
          // Empty until it has worked on the sound, also when that is sent again.
          if (heard.trim()) said(() => ((partial = heard.trim()), (settled = false)));
          return;
        }
        if (type === ENDS_SEGMENT || type === WITH_TIMES) {
          const text = heard.trim();
          if (told && told.type !== type && told.text === text) {
            told = undefined;
            return void (type === WITH_TIMES && timed(spoken));
          }
          told = { type, text };
          earlier = done.split(" ").filter(Boolean).length;
          if (type === WITH_TIMES) timed(spoken);
          said(() => {
            done = [done, text].filter(Boolean).join(" ");
            partial = "";
          });
          if (text) settled = true;
          // What has become text isn't needed again.
          const upTo = asked.shift() ?? sent;
          gone += sound.splice(0, upTo).reduce((n, piece) => n + piece.length, 0);
          sent -= upTo;
          asked = asked.map((at) => at - upTo);
          if (!ending) return void (text && turn?.());
          if (!asked.length && sent === sound.length) ending.resolve();
          return;
        }
        // An error, with words about it that nobody needs. Then it closes.
        if (type === "commit_throttled" && ending) return ending.resolve();
        if (BUSY.has(type)) return lost("down", ++failures <= 3 ? 1_000 * 2 ** failures : undefined);
        if (ENDED.has(type)) return lost("service", 0);
        const refused = /^(input_error|invalid_request)$/.test(type);
        // Before it has begun that can only be the address, and later the terms are asked about first.
        if (expected.length && (open ? refused && !terms.length : refused || BROKEN.has(type))) return (doubted = true), lost("service", 0);
        if (BROKEN.has(type)) return lost("down", ++failures <= 1 ? 0 : undefined);
        if (terms.length && refused) return (plain = true), lost("service", 0);
        if (/^(auth_error|quota_exceeded|unaccepted_terms|input_error|invalid_request|chunk_size_exceeded|commit_throttled)$/.test(type)) lost("down");
      }
      connect();
      return {
        hear(samples) {
          if (over || ending) return;
          sound.push(toPcm(samples));
          total += samples.length;
          // The first pieces come at once, from before the voice was noticed.
          clock = Math.min(clock, Date.now() - (total / RATE) * 1000);
          flush();
        },
        async finish() {
          clearTimeout(longest);
          // It said that this was all of it, or there was nothing.
          if (over || (turn && settled) || (!sound.length && !asked.length)) {
            stop();
            return text();
          }
          // It won't do it, so what it had is all there is. Asked once more, it tries.
          if (given && given !== "service") {
            const why = given;
            given = undefined;
            if (text()) return stop(), text();
            throw new VoiceTrouble(why);
          }
          try {
            await new Promise<void>((resolve, reject) => {
              ending = { resolve, reject };
              if (open) return flush();
              // Otherwise a connection is on its way.
              if (!given) return;
              given = undefined;
              failures = 0;
              connect();
            });
          } finally {
            ending = undefined;
          }
          stop();
          return text();
        },
        when: () => times,
        cancel: stop,
      };
    },
  };
}
