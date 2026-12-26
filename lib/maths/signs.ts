// The signs of maths that the handwriting has no letters for, as strokes of a
// pen that is as thick as its letters. Thousandths of the size of the text, from
// the foot of the line, y downwards. A sign's strokes are an SVG path; what
// grows with its contents (a bracket, a root, an integral) is a function of the
// box it has to fill.

/** How thick the pen is. The stems of Excalifont are about this. */
export const PEN = 84;
/** The height that signs, fractions and minus signs are centred on. */
export const AXIS = 295;

export type Box = { left: number; right: number; top: number; bottom: number };
const n = (v: number) => String(Math.round(v));
/** A path from pieces: numbers are rounded, everything else is kept. */
const path = (parts: TemplateStringsArray, ...values: number[]) => parts.map((p, i) => p + (i < values.length ? n(values[i]) : "")).join("");

const tilde = (y: number) => path`M60 ${y + 30}C130 ${y - 75} 200 ${y - 45} 275 ${y}S420 ${y + 50} 490 ${y - 45}`;
const ring = (x: number, y: number, r: number) => {
  const k = r * 0.56;
  return path`M${x} ${y - r}C${x - k} ${y - r} ${x - r} ${y - k} ${x - r} ${y}C${x - r} ${y + k} ${x - k} ${y + r} ${x} ${y + r}C${x + k} ${y + r} ${x + r} ${y + k} ${x + r} ${y}C${x + r} ${y - k} ${x + k} ${y - r} ${x} ${y - r}Z`;
};
/** A dot is a short stroke, as a pen makes it. */
const dot = (x: number, y: number) => path`M${x - 14} ${y - 8}L${x + 14} ${y + 8}`;
const head = (x: number, y: number, way: 1 | -1) => path`M${x - way * 185} ${y - 140}L${x} ${y}L${x - way * 178} ${y + 145}`;
const arrow = (from: number, to: number, y: number, ends: string) => path`M${from} ${y + 4}L${to} ${y - 4}` + (ends.includes(">") ? head(to, y - 4, 1) : "") + (ends.includes("<") ? head(from, y + 4, -1) : "");
const implies = (from: number, to: number, y: number, ends: string) => {
  const [a, b] = [from + (ends.includes("<") ? 90 : 0), to - (ends.includes(">") ? 90 : 0)];
  return (
    path`M${a} ${y - 82}L${b} ${y - 86}M${a} ${y + 86}L${b} ${y + 82}` +
    (ends.includes(">") ? path`M${to - 200} ${y - 205}L${to} ${y}L${to - 195} ${y + 205}` : "") +
    (ends.includes("<") ? path`M${from + 200} ${y - 205}L${from} ${y}L${from + 195} ${y + 205}` : "")
  );
};
const A = -AXIS;
const IN = "M480-500C250-545 80-445 80-292C80-135 250-45 480-85M90-292L430-297";
const NI = "M60-500C290-545 460-445 460-292C460-135 290-45 60-85M450-292L110-297";
const SUB = (d: number) => path`M530 ${-490 + d}C480 ${-497 + d} 400 ${-495 + d} 320 ${-495 + d}C150 ${-495 + d} 70 ${-405 + d} 70 ${-295 + d}C70 ${-185 + d} 150 ${-95 + d} 320 ${-95 + d}C400 ${-95 + d} 490 ${-95 + d} 530 ${-100 + d}`;
const SUP = (d: number) => path`M70 ${-490 + d}C120 ${-497 + d} 200 ${-495 + d} 280 ${-495 + d}C450 ${-495 + d} 530 ${-405 + d} 530 ${-295 + d}C530 ${-185 + d} 450 ${-95 + d} 280 ${-95 + d}C200 ${-95 + d} 110 ${-95 + d} 70 ${-100 + d}`;

