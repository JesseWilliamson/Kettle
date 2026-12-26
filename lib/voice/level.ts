// How loud the microphone is right now, for the waveform. The audio only
// passes through an AnalyserNode: it is never recorded, stored or sent.

export type Meter = {
  /** 0 to 1, or null until there is a signal (and when there never will be). */
  level(): number | null;
  /** ended: it worked, then the browser took the microphone away. */
  state(): "opening" | "open" | "ended" | "failed";
  /** When the microphone was opened, 0 before that. */
  openedAt(): number;
  close(): void;
};

/**
 * Whether the page may hold the microphone while speech recognition does.
 * On phones and in Safari only one of the two gets sound, and the words matter
 * more than the picture, so the waveform goes without a level there.
 */
export function canMeter() {
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof AudioContext === "undefined")
    return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  return /Chrom(e|ium)\//.test(ua) || !/AppleWebKit/.test(ua);
}

const SAMPLE_MS = 50;
const db = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-6));

/** Opens the microphone for its level. Failing is fine: level() stays null. */
export function openMeter(): Meter {
  let closed = false;
  let stream: MediaStream | undefined;
  let audio: AudioContext | undefined;
  let timer = 0;
  let level: number | null = null;
  let opened = 0;

  const close = () => {
    closed = true;
    level = null;
    clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    stream = undefined;
    if (audio && audio.state !== "closed") void audio.close().catch(() => {});
    audio = undefined;
  };

  void (async () => {
    try {
      // Plain sound: call processing could change the device for recognition.
      const got = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      stream = got;
      // Stopped while the browser was still opening it.
      if (closed) return close();
      opened = Date.now();
      const track = got.getAudioTracks()[0];
      // Another app or the recogniser took the microphone: step aside.
      track?.addEventListener("ended", close);
      audio = new AudioContext();
      const analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(got).connect(analyser);
      if (audio.state === "suspended") void audio.resume().catch(() => {});
      const samples = new Float32Array(analyser.fftSize);
      // The room's own noise falls fast and rises slowly; the voice's loudest
      // rises at once and falls slowly. The level is where sound sits between,
      // so quiet and loud microphones look alike.
      let floor = -52;
      let top = -22;
      timer = window.setInterval(() => {
        if (track?.muted || audio?.state !== "running") {
          level = null;
          return;
        }
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += s * s;
        const now = db(Math.sqrt(sum / samples.length));
        floor = Math.max(-62, floor + (now - floor) * (now < floor ? 0.1 : 0.002));
        top = Math.max(now, top - 0.02, floor + 18);
        const rest = Math.max(floor + 6, top - 30);
        level = Math.min(1, Math.max(0, (now - rest) / (top - rest))) ** 1.6;
      }, SAMPLE_MS);
    } catch {
      close();
    }
  })();

  return {
    level: () => level,
    state: () => (closed ? (opened ? "ended" : "failed") : opened ? "open" : "opening"),
    openedAt: () => opened,
    close,
  };
}
