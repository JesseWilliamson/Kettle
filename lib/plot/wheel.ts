// How fast the wheel zooms the plot, flat and in 3D: much slower than the graph
// of the topics (lib/coast.ts), since here somebody looks for a place on a curve.

/** What a notch of a mouse's wheel zooms by: the flat plot as Desmos does, and the box in 3D. */
export const NOTCH = { flat: 17 / 16, space: 1.1 };
/** What a trackpad zooms by for each pixel, as a power of e: about 75 of them are a notch. Slow on purpose: Desmos takes a whole notch for every event, however small. */
const PIXEL = 0.0008;
/** Pixels for the units in which a wheel can be told: pixels, lines and pages. */
const UNITS = [1, 40, 800];
/** The slowest notch of an ordinary mouse on a Mac, in pixels: a tenth of a line, which is 6554 of the system's 65536 parts, at 40 pixels a line. Turned faster it sends multiples of it. */
const MAC_NOTCH = (6554 / 65536) * 40;
/** Two fingers that move apart on a trackpad come as a wheel with Ctrl, in much smaller steps than a mouse's. */
const PINCH = 50;
/** What comes within this long is one frame. A little less than 1/60 s, since events of one frame each aren't quite even. */
const FRAME_MS = 12;
/** Where it is going in 3D is never further ahead of what is shown than this. */
export const AHEAD = 1.5;

type Turn = Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode" | "ctrlKey" | "shiftKey" | "timeStamp"> & { view?: { devicePixelRatio: number } | null };

/** Whether it is a mouse's wheel, by numbers that no trackpad sends: that one comes in whole pixels, and the first whole number that is a multiple of a Mac's notch is 16,385. */
function isNotch(delta: number, mode: number, pixelRatio: number) {
  // Lines and pages are what Firefox tells of a wheel, and parts of them of a trackpad.
  if (mode && delta && Number.isInteger(delta)) return true;
  // The browser's own zoom divides the numbers. Of a page zoomed to 110% the ratio is 1.1, or 2.2 on a fine screen.
  return [1, pixelRatio, pixelRatio / 2].some((zoom) => {
    const times = Math.abs(delta * UNITS[mode] * zoom) / MAC_NOTCH;
    return Math.round(times) > 0 && Math.abs(times - Math.round(times)) < 1e-6 * times;
  });
}
/** What one event zooms by, as a power of e: above 0 to show more. `pinch` stays with the fingers. */
function turned(e: Turn, notch: number): { by: number; pinch: boolean } {
  // The mode is read first: Firefox tells lines as pixels to a page that never asks for it.
  const { deltaMode, deltaX, deltaY, ctrlKey, shiftKey, view } = e;
  // Browsers make a turn with Shift a sideways one.
  const delta = deltaY || (shiftKey ? deltaX : 0);
  const far = delta * UNITS[deltaMode];
  if (isNotch(delta, deltaMode, view?.devicePixelRatio ?? 1)) return { by: Math.sign(delta) * notch, pinch: false };
  if (ctrlKey && Math.abs(far) < PINCH) return { by: far * 0.01, pinch: true };
  return { by: far * PIXEL, pinch: false };
}
/** Tells of each event of a wheel what it zooms by: above 1 to show more. All that comes within a frame is a notch at most, however far a trackpad is flicked and however fast a wheel spins. */
export function wheelOf(pace: number) {
  const notch = Math.log(pace);
  let [since, so] = [-Infinity, 0];
  return (e: Turn): { by: number; pinch: boolean } => {
    const { by, pinch } = turned(e, notch);
    if (pinch) return { by: Math.exp(by), pinch };
    if (e.timeStamp - since >= FRAME_MS) [since, so] = [e.timeStamp, 0];
    const before = so;
    so = Math.min(notch, Math.max(-notch, so + by));
    return { by: Math.exp(so - before), pinch };
  };
}
/** What is left to zoom by after so much more of the wheel. What a button has asked for already isn't taken back. */
export const further = (left: number, by: number) => Math.min(Math.max(AHEAD, left), Math.max(Math.min(1 / AHEAD, left), left * by));
