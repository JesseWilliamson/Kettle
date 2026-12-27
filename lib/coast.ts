// How a view goes on when it is let go, and how it gets to another zoom: the
// graph and the calculator move alike. Speeds are in pixels a frame of 1/60 s,
// and `dt` is how many of those have passed, so it is the same on every screen.
const FRAME = 16.667;
export const framesSince = (last: number, now: number) => Math.min(3, Math.max(0.2, (now - last) / FRAME));

/** The speed of a drag that has just gone on by `by` pixels in `ms`. */
export const speedOf = (before: number, by: number, ms: number) => 0.4 * before + (0.6 * by * 16.67) / Math.max(ms, 5);
/** Held still for so long before it is let go, it doesn't coast. */
export const HELD_MS = 85;
/** A drag shorter than this doesn't either. */
export const SHORT = 4;
/** What of its speed is kept, so that a fast flick doesn't coast through all that is seen. */
export function flick(vx: number, vy: number, touch: boolean, w: number, h: number) {
  const cap = touch ? Math.min(32, w * 0.065) : Math.min(36, Math.min(w, h) * 0.027);
  const f = Math.min(1, cap / Math.max(1, Math.hypot(vx, vy)));
  return { vx: vx * f, vy: vy * f };
}
export const coasts = (vx: number, vy: number) => Math.abs(vx) + Math.abs(vy) > 0.12;
export function coast(vx: number, vy: number, dt: number) {
  const decay = Math.pow(0.888, dt);
  return { dx: (vx * (1 - decay)) / 0.112, dy: (vy * (1 - decay)) / 0.112, vx: vx * decay, vy: vy * decay };
}

/** How much of the way to where it is going it gets. */
export const share = (dt: number) => 1 - Math.pow(0.85, dt);
export const easedZoom = (z: number, target: number, dt: number) => (Math.abs(z - target) < 0.01 * Math.min(z, target) ? target : z + (target - z) * share(dt));
/** What the wheel zooms by: above 1 to show more. */
export const wheelZoom = (e: WheelEvent) => 1.5 ** ((e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1)) / 120);
