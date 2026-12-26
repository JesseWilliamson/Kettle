// Diagrams as a teacher would write them: the stand-in model in local dev shows
// the first, and tests use them all.
export const mast = {
  title: "A wire from a mast to a peg",
  alt: "A vertical mast with a tight wire from its top to a peg in flat ground. The peg can be moved.",
  controls: [{ name: "d", min: 2, max: 9.5, step: 0.5, value: 6, unit: "m" }],
  values: [{ name: "h", expr: "sqrt(10^2 - d^2)" }],
  points: [
    { name: "base", at: [0, 0] },
    { name: "top", at: ["0", "h"], dot: true, label: "Top" },
    { name: "peg", at: ["d", "0"], drag: ["d"], label: "Peg" },
  ],
  shapes: [
    { type: "line", points: [[-1, 0], [11, 0]], color: "muted" },
    { type: "line", points: ["base", "top"], label: "${{h|1}}$ m" },
    { type: "line", points: ["top", "peg"], color: "accent", label: "$10$ m" },
    { type: "line", points: ["base", "peg"], label: "${{d}}$ m" },
    { type: "angle", points: ["top", "base", "peg"] },
  ],
  notes: ["${{d}}^2 + {{h|1}}^2 = {{d^2 + h^2}} = 10^2$"],
};
export const circle = {
  title: "The unit circle and sine",
  alt: "A point goes round a circle of radius 1. Its height is drawn as a wave beside the circle.",
  controls: [{ name: "a", label: "Angle", min: 0, max: 360, step: 5, value: 40, unit: "°", play: true }],
  points: [
    { name: "O", at: [0, 0] },
    { name: "P", at: ["cos(a*deg)", "sin(a*deg)"], drag: ["a"] },
    { name: "F", at: ["P.x", 0] },
    { name: "Q", at: ["1.6 + a/90", "sin(a*deg)"], dot: true, color: "accent" },
  ],
  shapes: [
    { type: "circle", center: "O", r: 1, color: "muted" },
    { type: "line", points: [[-1.2, 0], [5.8, 0]], color: "muted" },
    { type: "line", points: ["O", "P"], label: "$1$" },
    { type: "line", points: ["F", "P"], color: "accent", label: "$\\sin\\theta$" },
    { type: "line", points: ["P", "Q"], dashed: true, color: "muted" },
    { type: "arc", center: "O", r: 0.25, from: 0, to: "a*deg" },
    { type: "curve", of: "u", from: 0, to: 360, x: "1.6 + u/90", y: "sin(u*deg)", color: "muted" },
    { type: "curve", of: "u", from: 0, to: "a", x: "1.6 + u/90", y: "sin(u*deg)", color: "accent" },
  ],
  notes: ["$\\sin {{a}}^\\circ = {{sin(a*deg)|2}}$"],
};
export const tangent = {
  title: "The slope at a point",
  alt: "A curve with a tangent line at a point that can be moved along it.",
  controls: [{ name: "a", min: -3, max: 3, step: 0.1, value: 1 }],
  values: [{ name: "f(x)", expr: "x^2/2 - 1", edit: true }, { name: "m", expr: "slope(f, a)" }],
  points: [{ name: "P", at: ["a", "f(a)"], drag: ["a"], label: "$P$" }],
  shapes: [
    { type: "curve", y: "f(x)", label: "$f$" },
    { type: "line", points: ["P", ["a + 1", "f(a) + m"]], extend: true, color: "accent" },
    { type: "polygon", points: ["P", ["a + 1", "f(a)"], ["a + 1", "f(a) + m"]], fill: true, color: "accent", show: "abs(m) > 0.05" },
  ],
  notes: ["The slope at $x = {{a|1}}$ is ${{m|2}}$."],
  view: { x: [-4, 4], y: [-3, 5], axes: true, grid: true },
};
export const similar = {
  title: "Scaling or adding",
  alt: "A right triangle and a changed copy of it, either scaled or with the same length added to both legs.",
  controls: [
    { name: "how", label: "Change the sides by", options: ["Multiplying", "Adding"], value: 0 },
    { name: "k", label: "How much", min: 1, max: 3, step: 0.1, value: 2 },
  ],
  values: [
    { name: "w", expr: "if(how == 0, 4*k, 4 + 2*k)" },
    { name: "v", expr: "if(how == 0, 2*k, 2 + 2*k)" },
  ],
  points: [{ name: "A", at: [0, 0] }, { name: "B", at: [4, 0] }, { name: "C", at: [4, 2] }, { name: "D", at: ["w", 0] }, { name: "E", at: ["w", "v"] }],
  shapes: [
    { type: "polygon", points: ["A", "D", "E"], color: "accent" },
    { type: "polygon", points: ["A", "B", "C"], fill: true, color: "muted" },
    { type: "angle", points: ["D", "A", "E"], label: "${{angle(D, A, E)/deg|1}}^\\circ$", color: "accent" },
    { type: "line", points: ["A", "D"], label: "${{w|1}}$", color: "accent" },
    { type: "line", points: ["D", "E"], label: "${{v|1}}$", color: "accent" },
  ],
  notes: [{ text: "$\\dfrac{ {{v|1}} }{ {{w|1}} } = {{v/w|2}}$, and it was $\\dfrac{2}{4} = 0.5$." }],
};
export const market = {
  title: "Supply and demand",
  alt: "A falling demand line and a rising supply line. Their crossing is the price at which the market clears.",
  controls: [
    { name: "s", label: "Demand", min: -30, max: 30, step: 5, value: 0 },
    { name: "cap", label: "Price ceiling at 40", value: false },
  ],
  values: [{ name: "q", expr: "(80 + s)/2" }, { name: "p", expr: "10 + q" }],
  points: [{ name: "E", at: ["q", "p"], dot: true, color: "accent", label: "Balance" }],
  shapes: [
    { type: "curve", from: 0, to: 80, y: "90 + s - x", label: "Demand", color: "accent" },
    { type: "curve", from: 0, to: 80, y: "10 + x", label: "Supply" },
    { type: "line", points: [["q", 0], "E", [0, "p"]], dashed: true, color: "muted" },
    { type: "line", points: [[0, 40], [80, 40]], color: "red", show: "cap", label: "Ceiling" },
  ],
  notes: ["Balance at a price of {{p|0}} with {{q|0}} sold.", { text: "Buyers want {{50 + s}} but only 30 are for sale.", show: "cap and p > 40" }],
  view: { x: [0, 90], y: [0, 120], axes: true, xlabel: "Quantity", ylabel: "Price" },
};
export const examples = { mast, circle, tangent, similar, market };