/** How wide, and its strokes. */
export const SIGNS: Record<number, readonly [width: number, path: string]> = {
  0x2264: [560, "M470-525L95-355L470-190M90-55L475-62"], // ≤
  0x2265: [560, "M90-525L465-355L90-190M90-55L475-62"], // ≥
  0x2260: [550, "M60-385L495-393M55-203L490-210M395-545L160-60"], // ≠
  0x2248: [550, tilde(-385) + tilde(-205)], // ≈
  0x223c: [550, tilde(A)], // ∼
  0x2243: [550, tilde(-370) + "M60-150L490-157"], // ≃
  0x2245: [550, tilde(-470) + "M60-285L490-292M60-115L490-122"], // ≅
  0x2261: [550, "M60-450L490-456M55-291L490-297M60-130L490-137"], // ≡
  0x221d: [620, "M560-130C450-110 380-200 310-295S190-480 110-440C40-400 40-190 110-150C190-120 250-200 310-295S450-480 560-450"], // ∝
  0x221e: [760, "M380-295C310-400 250-445 185-445C95-445 50-375 50-295C50-215 100-150 185-150C255-150 310-190 380-295S510-445 580-445C660-445 705-375 705-295C705-215 660-145 575-145C500-145 450-190 380-295Z"], // ∞
  0x226a: [820, "M440-510L95-292L440-85M735-515L390-292L735-88"], // ≪
  0x226b: [820, "M90-510L435-292L90-85M385-515L730-292L385-88"], // ≫
  0x2202: [500, "M120-560C220-665 420-640 430-400C440-180 360-10 220-10C110-10 60-90 70-180C85-300 190-370 280-350C370-330 420-260 425-210"], // ∂
  0x2207: [660, "M60-590L600-600L330 0Z"], // ∇
  0x394: [670, "M330-600L60 0L610-5Z"], // Δ
  0x3a9: [690, "M60-5L235 0C115-90 75-200 80-320C90-500 205-600 345-600C495-600 605-490 605-320C605-200 565-90 445 0L620-5"], // Ω
  0x2208: [540, IN], // ∈
  0x2209: [540, IN + "M395-630L170 45"], // ∉
  0x220b: [540, NI], // ∋
  0x2282: [600, SUB(0)], // ⊂
  0x2286: [600, SUB(-85) + "M75-35L530-42"], // ⊆
  0x2283: [600, SUP(0)], // ⊃
  0x2287: [600, SUP(-85) + "M70-35L525-42"], // ⊇
  0x222a: [580, "M70-550L75-240C80-90 160-10 290-10C420-10 500-90 505-240L510-555"], // ∪
  0x2229: [580, "M70 0L75-300C80-450 160-540 290-540C420-540 500-450 505-300L510-5"], // ∩
  0x2205: [600, ring(300, A, 235) + "M500-640L100 60"], // ∅
  0x2216: [500, "M105-640L395 60"], // ∖
  0x2200: [600, "M60-600L300 0L545-605M145-330L460-335"], // ∀
  0x2203: [530, "M80-595L450-600L445 0L75-5M120-310L445-315"], // ∃
  0xac: [540, "M60-370L470-375L465-190"], // ¬
  0x2227: [580, "M70-50L290-535L510-55"], // ∧
  0x2228: [580, "M70-535L290-50L510-540"], // ∨
  0x2295: [620, ring(310, A, 240) + "M310-530L308-60M75-293L545-297"], // ⊕
  0x2297: [620, ring(310, A, 240) + "M142-463L478-127M478-463L142-127"], // ⊗
  0x2299: [620, ring(310, A, 240) + dot(310, A)], // ⊙
  0x2218: [380, ring(190, A, 105)], // ∘
  0x2217: [540, "M270-440L268-150M150-370L388-220M392-368L148-222"], // ∗
  0x22c5: [240, dot(120, A)], // ⋅
  0x2220: [600, "M500-490L70 0L545-5"], // ∠
  0x22a5: [620, "M310-600L306 0M50 0L570-5"], // ⊥
  0x2225: [380, "M112-720L107 125M272-725L267 120"], // ∥
  0x25b3: [700, "M350-560L60-10L640-15Z"], // △
  0x25a1: [650, "M80-560L570-565L575-60L75-55Z"], // □
  0x2234: [620, dot(310, -500) + dot(110, -90) + dot(505, -95)], // ∴
  0x2235: [620, dot(310, -90) + dot(110, -500) + dot(505, -505)], // ∵
  0x22ef: [900, dot(150, A) + dot(450, A) + dot(750, A)], // ⋯
  0x22ee: [280, dot(140, -640) + dot(140, A - 5) + dot(140, 50)], // ⋮
  0x22f1: [900, dot(150, -600) + dot(450, A) + dot(750, 10)], // ⋱
  0x2213: [550, "M60-545L490-550M275-440L272-20M60-225L490-230"], // ∓
  0x2032: [260, "M190-540L95-70"], // ′
  0x2192: [960, arrow(50, 900, A, ">")], // →
  0x2190: [960, arrow(60, 910, A, "<")], // ←
  0x2194: [1000, arrow(50, 950, A, "<>")], // ↔
  0x27f6: [1500, arrow(50, 1440, A, ">")], // ⟶
  0x27f5: [1500, arrow(60, 1450, A, "<")], // ⟵
  0x21a6: [960, "M60-420L60-165" + arrow(60, 900, A, ">")], // ↦
  0x21d2: [980, implies(50, 920, A, ">")], // ⇒
  0x21d0: [980, implies(60, 930, A, "<")], // ⇐
  0x21d4: [1080, implies(50, 1030, A, "<>")], // ⇔
  0x27f9: [1500, implies(50, 1440, A, ">")], // ⟹
  0x27f8: [1500, implies(60, 1450, A, "<")], // ⟸
  0x27fa: [1600, implies(50, 1550, A, "<>")], // ⟺
  0x21cc: [960, "M50-372L900-378L705-520M905-210L55-205L250-65"], // ⇌
  0x2191: [500, "M252 130L250-690M100-495L250-690L400-500"], // ↑
  0x2193: [500, "M250-690L252 130M100-65L252 130L400-70"], // ↓
  0x2197: [800, "M100 0L700-580M430-595L700-580L690-310"], // ↗
  0x2198: [800, "M100-590L700-10M702-280L700-10L430-5"], // ↘
  0x211d: [650, "M95-600L90 0M215-605L210 0M95-600C330-625 545-600 535-445C525-310 360-290 215-290M340-290L580 0"], // ℝ
  0x2115: [670, "M90 0L95-600L565 0L570-605M212 0L212-445"], // ℕ
  0x2124: [660, "M80-595L575-600L225-3M432-597L80 0L595-5"], // ℤ
  0x211a: [710, "M350-610C180-610 75-470 75-300C75-130 180 5 350 5C520 5 625-130 625-300C625-470 520-610 350-610ZM215-555L215-50M400-130L630 110"], // ℚ
  0x2102: [620, "M560-500C500-580 430-610 350-610C180-610 75-470 75-300C75-130 180 5 350 5C430 5 510-30 565-100M215-555L215-50"], // ℂ
};
/** Signs that look like another. */
export const SAME: Record<number, number> = {
  0x2a7d: 0x2264, 0x2a7e: 0x2265, 0x2266: 0x2264, 0x2267: 0x2265, 0x2206: 0x394, 0x2126: 0x3a9, 0x27c2: 0x22a5, 0x2210: 0x3a0, 0x220f: 0x3a0,
  0x3d5: 0x3c6, 0x3f5: 0x3b5, 0x3d1: 0x3b8, 0x3f1: 0x3c1, 0x3d6: 0x3c0, 0x3f0: 0x3ba, 0x210f: 0x127, 0x2215: 0x2f, 0x2044: 0x2f, 0x2219: 0x22c5, 0xb7: 0x22c5,
  0x21cb: 0x21cc, 0x39f: 0x4f, 0x2d: 0x2212, 0x25b5: 0x25b3, 0x2136: 0x3b2,
};

