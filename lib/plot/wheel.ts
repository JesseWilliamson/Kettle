// How fast the wheel zooms the plot, flat and in 3D: much slower than the graph
// of the topics (lib/coast.ts), since here somebody looks for a place on a curve.

/** One notch of a mouse wheel, in the browser's pixels, and what it zooms by. */
const NOTCH = 120;
const PACE = 1.1;
/** Where it is going is never further ahead of what is shown than this. */
export const AHEAD = 1.5;
/** Two fingers that move apart on a trackpad come as a wheel with Ctrl, in much smaller steps than a mouse's. */
const PINCH = 50;

/** What it zooms by: above 1 to show more. `pinch` stays with the fingers, so nothing holds it back. */
export function wheeled({ deltaY, deltaMode, ctrlKey }: Pick<WheelEvent, "deltaY" | "deltaMode" | "ctrlKey">): { by: number; pinch: boolean } {
  const far = deltaY * (deltaMode === 1 ? 40 : deltaMode === 2 ? 800 : 1);
  if (ctrlKey && Math.abs(far) < PINCH) return { by: Math.exp(far * 0.01), pinch: true };
  // One event does no more than a notch, however hard the wheel or trackpad was flicked.
  return { by: PACE ** Math.min(1, Math.max(-1, far / NOTCH)), pinch: false };
}
/** What is left to zoom by after so much more of the wheel. What a button has asked for already isn't taken back. */
export const further = (left: number, by: number) => Math.min(Math.max(AHEAD, left), Math.max(Math.min(1 / AHEAD, left), left * by));
