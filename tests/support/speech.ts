// Stand-ins for the browser's speech recognition and microphone, and helpers to
// speak into them. Chromium's fake audio device plays `speechWav()`, so the
// waveform runs on a real AnalyserNode.
import { writeFileSync } from "node:fs";
import { expect } from "@playwright/test";

declare global {
  interface Window {
    __speech: any;
    __speechWait?: boolean;
    __speechSlow?: boolean;
    webkitSpeechRecognition: any;
  }
}

/** Runs in the page before its scripts. `mode` is "ok", "denied" (recognition
 *  is refused), "quiet-level" (only the level's getUserMedia is refused),
 *  "no-media" (no mediaDevices at all) or "none" (no speech recognition). */
export function fakeSpeech(mode = "ok") {
  const log = {
    instances: [],
    starts: 0,
    stops: 0,
    aborts: 0,
    streams: [],
    asked: 0,
  };
  class FakeRecognition {
    [key: string]: any;
    constructor() {
      Object.assign(this, {
        continuous: false,
        interimResults: false,
        lang: "",
        maxAlternatives: 0,
      });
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
        ...parts.map((p) =>
          Object.assign([{ transcript: p.text, confidence: 0.9 }], {
            isFinal: !!p.final,
          }),
        ),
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
  if (mode === "no-media")
    Object.defineProperty(navigator, "mediaDevices", {
      value: undefined,
      configurable: true,
    });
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
    data.writeInt16LE(
      Math.round(Math.max(-1, Math.min(1, word * syllable * voice * 0.22 + 0.0008 * random())) * 32767),
      44 + i * 2,
    );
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

// Speaking and reading in tests ---------------------------------------------
/** Hears words: strings are settled, `maybe(text)` is the unsettled tail. */
export const say = (page, ...parts) =>
  page.evaluate(
    (parts) => window.__speech.instances.at(-1).say(parts),
    parts.map((p) => (typeof p === "string" ? { text: p, final: true } : p)),
  );
export const maybe = (text) => ({ text, final: false });
export const speechCall = (page, method, ...args) =>
  page.evaluate(([method, args]) => window.__speech.instances.at(-1)[method](...args), [method, args]);
/** Waits until the microphone is open. */
export const listening = (page) => page.getByRole("group", { name: "Voice", exact: true }).locator("canvas").waitFor();
export const tracks = (page) =>
  page.evaluate(() => window.__speech.streams.flatMap((s) => s.getTracks().map((t) => t.readyState)));
export const running = (page) => page.evaluate(() => window.__speech.instances.filter((r) => r.running).length);
/** The words on screen, without the screen-reader hint. */
export const heardText = (words) =>
  words.evaluate((el) => {
    const copy = el.cloneNode(true);
    copy.querySelectorAll(".fa-sr, .sr-only").forEach((n) => n.remove());
    return copy.textContent.trim();
  });
/** The tallest bar of the waveform, in CSS pixels. */
export const waveHeight = (wave) =>
  wave.evaluate((c) => {
    const { data, width, height } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
    let tallest = 0;
    for (let x = 0; x < width; x++) {
      let n = 0;
      for (let y = 0; y < height; y++) if (data[(y * width + x) * 4 + 3] > 60) n++;
      tallest = Math.max(tallest, n);
    }
    return (tallest * c.clientHeight) / c.height;
  });
/** Nothing in the control row overlaps, sticks out or is cut off. */
export async function tidyRow(row) {
  const problems = await row.evaluate((el) => {
    const outer = el.getBoundingClientRect();
    const parts = [...el.children].filter((c) => c.getBoundingClientRect().width);
    const out = [];
    parts.forEach((c, i) => {
      const r = c.getBoundingClientRect();
      if (r.left < outer.left - 1 || r.right > outer.right + 1) out.push(c.className + " sticks out");
      if (c.scrollWidth > c.clientWidth + 1) out.push(c.className + " is cut off");
      const next = parts[i + 1]?.getBoundingClientRect();
      if (next && next.left < r.right - 0.5) out.push(c.className + " overlaps the next");
    });
    return out;
  });
  expect(problems).toEqual([]);
}
export const ramble =
  "okay so um if there were only finitely many primes I could write them all down in a list and multiply them together and then add one and hmm " +
  "that new number leaves a remainder of one when I divide it by anything on the list so none of the primes on my list divide it but every number bigger than one has some prime factor right so there has to be a prime that I missed " +
  "wait no is the new number itself prime I think not necessarily because it could be made of two primes that are both missing from the list so the point isn't that it's prime it's that its factors are new " +
  "and that breaks the assumption that the list was complete so there can't be a finite list and I guess it doesn't matter which list I start with";
