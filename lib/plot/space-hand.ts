// Turning and zooming the box by hand: mouse, trackpad, fingers and keys. It
// reports where the box has got to and draws nothing.
import { sameBox, turnedBy, zoomedBy, type Turned } from "./space-view";

type Point = { x: number; y: number };
const DEGREE = Math.PI / 180;
/** How far a press may wander before it turns the box, in pixels: a tap is for reading a value. */
const STILL = { mouse: 2, touch: 7 };
/** How long it takes to get most of the way after a key or a notch of the wheel, in milliseconds. */
const GLIDE = 55;

export function takeInHand(
  canvas: HTMLCanvasElement,
  start: Turned,
  on: {
    box(box: Turned, done: boolean): void;
    /** How many pixels a finger moves for one radian: about what is under it stays under it. */
    radius(): number;
  },
) {
  let box = start;
  const fingers = new Map<number, Point>();
  /** Where the one finger went down, until it has moved enough to mean it. */
  let pressed: (Point & { still: number }) | undefined;
  let moving = false;
  /** Where a key or the wheel is taking the box. */
  let aim: Turned | undefined;
  let frame = 0;
  let last = 0;
  let told = true;
  /** What was reported and may still be on its way back. */
  let sent: Turned[] = [];

  const tell = (done: boolean) => {
    told = true;
    sent = done ? [] : [...sent.slice(-20), box];
    on.box(box, done);
  };
  const soon = () => (frame ||= requestAnimationFrame(tick));
  function tick(now: number) {
    frame = 0;
    if (aim) {
      const by = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 1 - Math.exp(-Math.min(50, Math.max(4, now - last)) / GLIDE);
      last = now;
      box = between(box, aim, by);
      if (sameBox(box, aim)) {
        aim = undefined;
        return tell(true);
      }
      soon();
      return tell(false);
    }
    if (!told) tell(false);
  }
  const change = (next: Turned) => {
    if (sameBox(next, box)) return;
    box = next;
    told = false;
    soon();
  };
  const glide = (next: (from: Turned) => Turned) => {
    if (fingers.size) return;
    if (!aim) last = performance.now() - 8;
    aim = next(aim ?? box);
    if (sameBox(aim, box)) aim = undefined;
    else soon();
  };

  const apart = () => {
    const [a, b] = [...fingers.values()];
    return Math.max(24, Math.hypot(a.x - b.x, a.y - b.y));
  };
  const down = (e: PointerEvent) => {
    if (e.button || fingers.size === 2) return;
    // Whatever a key had begun ends where it is.
    aim = undefined;
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) pressed = { x: e.clientX, y: e.clientY, still: e.pointerType === "mouse" ? STILL.mouse : STILL.touch };
    else {
      pressed = undefined;
      moving = true;
    }
  };
  const move = (e: PointerEvent) => {
    const finger = fingers.get(e.pointerId);
    if (!finger) return;
    if (pressed) {
      const far = Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y);
      if (far <= pressed.still) return;
      // It goes on from here, without a jump over what it took to notice.
      pressed = undefined;
      moving = true;
      canvas.style.cursor = "grabbing";
      return void fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const before = fingers.size === 2 ? apart() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before) return change(zoomedBy(box, before / apart()));
    const radius = on.radius();
    change(turnedBy(box, (e.clientX - finger.x) / radius, (e.clientY - finger.y) / radius));
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId) || fingers.size) return;
    canvas.style.cursor = "grab";
    pressed = undefined;
    if (!moving) return;
    moving = false;
    cancelAnimationFrame(frame);
    frame = 0;
    tell(true);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const by = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    // Pinching on a trackpad arrives as a wheel with Ctrl, in much smaller steps.
    glide((from) => zoomedBy(from, Math.exp(Math.min(240, Math.max(-240, by * (e.ctrlKey ? 7 : 1))) * 0.0014)));
  };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const step = (e.repeat ? 3 : 7.5) * DEGREE;
    const [round, tilt] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
    const zoom = e.key === "+" || e.key === "=" ? 1 / 1.25 : e.key === "-" || e.key === "_" ? 1.25 : 0;
    if (!round && !tilt && !zoom) return;
    e.preventDefault();
    glide((from) => (zoom ? zoomedBy(from, e.repeat ? Math.sqrt(zoom) : zoom) : turnedBy(from, round, tilt)));
  };

  const before = { touchAction: canvas.style.touchAction, cursor: canvas.style.cursor };
  Object.assign(canvas.style, { touchAction: "none", cursor: "grab" });
  const focusable = canvas.hasAttribute("tabindex");
  if (!focusable) canvas.tabIndex = 0;
  const all = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, lostpointercapture: up, wheel, keydown: key } as Record<string, (e: never) => void>;
  for (const [name, does] of Object.entries(all)) canvas.addEventListener(name, does as EventListener, { passive: false });

  return {
    /** The box that is shown now. What comes back late from a turn that is still going on doesn't hold it up. */
    follow(shown: Turned) {
      if ((moving || aim || !told) && sent.some((b) => sameBox(b, shown))) return;
      if (sameBox(shown, box)) return;
      box = shown;
      aim = undefined;
    },
    close() {
      cancelAnimationFrame(frame);
      for (const [name, does] of Object.entries(all)) canvas.removeEventListener(name, does as EventListener);
      Object.assign(canvas.style, before);
      if (!focusable) canvas.removeAttribute("tabindex");
    },
  };
}

/** Part of the way from one to the other, and there at last. */
function between(a: Turned, b: Turned, by: number): Turned {
  const to = (p: number, q: number) => p + (q - p) * by;
  const round = Math.atan2(Math.sin(b.turn - a.turn), Math.cos(b.turn - a.turn));
  const size = b.x[1] - b.x[0];
  if (by >= 1 || (Math.abs(round) < 1e-3 && Math.abs(b.tilt - a.tilt) < 1e-3 && Math.abs(a.x[1] - a.x[0] - size) < size * 1e-3)) return b;
  const side = (k: "x" | "y" | "z") => [to(a[k][0], b[k][0]), to(a[k][1], b[k][1])] as [number, number];
  return { turn: a.turn + round * by, tilt: to(a.tilt, b.tilt), x: side("x"), y: side("y"), z: side("z") };
}
