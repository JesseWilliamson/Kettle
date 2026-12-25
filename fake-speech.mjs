// Stand-ins for the browser's speech recognition and microphone, shared by
// app-test.mjs and teacher-ui-test.mjs. Chromium's fake audio device plays
// `speechWav()`, so the waveform runs on a real AnalyserNode.
import { writeFileSync } from "node:fs";

/** Runs in the page before its scripts. `mode` is "ok", "denied" (recognition
 *  is refused), "quiet-level" (only the level's getUserMedia is refused),
 *  "no-media" (no mediaDevices at all) or "none" (no speech recognition). */
export function fakeSpeech(mode = "ok") {
  const log = { instances: [], starts: 0, stops: 0, aborts: 0, streams: [], asked: 0 };
  class FakeRecognition {
    constructor() {
      Object.assign(this, { continuous: false, interimResults: false, lang: "", maxAlternatives: 0 });
      this.onstart = this.onaudiostart = this.onresult = this.onerror = this.onend = null;
      this.running = false;
      this.results = [];
      log.instances.push(this);
    }
    start() {
      if (this.running) throw new DOMException("Already started", "InvalidStateError");
      if (log.instances.some((r) => r.running)) throw new Error("two recognition sessions at once");
      this.running = true;
      log.starts++;
      if (window.__speechWait) return;
      queueMicrotask(() => {
        if (!this.running) return;
        if (mode === "denied") {
          this.fail("not-allowed");
          return this.end();
        }
        this.open();
      });
    }
    open() {
      this.onstart?.();
      this.onaudiostart?.();
    }
    stop() {
      log.stops++;
      if (this.running && !window.__speechSlow) queueMicrotask(() => this.end());
    }
    abort() {
      log.aborts++;
      if (!this.running) return;
      setTimeout(() => {
        this.running = false;
        this.onerror?.({ error: "aborted" });
        this.onend?.();
      });
    }
    // Test helpers: hear words (replacing the unfinished tail), fail, end.
    say(parts) {
      const kept = this.results.filter((r) => r.isFinal);
      this.results = [
        ...kept,
        ...parts.map((p) => Object.assign([{ transcript: p.text, confidence: 0.9 }], { isFinal: !!p.final })),
      ];
      this.onresult?.({ resultIndex: kept.length, results: this.results });
    }
    fail(error) {
      this.onerror?.({ error });
    }
    end() {
      if (!this.running) return;
      this.running = false;
      this.onend?.();
    }
  }
  for (const name of ["SpeechRecognition", "webkitSpeechRecognition"])
    Object.defineProperty(window, name, {
      value: mode === "none" ? undefined : FakeRecognition,
      configurable: true,
      writable: true,
    });
  if (mode === "no-media") Object.defineProperty(navigator, "mediaDevices", { value: undefined, configurable: true });
  else if (navigator.mediaDevices) {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      log.asked++;
      if (mode === "quiet-level") throw new DOMException("Permission denied", "NotAllowedError");
      const stream = await real(constraints);
      log.streams.push(stream);
      return stream;
    };
  }
  window.__speech = log;
}

/** Four seconds of speech-like noise: syllables, words and short gaps. */
export function speechWav(path) {
  const rate = 16000;
  const samples = rate * 4;
  const data = Buffer.alloc(44 + samples * 2);
  data.write("RIFF", 0);
  data.writeUInt32LE(36 + samples * 2, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(samples * 2, 40);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let i = 0; i < samples; i++) {
    const t = i / rate;
    const word = Math.max(0, Math.sin(t * 2.4) + 0.55 + 0.4 * Math.sin(t * 7.1));
    const syllable = 0.25 + 0.75 * Math.abs(Math.sin(t * 13.3));
    const voice = 0.6 * Math.sin(2 * Math.PI * 140 * t) + 0.3 * Math.sin(2 * Math.PI * 420 * t) + 0.2 * random();
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, word * syllable * voice * 0.22 + 0.0008 * random())) * 32767), 44 + i * 2);
  }
  writeFileSync(path, data);
  return path;
}

/** Chromium flags for a microphone that plays the file at `wav`. */
export const micFlags = (wav) => [
  "--use-fake-ui-for-media-stream",
  "--use-fake-device-for-media-stream",
  "--use-file-for-fake-audio-capture=" + wav,
];
