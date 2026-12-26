// Plays a few seconds of a voice, one at a time. Through Web Audio, as the page
// may load no media from anywhere (proxy.ts).
let audio: AudioContext | undefined;
let stopNow: (() => void) | undefined;

export const stopSample = () => stopNow?.();
/** Resolves when it was played or stopped. Call it in a tap. */
export function playSample(load: () => Promise<ArrayBuffer>): Promise<void> {
  stopSample();
  audio ??= new AudioContext();
  const context = audio;
  void context.resume().catch(() => {});
  let node: AudioBufferSourceNode | undefined;
  return new Promise((resolve, reject) => {
    const stop = () => {
      if (stopNow === stop) stopNow = undefined;
      node?.stop();
      node = undefined;
      resolve();
    };
    stopNow = stop;
    load()
      .then((sound) => context.decodeAudioData(sound))
      .then((buffer) => {
        if (stopNow !== stop) return;
        node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        node.onended = stop;
        node.start();
      })
      .catch((e) => (stopNow === stop && (stopNow = undefined), reject(e)));
  });
}
