// Turning and zooming the box by hand: mouse, trackpad, fingers and keys. It
// reports where the box has got to and draws nothing.
import { coast, coasts, flick, framesSince, HELD_MS, share, SHORT, speedOf } from "@/lib/coast";
import { sameBox, turnedBy, zoomedBy, type Turned } from "./space-view";
import { further, NOTCH, wheelOf } from "./wheel";

type Point = { x: number; y: number };
const DEGREE = Math.PI / 180;
/** How far a press may wander before it turns the box, in pixels: a tap is for reading a value. */
const STILL = { mouse: 2, touch: 7 };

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
  /** How fast the finger goes that turns it, and then what is left of that when it has let go. */
  let [vx, vy, far, moment] = [0, 0, 0, 0];
  let coasting = false;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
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
      const by = still() ? 1 : share(framesSince(last, now));
      last = now;
      box = between(box, aim, by);
      if (sameBox(box, aim)) {
        aim = undefined;
        return tell(true);
      }
      soon();
      return tell(false);
    }
    if (coasting) {
      const on_ = coast(vx, vy, framesSince(last, now));
      last = now;
      ({ vx, vy } = on_);
      box = turnedBy(box, on_.dx / on.radius(), on_.dy / on.radius());
      coasting = coasts(vx, vy);
      if (coasting) soon();
      return tell(!coasting);
    }
    if (!told) tell(false);
  }
  /** Any key or press ends what goes on by itself, where it is. */
  const halt = () => {
    if (!aim && !coasting) return;
    aim = undefined;
    coasting = false;
    cancelAnimationFrame(frame);
    frame = 0;
    tell(true);
  };
  /** A press elsewhere may be on the button that zooms, again: then it goes on from where that was going. */
  const elsewhere = (e: Event) => e.target !== canvas && (e.type === "keydown" || coasting) && halt();
  const change = (next: Turned) => {
    if (sameBox(next, box)) return;
    box = next;
    told = false;
    soon();
  };
  const glide = (next: (from: Turned) => Turned) => {
    if (fingers.size) return;
    if (coasting) halt();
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
    halt();
    [vx, vy, far] = [0, 0, 0];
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
      moment = e.timeStamp;
      return void fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }
    const before = fingers.size === 2 ? apart() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (before) return change(zoomedBy(box, before / apart()));
    const radius = on.radius();
    const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
    [vx, vy, far, moment] = [speedOf(vx, dx, e.timeStamp - moment), speedOf(vy, dy, e.timeStamp - moment), far + Math.hypot(dx, dy), e.timeStamp];
    change(turnedBy(box, dx / radius, dy / radius));
  };
  const up = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    if (fingers.size) return void ([vx, vy, far, moment] = [0, 0, 0, e.timeStamp]);
    canvas.style.cursor = "grab";
    pressed = undefined;
    if (!moving) return;
    moving = false;
    cancelAnimationFrame(frame);
    frame = 0;
    if (e.type === "pointerup" && far >= SHORT && e.timeStamp - moment < HELD_MS && !still()) {
      ({ vx, vy } = flick(vx, vy, e.pointerType !== "mouse", canvas.clientWidth, canvas.clientHeight));
      coasting = coasts(vx, vy);
    }
    if (!coasting) return tell(true);
    last = performance.now();
    tell(false);
    soon();
  };
  const turned = wheelOf(NOTCH.space);
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const { by, pinch } = turned(e);
    const wide = ({ x }: Turned) => x[1] - x[0];
    glide((from) => {
      const left = wide(from) / wide(box);
      return zoomedBy(from, pinch ? by : further(left, by) / left);
    });
  };
  const key = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return halt();
    const step = (e.repeat ? 3 : 7.5) * DEGREE;
    const [round, tilt] = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key] ?? [0, 0];
    const zoom = e.key === "+" || e.key === "=" ? 1 / 1.25 : e.key === "-" || e.key === "_" ? 1.25 : 0;
    if (!round && !tilt && !zoom) return halt();
    e.preventDefault();
    glide((from) => (zoom ? zoomedBy(from, e.repeat ? Math.sqrt(zoom) : zoom) : turnedBy(from, round, tilt)));
  };

  const before = { touchAction: canvas.style.touchAction, cursor: canvas.style.cursor };
  Object.assign(canvas.style, { touchAction: "none", cursor: "grab" });
  const focusable = canvas.hasAttribute("tabindex");
  if (!focusable) canvas.tabIndex = 0;
  const all = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, lostpointercapture: up, wheel, keydown: key } as Record<string, (e: never) => void>;
  for (const [name, does] of Object.entries(all)) canvas.addEventListener(name, does as EventListener, { passive: false });

  for (const name of ["pointerdown", "keydown"]) document.addEventListener(name, elsewhere, true);

  return {
    halt,
    zoom: (by: number) => glide((from) => zoomedBy(from, by)),
    /** The box that is shown now. What comes back late from a turn that is still going on doesn't hold it up. */
    follow(shown: Turned) {
      if ((moving || aim || coasting || !told) && sent.some((b) => sameBox(b, shown))) return;
      if (sameBox(shown, box)) return;
      box = shown;
      aim = undefined;
      coasting = false;
    },
    close() {
      cancelAnimationFrame(frame);
      for (const name of ["pointerdown", "keydown"]) document.removeEventListener(name, elsewhere, true);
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