const integral = ({ left, right, top, bottom }: Box) => {
  const [w, h] = [right - left, bottom - top];
  const at = (x: number, y: number) => path`${left + x * w} ${top + y * h}`;
  return `M${at(0.94, 0.085)}C${at(0.88, 0.005)} ${at(0.7, -0.02)} ${at(0.61, 0.15)}C${at(0.54, 0.32)} ${at(0.47, 0.68)} ${at(0.39, 0.85)}C${at(0.3, 1.02)} ${at(0.12, 0.995)} ${at(0.06, 0.915)}`;
};
const several = (many: number, { left, right, top, bottom }: Box) => {
  const [w, step] = [(right - left) / (1 + (many - 1) * 0.62), ((right - left) / (1 + (many - 1) * 0.62)) * 0.62];
  return Array.from({ length: many }, (_, i) => integral({ left: left + i * step, right: left + i * step + w, top, bottom })).join("");
};
const paren = ({ left: l, right: r, top: t, bottom: b }: Box, way: 1 | -1) => {
  const [near, far] = way > 0 ? [r, l] : [l, r];
  const c = far - (near - far) / 3;
  const h = b - t;
  return path`M${near} ${t}C${c} ${t + h * 0.27} ${c} ${b - h * 0.27} ${near} ${b}`;
};
const brace = ({ left: l, right: r, top: t, bottom: b }: Box, way: 1 | -1) => {
  const [out, tip] = way > 0 ? [r, l] : [l, r];
  const [m, y] = [(l + r) / 2, (t + b) / 2];
  const s = Math.min(230, (b - t) * 0.24);
  return path`M${out} ${t}C${m} ${t} ${m} ${t + s * 0.5} ${m} ${t + s}L${m} ${y - s * 0.8}C${m} ${y - s * 0.3} ${(m + tip) / 2} ${y - s * 0.08} ${tip} ${y}C${(m + tip) / 2} ${y + s * 0.08} ${m} ${y + s * 0.3} ${m} ${y + s * 0.8}L${m} ${b - s}C${m} ${b - s * 0.5} ${m} ${b} ${out} ${b}`;
};
const lying = ({ left: l, right: r, top: t, bottom: b }: Box, up: boolean) => {
  const [foot, tip] = up ? [b, t] : [t, b];
  const [m, x] = [(t + b) / 2, (l + r) / 2];
  const s = Math.min(200, (r - l) * 0.22);
  return path`M${l} ${foot}C${l} ${m} ${l + s * 0.4} ${m} ${l + s} ${m}L${x - s * 0.8} ${m}C${x - s * 0.3} ${m} ${x} ${m} ${x} ${tip}C${x} ${m} ${x + s * 0.3} ${m} ${x + s * 0.8} ${m}L${r - s} ${m}C${r - s * 0.4} ${m} ${r} ${m} ${r} ${foot}`;
};
const middle = (b: Box) => (b.top + b.bottom) / 2;
/** What fills a box of any size. */
export const SHAPES: Record<number, (box: Box) => string> = {
  0x28: (b) => paren(b, 1),
  0x29: (b) => paren(b, -1),
  0x5b: ({ left, right, top, bottom }) => path`M${right} ${top}L${left} ${top + 5}L${left + 4} ${bottom}L${right} ${bottom - 5}`,
  0x5d: ({ left, right, top, bottom }) => path`M${left} ${top}L${right} ${top + 5}L${right - 4} ${bottom}L${left} ${bottom - 5}`,
  0x230a: ({ left, right, top, bottom }) => path`M${left} ${top}L${left + 4} ${bottom}L${right} ${bottom - 5}`,
  0x230b: ({ left, right, top, bottom }) => path`M${right} ${top}L${right - 4} ${bottom}L${left} ${bottom - 5}`,
  0x2308: ({ left, right, top, bottom }) => path`M${right} ${top}L${left} ${top + 5}L${left + 4} ${bottom}`,
  0x2309: ({ left, right, top, bottom }) => path`M${left} ${top}L${right} ${top + 5}L${right - 4} ${bottom}`,
  0x7b: (b) => brace(b, 1),
  0x7d: (b) => brace(b, -1),
  0x27e8: ({ left, right, top, bottom }) => path`M${right} ${top}L${left} ${(top + bottom) / 2}L${right} ${bottom}`,
  0x27e9: ({ left, right, top, bottom }) => path`M${left} ${top}L${right} ${(top + bottom) / 2}L${left} ${bottom}`,
  0x7c: ({ left, right, top, bottom }) => path`M${(left + right) / 2 + 3} ${top}L${(left + right) / 2 - 2} ${bottom}`,
  0x2016: ({ left, right, top, bottom }) => path`M${left + 3} ${top}L${left} ${bottom}M${right + 3} ${top}L${right} ${bottom}`,
  0x2f: ({ left, right, top, bottom }) => path`M${right} ${top}L${left} ${bottom}`,
  0x5c: ({ left, right, top, bottom }) => path`M${left} ${top}L${right} ${bottom}`,
  // Its line goes on over what is under it, from the same point.
  0x221a: ({ left, right, top, bottom }) => {
    const [w, h] = [right - left, Math.min(950, bottom - top)];
    return path`M${left} ${bottom - h * 0.4}L${left + w * 0.2} ${bottom - h * 0.48}L${left + w * 0.5} ${bottom}L${right} ${top}`;
  },
  0x2211: ({ left, right, top, bottom }) => path`M${right - 10} ${top + 95}L${right - 45} ${top}L${left + 15} ${top + 8}L${left + (right - left) * 0.55} ${middle({ left, right, top, bottom })}L${left} ${bottom}L${right - 25} ${bottom - 6}L${right} ${bottom - 110}`,
  0x220f: ({ left, right, top, bottom }) => path`M${left} ${top + 5}L${right} ${top}M${left + (right - left) * 0.2} ${top + 5}L${left + (right - left) * 0.18} ${bottom}M${right - (right - left) * 0.2} ${top}L${right - (right - left) * 0.18} ${bottom}`,
  0x2210: ({ left, right, top, bottom }) => path`M${left} ${bottom}L${right} ${bottom - 5}M${left + (right - left) * 0.2} ${top}L${left + (right - left) * 0.18} ${bottom}M${right - (right - left) * 0.2} ${top}L${right - (right - left) * 0.18} ${bottom}`,
  0x222b: integral,
  0x222c: (b) => several(2, b),
  0x222d: (b) => several(3, b),
  0x222e: (b) => integral(b) + ring((b.left + b.right) / 2, middle(b), Math.min(210, (b.right - b.left) * 0.25)),
  0x22c3: ({ left, right, top, bottom }) => path`M${left} ${top}L${left + 4} ${bottom - 330}C${left + 10} ${bottom - 100} ${left + 130} ${bottom} ${(left + right) / 2} ${bottom}C${right - 130} ${bottom} ${right - 10} ${bottom - 100} ${right - 4} ${bottom - 330}L${right} ${top}`,
  0x22c2: ({ left, right, top, bottom }) => path`M${left} ${bottom}L${left + 4} ${top + 330}C${left + 10} ${top + 100} ${left + 130} ${top} ${(left + right) / 2} ${top}C${right - 130} ${top} ${right - 10} ${top + 100} ${right - 4} ${top + 330}L${right} ${bottom}`,
  // Over and under other things.
  0x2c6: ({ left, right, top, bottom }) => path`M${left} ${bottom}L${(left + right) / 2} ${top}L${right} ${bottom}`,
  0x2c7: ({ left, right, top, bottom }) => path`M${left} ${top}L${(left + right) / 2} ${bottom}L${right} ${top}`,
  0x2dc: ({ left, right, top, bottom }) => {
    const [w, y, h] = [right - left, (top + bottom) / 2, Math.min(110, (bottom - top) * 0.75)];
    return path`M${left} ${y + h * 0.4}C${left + w * 0.2} ${y - h} ${left + w * 0.38} ${y - h * 0.5} ${left + w * 0.5} ${y}S${left + w * 0.82} ${y + h} ${right} ${y - h * 0.4}`;
  },
  0xaf: (b) => path`M${b.left} ${middle(b)}L${b.right} ${middle(b) - 3}`,
  0x2d9: (b) => dot((b.left + b.right) / 2, middle(b)),
  0xa8: (b) => dot(b.left + 35, middle(b)) + dot(b.right - 35, middle(b)),
  0x2d8: ({ left, right, top, bottom }) => path`M${left} ${top}C${left + 40} ${bottom + 25} ${right - 40} ${bottom + 25} ${right} ${top}`,
  0x2ca: ({ left, right, top, bottom }) => path`M${right} ${top}L${left} ${bottom}`,
  0x2cb: ({ left, right, top, bottom }) => path`M${left} ${top}L${right} ${bottom}`,
  0x2da: (b) => ring((b.left + b.right) / 2, middle(b), 65),
  0x23de: (b) => lying(b, true),
  0x23df: (b) => lying(b, false),
  0x2192: (b) => over(b, ">"),
  0x2190: (b) => over(b, "<"),
  0x2194: (b) => over(b, "<>"),
};
/** An arrow over letters: its head is smaller than that of one between them. */
function over({ left, right, top, bottom }: Box, ends: string) {
  const y = (top + bottom) / 2;
  const s = Math.min(130, (right - left) * 0.32);
  return (
    path`M${left} ${y + 3}L${right} ${y - 3}` +
    (ends.includes(">") ? path`M${right - s} ${y - 3 - s * 0.75}L${right} ${y - 3}L${right - s} ${y - 3 + s * 0.75}` : "") +
    (ends.includes("<") ? path`M${left + s} ${y + 3 - s * 0.75}L${left} ${y + 3}L${left + s} ${y + 3 + s * 0.75}` : "")
  );
}
