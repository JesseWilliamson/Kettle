// Records one reading of a phrase. Noise suppression and automatic gain are off,
// as they change the sounds that are judged. The sound stays in this browser.
import { createHearing } from "@/lib/voice/hearing";
import { type Mic, openMic } from "@/lib/voice/mic";
import { RATE } from "@/lib/voice/pcm";
import { type Trouble, troubleOf } from "@/lib/voice/types";

/** Mono, 16 kHz. */
export type Take = { samples: Float32Array; seconds: number };
export type RecorderTrouble = "refused" | "missing" | "taken" | "silent" | "other";

/** Quiet for this long after speech is the end. */
const QUIET_MS = 1_200;
/** From the first word, and for the first word. */
const MOST_MS = 15_000;
/** Kept around what was said. A voice is noticed 0.2 s after it begins, and soft
    sounds such as [h] come before that. */
const BEFORE_S = 0.7;
const AFTER_S = 0.4;
/** Below this a microphone gives nothing at all (dB). */
const DEAD = -58;

const troubles: Partial<Record<Trouble, RecorderTrouble>> = { blocked: "refused", device: "missing", busy: "taken", taken: "taken" };

async function at16k(pieces: Float32Array[], rate: number): Promise<Float32Array> {
  const all = new Float32Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) {
    all.set(p, at);
    at += p.length;
  }
  if (rate === RATE || !all.length) return all;
  // The browser's own conversion: averaging would fold hissing sounds down.
  const offline = new OfflineAudioContext(1, Math.ceil((all.length / rate) * RATE), RATE);
  const buffer = offline.createBuffer(1, all.length, rate);
  buffer.copyToChannel(all, 0);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  return (await offline.startRendering()).getChannelData(0);
}

/** Call it in the tap: phones start no sound otherwise. Exactly one of `done` and
    `failed` is called, unless it is cancelled. */
export function record(on: {
  /** 0 to 1, for the picture. About twenty times a second. */
  level(now: number): void;
  /** After stop(), or by itself: 1.2 s of silence after speech, or 15 s of it. */
  done(take: Take): void;
  failed(why: RecorderTrouble): void;
}): { stop(): void; cancel(): void } {
  const hearing = createHearing();
  let mic: Mic | undefined;
  let over = false;
  let pieces: Float32Array[] = [];
  let rate = RATE;
  let samples = 0;
  let loudest = -Infinity;
  /** Where in the recording the voice was noticed and last heard (samples). */
  let from = 0;
  let to = 0;
  // Sound may never come, such as while a phone rings.
  let limit = setTimeout(() => finish(), MOST_MS);

  function end() {
    over = true;
    clearTimeout(limit);
    mic?.close();
  }
  function fail(why: RecorderTrouble) {
    if (over) return;
    end();
    pieces = [];
    on.failed(why);
  }
  function finish(asked = false) {
    if (over) return;
    // Someone who ends it has spoken, though perhaps not louder than the room.
    if (!hearing.talking() && !(asked && loudest > DEAD)) return fail("silent");
    end();
    // Cut out of what the microphone gave, in its own rate.
    const said = hearing.talking();
    const first = said ? Math.max(0, from - BEFORE_S * rate) : 0;
    const last = said && !asked ? to + AFTER_S * rate : samples;
    let at = 0;
    const kept = pieces.flatMap((p) => {
      const start = at;
      at += p.length;
      return at <= first || start >= last ? [] : [p];
    });
    pieces = [];
    at16k(kept, rate).then(
      (all) => on.done({ samples: all, seconds: all.length / RATE }),
      () => on.failed("other"),
    );
  }
  function heard(piece: Float32Array, db: number, at: number) {
    if (over) return;
    rate = at;
    pieces.push(piece);
    samples += piece.length;
    loudest = Math.max(loudest, db);
    // By the sound's own clock: pieces can come late, and several at once.
    const now = (samples / rate) * 1000;
    if (hearing.hear(db, now, (piece.length / rate) * 1000)) {
      from = samples;
      clearTimeout(limit);
      limit = setTimeout(() => finish(), MOST_MS);
    }
    if (hearing.talking() && !hearing.quietFor(now)) to = samples;
    on.level(mic?.level() ?? 0);
    if (hearing.talking() && hearing.quietFor(now) >= QUIET_MS) finish();
  }

  openMic({ calls: false, raw: heard, ended: () => fail("taken") }).then(
    (opened) => {
      if (over) return opened.close();
      mic = opened;
    },
    (e) => fail(troubles[troubleOf(e)] ?? "other"),
  );
  return {
    stop: () => finish(true),
    cancel() {
      if (!over) end();
      pieces = [];
    },
  };
}
