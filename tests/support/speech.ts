// Stand-ins for the browser's speech recognition, its voices and the
// microphone, and helpers to speak into them. The microphone is a real audio
// stream whose loudness a test sets, so everything after it is the app's own.
import { expect } from "@playwright/test";

declare global {
  interface Window {
    __speech: any;
    __speechWait?: boolean;
    __speechSlow?: boolean;
    webkitSpeechRecognition: any;
  }
}

/** Runs in the page before its scripts. `mode` is "ok", "denied" (the
 *  microphone is refused), "quiet-level" (only the level's getUserMedia is
 *  refused), "no-media" (no mediaDevices at all), "no-device" (none connected),
 *  or "none" (neither recognition nor voices). */
export function fakeSpeech(mode = "ok") {
  const log = {
    instances: [],
    starts: 0,
    stops: 0,
    aborts: 0,
    streams: [],
    asked: 0,
    /** Everything read aloud, and what was read to its end. */
    said: [],
    finished: [],
    /** How long a sentence takes to read, in ms. */
    pace: 250,
    /** Whether one is being read. */
    speaking: () => false,
    unlocked: false,
    volume: 0,
    /** Someone starts or stops talking into the microphone. */
    talk(on) {
      log.volume = on ? 0.3 : 0;
      for (const gain of gains) gain.gain.value = log.volume;
    },
  };
  const gains = [];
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
        if (mode === "no-device") {
          this.fail("audio-capture");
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
  else if (navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      log.asked++;
      log.constraints = constraints.audio;
      if (mode === "quiet-level" || mode === "denied") throw new DOMException("Permission denied", "NotAllowedError");
      if (mode === "no-device") throw new DOMException("Requested device not found", "NotFoundError");
      const audio = new AudioContext();
      const out = audio.createMediaStreamDestination();
      // A room is never silent, and a voice is louder.
      for (const [volume, frequency] of [[0.0008, 90], [log.volume, 180]]) {
        const tone = audio.createOscillator();
        const gain = audio.createGain();
        tone.frequency.value = frequency;
        gain.gain.value = volume;
        tone.connect(gain).connect(out);
        tone.start();
        if (frequency === 180) gains.push(gain);
      }
      log.streams.push(out.stream);
      return out.stream;
    };
  class FakeUtterance {
    [key: string]: any;
    constructor(text) {
      Object.assign(this, { text, volume: 1, onstart: null, onend: null, onerror: null });
    }
  }
  let speaking;
  const synth = {
    getVoices: () => [],
    speak(utterance) {
      if (!utterance.volume) return void (log.unlocked = navigator.userActivation.isActive);
      if (speaking) throw new Error("two sentences at once");
      log.said.push(utterance.text);
      utterance.onstart?.();
      const timer = setTimeout(() => {
        speaking = undefined;
        log.finished.push(utterance.text);
        utterance.onend?.();
      }, log.pace);
      speaking = { utterance, timer };
    },
    cancel() {
      if (!speaking) return;
      clearTimeout(speaking.timer);
      const { utterance } = speaking;
      speaking = undefined;
      setTimeout(() => utterance.onerror?.({ error: "interrupted" }));
    },
  };
  log.speaking = () => !!speaking;
  if (mode === "none") {
    delete (window as any).speechSynthesis;
    delete (Window.prototype as any).speechSynthesis;
  } else Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
  Object.defineProperty(window, "SpeechSynthesisUtterance", { value: mode === "none" ? undefined : FakeUtterance, configurable: true });
  window.__speech = log;
}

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
/** Talks into the microphone for a while, or until told to stop. */
export const talk = (page, on: boolean) => page.evaluate((on) => window.__speech.talk(on), on);
/** What has been read aloud, sentence by sentence. */
export const readAloud = (page): Promise<string[]> => page.evaluate(() => window.__speech.said);
export const tracks = (page) =>
  page.evaluate(() => window.__speech.streams.flatMap((s) => s.getTracks().map((t) => t.readyState)));
export const running = (page) => page.evaluate(() => window.__speech.instances.filter((r) => r.running).length);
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
