import { createContext, useContext, useEffect, useRef, useState } from "react";
import "./bot.css";
import { idleMotion } from "./idle";

import { studio } from "./sculpt";
import { Shuffle } from "lucide-react";
import { Palette, swatches } from "./Palette";
const cast = [
  ["Teal", "#00b9a5"],
  ["Violet", "#9158fa"],
  ["Blue", "#1085fb"],
  ["Pink", "#ff3097"],
  ["Cloud", "#ff9c00"],
  ["Orange", "#ff6a00"],
  ["Circle", "#1085fb"],
  ["Stone", "#777777"],
  ["Cocoa", "#95683f"],
  ["Star", "#ffd658"],
  ["Heart", "#ff535c"],
  ["Diamond", "#37ba74"],
  ["Capsule", "#5957eb"],
  ["Flower", "#d488fe"],
  ["Pillow", "#59cdf6"],
  ["Cat", "#ffb2c5"],
  ["Arch", "#a6db45"],
  ["Clover", "#00b9a5"],
] as const;
// Keep saved face IDs stable while showing the default first.
const choices = [6, ...cast.map((_, i) => i).filter((i) => i !== 6)].map(
  (face) => ({
    face,
    name: cast[face][0],
    color: cast[face][1],
  }),
);
const defaults = { face: 6, color: cast[6][1] as string, speed: 1 };
type Look = {
  face: number;
  color: string;
  speed: number;
  names?: Record<number, string>;
  colours?: Record<number, string>;
};
export function nextLook(existing: Look[]): Look {
  const pick =
    choices.find((c) =>
      existing.every((v) => v.face !== c.face && v.color !== c.color),
    ) ??
    choices.find((c) => existing.every((v) => v.face !== c.face)) ??
    choices[existing.length % choices.length];
  return { face: pick.face, color: pick.color, speed: existing[0].speed };
}
export function companionName(look: Look, face = look.face) {
  const n = look.names?.[face];
  return typeof n === "string" ? n.slice(0, 32) : "";
}
function shade(look: Look, face: number, fallback: string) {
  const c = look.colours?.[face];
  return c && /^#[a-f0-9]{6}$/i.test(c) ? c : fallback;
}
export function readLook(value: string): Look {
  try {
    const v = JSON.parse(value);
    if (
      Number.isInteger(v.face) &&
      cast[v.face] &&
      /^#[a-f0-9]{6}$/i.test(v.color) &&
      Number.isFinite(v.speed) &&
      v.speed >= 0 &&
      v.speed <= 2
    )
      return v;
  } catch {}
  return defaults;
}
export const BlobContext = createContext<{
  look: Look;
  change: (look: Look) => void;
}>({ look: defaults, change: () => {} });
// Resting tilt, pace, hop height, curiosity and signature greeting.
const personalities = [
  [0.11, 1, 0.038, 0.62, "Nods twice"],
  [-0.23, 1.18, 0.034, 0.72, "Twirls"],
  [0.12, 0.82, 0.03, 0.55, "Leans in"],
  [-0.045, 1.3, 0.054, 0.69, "Bounces"],
  [0.04, 0.61, 0.044, 0.4, "Drifts"],
  [-0.09, 1.45, 0.055, 0.74, "Springs up"],
  [0.12, 0.7, 0.019, 0.8, "Looks around"],
  [0.16, 1.25, 0.029, 0.73, "Wiggles"],
  [-0.11, 0.59, 0.026, 0.43, "Bows"],
  [0.08, 1.19, 0.036, 0.72, "Twirls"],
  [-0.06, 0.83, 0.042, 0.56, "Nods twice"],
  [0.018, 0.75, 0.031, 0.82, "Looks around"],
  [0.13, 1.18, 0.049, 0.61, "Wiggles"],
  [-0.09, 0.78, 0.042, 0.65, "Drifts"],
  [-0.055, 1.32, 0.026, 0.62, "Springs up"],
  [0.04, 0.94, 0.031, 0.69, "Leans in"],
  [0.036, 1.16, 0.043, 0.58, "Bounces"],
  [-0.05, 0.67, 0.036, 0.52, "Bows"],
] as const;
type Mood = "idle" | "talking" | "thinking" | "listening";
const { sin, PI, min, exp } = Math;
const smooth = (t: number) => t * t * (3 - 2 * t);
const rest = {
  yaw: -0.28,
  pitch: -0.11,
  roll: 0.1,
  lift: 0,
  stretch: 1,
  blink: 1,
  gazeX: 0,
  gazeY: 0,
  joy: 0,
};
export function Icon({ face, color }: { face: number; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    studio(ref.current!, face, color)({ ...rest, yaw: 0, pitch: 0, roll: 0 });
  }, [face, color]);
  return <canvas width={88} height={88} aria-hidden ref={ref} />;
}
export function Bot({ state }: { state: Mood }) {
  const {
    look: { face, color, speed },
  } = useContext(BlobContext);
  const ref = useRef<HTMLCanvasElement>(null);
  const paint = useRef<() => void>(() => {});
  const tint = useRef(color);
  useEffect(() => {
    tint.current = color;
    paint.current();
  }, [color]);
  const mood = useRef(state);
  mood.current = state;
  useEffect(() => {
    const el = ref.current!,
      reduced = matchMedia("(prefers-reduced-motion:reduce)");
    let render = studio(el, face, tint.current);
    paint.current = () => {
      render = studio(el, face, tint.current);
      wake();
    };
    const [tilt, pace, bounce, curiosity, greeting] = personalities[face];
    let visible = false,
      frame = 0,
      prev = 0,
      t = 0,
      search = -10;
    const idle = idleMotion(face);
    let seconds = 0,
      lastMouse = -Infinity,
      mx = 0,
      my = 0;
    function rememberMouse(e: PointerEvent) {
      if (!visible || !motion() || e.pointerType !== "mouse" || e.buttons)
        return;
      lastMouse = performance.now();
      mx = e.clientX;
      my = e.clientY;
    }
    function mouseTarget() {
      if (performance.now() - lastMouse > 5000 || !document.hasFocus()) return;
      const r = el.getBoundingClientRect();
      return { x: mx - r.left - r.width / 2, y: my - r.top - r.height / 2 };
    }
    const pose = { ...rest, roll: tilt };
    const motion = () => speed > 0 && !reduced.matches;
    function wake() {
      if (visible && !document.hidden && !frame)
        frame = requestAnimationFrame(draw);
    }
    function draw(now: number) {
      frame = 0;
      if (!visible || document.hidden) return;
      const active = motion();
      if (active && prev && now - prev < 30) {
        wake();
        return;
      }
      const dt = min(0.06, (now - prev) / 1000);
      prev = now;
      if (active) {
        t += dt * speed;
        seconds += dt;
      }
      const u = t * pace;
      const thinking = mood.current === "thinking",
        talk = mood.current === "talking",
        listen = mood.current === "listening";
      const seeking = t - search < 2.4;
      const time = t;
      const greet = time < 1.42;
      const h = min(1, time / 1.42);
      const pulse = greet ? sin(PI * h) ** 2 : 0;
      const subtle = idle(
        seconds,
        active && !greet && !seeking && mood.current === "idle",
        mouseTarget,
      );
      const x = seeking
        ? -0.91 + 0.24 * sin(t * 8)
        : thinking
          ? 0.78 * sin(u * 2.8)
          : listen
            ? 0.08 * sin(t * 3)
            : subtle.x - 0.13;
      const y = seeking
        ? sin(t * 4) * 0.39
        : thinking
          ? -0.69
          : listen
            ? 0.79
            : subtle.y - 0.08;
      const ease = 1 - exp(-dt * 6.8);
      const beat = talk ? sin(t * 12) * (0.6 + 0.4 * sin(t * 4)) : 0;
      const squash =
        greeting === "Bounces" || greeting === "Springs up"
          ? pulse * sin(h * PI * 5)
          : 0;
      if (active) {
        pose.yaw +=
          (curiosity * x +
            (greeting === "Looks around" ? 0.72 * sin(h * PI * 4) * pulse : 0) -
            pose.yaw) *
          ease;
        pose.pitch +=
          (0.48 * y +
            subtle.nod +
            (greeting === "Bows"
              ? 0.71 * pulse
              : greeting === "Nods twice"
                ? 0.25 * sin(4 * PI * h) * pulse
                : 0) +
            beat * 0.12 -
            pose.pitch) *
          ease;
        pose.roll +=
          (tilt +
            subtle.tilt +
            0.13 * x +
            (greeting === "Wiggles"
              ? 0.36 * sin(h * PI * 8)
              : greeting === "Leans in"
                ? -0.31
                : greeting === "Drifts"
                  ? 0.21
                  : 0) *
              pulse -
            pose.roll) *
          ease;
        pose.blink = 0.065 + 0.935 * subtle.blink;
        pose.joy +=
          ((talk ? 0.54 + 0.33 * sin(t * 5) : pulse * 0.88 + subtle.smile) -
            pose.joy) *
          ease;
        pose.gazeX += (0.052 * x - pose.gazeX) * min(1, dt * 16);
        pose.gazeY += (-0.05 * y - pose.gazeY) * min(1, dt * 16);
        pose.stretch = 1 + 0.004 * sin(u * 1.4) + 0.038 * beat + squash * 0.091;
        pose.lift =
          bounce * 0.16 * sin(1.22 * u) +
          0.021 * beat +
          0.038 * pulse +
          0.046 * squash;
      } else Object.assign(pose, rest, { roll: tilt });
      const turn =
        active && greeting === "Twirls" && greet ? 2 * PI * smooth(h) : 0;
      render({ ...pose, yaw: pose.yaw + turn });
      if (active) wake();
    }
    function trace() {
      search = t;
      wake();
    }
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      wake();
    });
    const resize = () => {
      const width = min(
        672,
        Math.round(el.clientWidth * Math.max(1, devicePixelRatio)),
      );
      if (width && (el.width !== width || el.height !== width)) {
        el.width = el.height = width;
        prev = 0;
        wake();
      }
    };
    const ro = new ResizeObserver(resize);
    window.addEventListener("resize", resize);
    ro.observe(el);
    io.observe(el);
    window.addEventListener("pointermove", rememberMouse, { passive: true });
    window.addEventListener("slate:trace", trace);
    document.addEventListener("visibilitychange", wake);
    reduced.addEventListener("change", wake);
    return () => {
      cancelAnimationFrame(frame);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", rememberMouse);
      window.removeEventListener("slate:trace", trace);
      document.removeEventListener("visibilitychange", wake);
      reduced.removeEventListener("change", wake);
    };
  }, [face, speed]);
  return (
    <canvas
      className="slate-bot"
      data-mood={state}
      ref={ref}
      aria-hidden="true"
    />
  );
}
type SymbolFrame = { face: number; color: string };
function shuffled(look: Look) {
  const candidates = choices.filter((c) => c.face !== look.face);
  const face = candidates[Math.floor(Math.random() * candidates.length)].face;
  // Each palette swatch appears once. Prefer changing every visible swatch,
  // even when the previous palette contained duplicates.
  const palette = swatches.map(([, hex]) => hex);
  let best: string[] = [],
    cost = Infinity;
  for (let attempt = 0; attempt < 96; attempt++) {
    for (let i = palette.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [palette[i], palette[j]] = [palette[j], palette[i]];
    }
    if (palette[face] === look.color.toLowerCase()) {
      const j = (face + 1) % palette.length;
      [palette[j], palette[face]] = [palette[face], palette[j]];
    }
    const same = palette.filter(
      (c, i) =>
        c ===
        (i === look.face
          ? look.color
          : shade(look, i, cast[i][1])
        ).toLowerCase(),
    ).length;
    if (same < cost) {
      cost = same;
      best = palette.slice();
    }
    if (!cost) break;
  }
  return {
    ...look,
    face,
    color: best[face],
    colours: Object.fromEntries(best.entries()),
  };
}
function reelsFor(before: Look, after: Look) {
  return [5, 7, 9].map((length, column) => [
    column === 1 ? before : choices[Math.floor(Math.random() * choices.length)],
    ...Array.from({ length }, () => {
      const face = Math.floor(Math.random() * cast.length);
      return { face, color: after.colours![face] };
    }),
    after,
  ]);
}
export function BlobSettings({
  hideName = false,
}: { hideName?: boolean } = {}) {
  const { look, change } = useContext(BlobContext);
  const [reels, setReels] = useState<SymbolFrame[][] | null>(null);
  const [undo, setUndo] = useState<Look | null>(null);
  useEffect(() => {
    if (!reels) return;
    const reduced = matchMedia("(prefers-reduced-motion:reduce)");
    const finish = () => setReels(null);
    const timer = setTimeout(finish, 1540);
    reduced.addEventListener("change", finish);
    return () => {
      clearTimeout(timer);
      reduced.removeEventListener("change", finish);
    };
  }, [reels]);
  function randomise() {
    if (reels) return;
    const next = shuffled(look);
    setUndo(look);
    if (look.speed && !matchMedia("(prefers-reduced-motion:reduce)").matches)
      setReels(reelsFor(look, next));
    change(next);
  }
  return (
    <div className="blob-controls" data-spinning={!!reels} aria-busy={!!reels}>
      <div className="blob-preview">
        <Bot state="idle" />
        {reels && (
          <div className="bot-reels" aria-hidden="true">
            {reels.map((symbols, index) => (
              <div className="bot-slot" key={index}>
                <div
                  className="bot-strip"
                  style={
                    {
                      animationDuration: 740 + index * 190 + "ms",
                      "--end": (1 - symbols.length) * 100 + "%",
                    } as React.CSSProperties
                  }
                >
                  {symbols.map((symbol, j) => (
                    <Icon key={j} face={symbol.face} color={symbol.color} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="blob-heading">
        <div>
          Character <span>· {personalities[look.face][4]}</span>
        </div>
        <button
          type="button"
          className="companion-random"
          title="Shuffle all 18 colours and choose a random shape"
          disabled={!!reels}
          onClick={randomise}
        >
          <Shuffle size={14} aria-hidden />
          Randomise
        </button>
      </div>
      <div className="bot-options" inert={!!reels}>
        <div className="face-set">
          {choices.map(({ name, color, face }) => (
            <button
              type="button"
              title={companionName(look, face).trim() || name}
              key={name}
              aria-label={name + " character"}
              aria-pressed={look.face === face}
              onClick={() =>
                face !== look.face &&
                change({
                  ...look,
                  face,
                  color: shade(look, face, color),
                  colours: { ...look.colours, [look.face]: look.color },
                })
              }
            >
              <Icon
                face={face}
                color={
                  look.face === face ? look.color : shade(look, face, color)
                }
              />
            </button>
          ))}
        </div>
        {!hideName && (
          <label className="companion-name">
            Name
            <input
              type="text"
              aria-label="Companion name"
              placeholder="Name your companion"
              maxLength={32}
              autoComplete="off"
              value={companionName(look)}
              onChange={(e) =>
                change({
                  ...look,
                  names: { ...look.names, [look.face]: e.target.value },
                })
              }
            />
          </label>
        )}
        <Palette
          value={look.color}
          onChange={(color) =>
            change({
              ...look,
              color,
              colours: { ...look.colours, [look.face]: color },
            })
          }
        />
        <div className="blob-heading">
          Motion<span>{look.speed ? look.speed.toFixed(1) + "×" : "Off"}</span>
        </div>
        <input
          type="range"
          min="0"
          max="2"
          step=".1"
          aria-label="Blob motion speed"
          value={look.speed}
          onChange={(e) => change({ ...look, speed: +e.target.value })}
        />
        <div className="bot-reset-row">
          <button
            type="button"
            className="blob-reset"
            title="Restore default colours, shape and motion. Keep names."
            onClick={() => {
              setUndo(look);
              change({ ...defaults, names: look.names });
            }}
          >
            Reset all
          </button>
          {undo && (
            <button
              type="button"
              className="blob-reset"
              onClick={() => {
                change({ ...undo, names: look.names });
                setUndo(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
