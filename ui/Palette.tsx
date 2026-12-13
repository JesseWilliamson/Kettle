import { useState, useRef, useEffect } from "react";
import { Check, SlidersHorizontal } from "lucide-react";
export const swatches = [
  ["Rose", "#ff3097"],
  ["Coral", "#ff535c"],
  ["Tangerine", "#ff6a00"],
  ["Mango", "#ff9c00"],
  ["Butter", "#ffd658"],
  ["Lime", "#a6db45"],
  ["Fern", "#37ba74"],
  ["Lagoon", "#00b9a5"],
  ["Sky", "#59cdf6"],
  ["Azure", "#1085fb"],
  ["Iris", "#5957eb"],
  ["Lilac", "#9158fa"],
  ["Orchid", "#d488fe"],
  ["Blush", "#ffb2c5"],
  ["Cocoa", "#95683f"],
  ["Pearl", "#e3e5eb"],
  ["Stone", "#777777"],
  ["Ink", "#000000"],
];
function hsv(value: string) {
  const [r, g, b] = [1, 3, 5].map(
    (i) => parseInt(value.slice(i, i + 2), 16) / 255,
  );
  const v = Math.max(r, g, b),
    d = v - Math.min(r, g, b);
  return {
    h: d
      ? ((v === r ? (g - b) / d : v === g ? 2 + (b - r) / d : 4 + (r - g) / d) *
          60 +
          360) %
        360
      : 0,
    s: v ? d / v : 0,
    v,
  };
}
function hex(h: number, s: number, v: number) {
  return (
    "#" +
    [5, 3, 1]
      .map((n) => {
        const k = (n + h / 60) % 6;
        return Math.round(
          255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1))),
        )
          .toString(16)
          .padStart(2, "0");
      })
      .join("")
  );
}
export function Palette({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [custom, setCustom] = useState(false);
  const [draft, setDraft] = useState("");
  const last = useRef({ ...hsv(value), value });
  if (last.current.value !== value) last.current = { ...hsv(value), value };
  const { h, s, v } = last.current;
  useEffect(() => setDraft(value), [value]);
  const current = swatches.find(([, c]) => c === value);
  function paint(h: number, s: number, v: number) {
    const value = hex(h, s, v);
    last.current = { h, s, v, value };
    setDraft(value);
    onChange(value);
  }
  function pick(ev: React.PointerEvent<HTMLDivElement>) {
    const box = ev.currentTarget.getBoundingClientRect();
    const unit = (n: number) => Math.max(0, Math.min(1, n));
    paint(
      h,
      unit((ev.clientX - box.left) / box.width),
      unit(1 - (ev.clientY - box.top) / box.height),
    );
  }
  return (
    <>
      <div className="blob-heading">
        Colour<span>{current?.[0] ?? value.toUpperCase()}</span>
      </div>
      <div className="companion-colours">
        {swatches.map(([name, c]) => (
          <button
            type="button"
            key={name}
            aria-label={name + " colour"}
            title={name}
            aria-pressed={value === c}
            onClick={() => {
              onChange(c);
              setCustom(false);
            }}
          >
            <span style={{ backgroundColor: c }}>
              {value === c && (
                <Check
                  size={15}
                  strokeWidth={3}
                  color={
                    (hsv(c).v > 0.8 && hsv(c).h > 35 && hsv(c).h < 200) ||
                    (hsv(c).s < 0.4 && hsv(c).v > 0.8)
                      ? "#181818"
                      : "white"
                  }
                />
              )}
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className="choose-custom"
        aria-expanded={custom}
        onClick={() => {
          setDraft(value);
          setCustom(!custom);
        }}
      >
        <SlidersHorizontal size={14} />
        Custom colour
      </button>
      {custom && (
        <div className="custom-paint">
          <div
            className="colour-field"
            style={{ backgroundColor: hex(h, 1, 1) }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              pick(e);
            }}
            onPointerMove={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e);
            }}
          >
            <i
              style={{
                left: s * 100 + "%",
                top: (1 - v) * 100 + "%",
                background: value,
              }}
            />
          </div>
          <div className="colour-fields">
            <input
              type="range"
              min="0"
              max="360"
              value={h}
              aria-label="Hue"
              onChange={(e) => paint(+e.target.value, s, v)}
            />
            <input
              type="text"
              aria-label="Hex colour"
              maxLength={7}
              value={draft}
              onChange={(e) => {
                const str = e.target.value;
                setDraft(str);
                if (/^#?[a-f0-9]{6}$/i.test(str))
                  onChange("#" + str.replace("#", "").toLowerCase());
              }}
              onBlur={() => setDraft(value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        </div>
      )}
    </>
  );
}
