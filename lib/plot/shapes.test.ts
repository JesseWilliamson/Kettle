import { describe, expect, test } from "vitest";
import { end, graph, start, type Path, type View } from "./curves";
import { Engine, type Built, type Drawn } from "./engine";
import { partOfPi } from "./numbers";
import { SETTINGS, type Row, type Span } from "./state";
import type { Mesh } from "./solids";

const view = (x: Span = [-10, 10], y: Span = [-10, 10], width = 800): View => ({ x, y, px: (x[1] - x[0]) / width, py: (y[1] - y[0]) / width });
const rowsOf = (rows: string[]) => rows.map((latex, i): Row => ({ id: "r" + i, kind: "maths", latex, color: "$red" }));
function engine(rows: string[], space = false) {
  const made = new Engine();
  made.read({ rows: rowsOf(rows), space, settings: SETTINGS });
  return made;
}
const flat = (latex: string, at = view()) => engine([latex]).flat("r0", at);
const only = <T extends Drawn["as"]>(drawn: Drawn[], as: T) => drawn.filter((d): d is Extract<Drawn, { as: T }> => d.as === as);
const curve = (latex: string, at = view()) => only(flat(latex, at), "line")[0].path;
/** The lines of a path, each as its points. */
const lines = (path: Path) => [...path.starts].map((_, i) => Array.from({ length: end(path, i) - start(path, i) }, (_, k) => [path.at[2 * (start(path, i) + k)], path.at[2 * (start(path, i) + k) + 1]]));
const points = (path: Path) => lines(path).flat();
/** How far each drawn point is from where it should be, in pixels, at most. */
const off = (path: Path, f: (x: number, y: number) => number, pixel = 0.025) => Math.max(...points(path).map(([x, y]) => Math.abs(f(x, y)))) / pixel;
const spots = (rows: string[], row = 0, at = view()) => {
  const made = engine(rows);
  rows.forEach((_, i) => made.flat("r" + i, at));
  return made.spots("r" + row, new Set(rows.map((_, i) => "r" + i))).map((s) => [s.kind, Number(s.x.toFixed(6)) || 0, Number(s.y.toFixed(6)) || 0]);
};

describe("graphs", () => {
  test("a parabola from one side of the view to the other", () => {
    const path = curve("y=x^2");
    expect(path.starts).toHaveLength(1);
    expect(points(path)[0][0]).toBe(-10);
    expect(points(path).at(-1)![0]).toBe(10);
    expect(off(path, (x, y) => (Math.abs(x) < 3 ? y - x * x : 0))).toBeLessThan(1e-6);
    expect(path.at.length / 2).toBeLessThan(2000);
  });
  test("broken at a pole, with no line through it", () => {
    expect(lines(curve("y=\\frac{1}{x}"))).toHaveLength(2);
    expect(lines(curve("y=\\frac{1}{x-0.123}"))).toHaveLength(2);
    // tan x has six poles between −10 and 10.
    expect(lines(curve("y=\\tan x"))).toHaveLength(7);
    for (const line of lines(curve("y=\\tan x"))) expect(line.every(([x], i) => !i || Math.tan(x) > Math.tan(line[i - 1][0]) - 1e-6)).toBe(true);
  });
  test("both sides of a pole reach out of the view", () => {
    const [left, right] = lines(curve("y=\\frac{1}{x}"));
    expect(left.at(-1)![1]).toBeLessThan(-10);
    expect(right[0][1]).toBeGreaterThan(10);
  });
  test("broken where it jumps, up to the jump itself", () => {
    const steps = lines(curve("y=\\operatorname{floor}\\left(x\\right)", view([-2.5, 2.5], [-3, 3])));
    expect(steps).toHaveLength(6);
    expect(steps[1].at(-1)![0]).toBeCloseTo(-1, 6);
    expect(steps[2][0][0]).toBeCloseTo(-1, 6);
    expect(lines(curve("y=\\left\\{x<1:0,5\\right\\}"))).toHaveLength(2);
    expect(lines(curve("y=\\frac{\\left|x\\right|}{x}"))).toHaveLength(2);
  });
  test("but not where it is only steep", () => {
    expect(lines(curve("y=\\arctan\\left(1000x\\right)"))).toHaveLength(1);
    expect(lines(curve("y=\\sqrt[3]{x}"))).toHaveLength(1);
    expect(lines(curve("y=\\left|x\\right|"))).toHaveLength(1);
  });
  test("starts where it is defined, exactly", () => {
    const [root] = lines(curve("y=\\sqrt{x-1}"));
    expect(root[0][0]).toBeCloseTo(1, 9);
    expect(root[0][1]).toBeCloseTo(0, 4);
    const [part] = lines(curve("y=x^2\\left\\{0<x<3\\right\\}"));
    expect(part[0][0]).toBeCloseTo(0, 6);
    expect(part.at(-1)![0]).toBeCloseTo(3, 6);
    const arc = lines(curve("y=\\sqrt{4-x^2}"));
    expect(arc).toHaveLength(1);
    expect(arc[0][0]).toEqual([expect.closeTo(-2, 6), expect.closeTo(0, 3)]);
  });
  test("a single missing point isn't a gap", () => expect(lines(curve("y=\\frac{\\sin x}{x}"))).toHaveLength(1));
  test("x = f(y), and one curve for each thing in a list", () => {
    expect(off(curve("x=\\sin y"), (x, y) => x - Math.sin(y))).toBeLessThan(1e-6);
    expect(only(flat("y=\\left[1,2,3\\right]x"), "line")).toHaveLength(3);
  });
  test("stays in place while it is moved", () => {
    // The same points for the part both views show, but for its ends.
    const [a, b] = [[-10, 10], [-9.7, 10.3]].map((x) => new Map(points(curve("y=\\sin x", view(x as Span))).map(([u, w]) => [u, w])));
    const shared = [...a.keys()].filter((u) => u > -9.6 && u < 9.9);
    expect(shared.every((u) => b.has(u))).toBe(true);
  });
  test("something wild costs no more than a band", () => {
    for (const latex of ["y=\\sin\\left(1000x\\right)", "y=\\sin\\left(\\frac{1}{x}\\right)", "y=\\tan\\left(500x\\right)", "y=\\operatorname{mod}\\left(1000x,1\\right)"]) expect(curve(latex).at.length / 2, latex).toBeLessThan(40_000);
  });
  test("very large and very small views", () => {
    expect(points(curve("y=x^2", view([-1e12, 1e12], [-1e24, 1e24]))).length).toBeGreaterThan(300);
    expect(points(curve("y=x^2", view([1, 1 + 1e-9], [1, 1 + 2e-9]))).length).toBeGreaterThan(300);
    expect(graph(() => 1e300, "x", view(), [0]).at.every(Number.isFinite)).toBe(true);
  });
});

describe("curves in t and θ", () => {
  test("a circle closes, and is as round as can be seen", () => {
    const path = curve("\\left(5\\cos t,5\\sin t\\right)");
    expect(off(path, (x, y) => Math.hypot(x, y) - 5)).toBeLessThan(1e-6);
    const [line] = lines(path);
    // The chords stay within a third of a pixel of the arc.
    for (let i = 1; i < line.length; i++) expect(5 - Math.hypot((line[i][0] + line[i - 1][0]) / 2, (line[i][1] + line[i - 1][1]) / 2)).toBeLessThan(0.33 * 0.025);
    expect(line[0][0]).toBeCloseTo(line.at(-1)![0], 6);
  });
  test("a rose is drawn once round, a spiral to its end", () => {
    const rose = points(curve("r=2\\cos\\left(3\\theta\\right)"));
    expect(Math.max(...rose.map(([x, y]) => Math.hypot(x, y)))).toBeCloseTo(2, 3);
    expect(rose.length).toBeLessThan(2500);
    const spiral = points(curve("r=\\frac{\\theta}{5}"));
    expect(Math.hypot(...(spiral.at(-1) as [number, number]))).toBeCloseTo((12 * Math.PI) / 5, 4);
    expect(off(curve("r=3"), (x, y) => Math.hypot(x, y) - 3)).toBeLessThan(1e-6);
  });
  test("a jump and a pole aren't joined", () => {
    expect(lines(curve("\\left(t,\\operatorname{floor}t\\right)\\left\\{-2.5<t<2.5\\right\\}"))).toHaveLength(6);
    expect(lines(curve("r=\\frac{1}{\\cos\\theta-\\sin\\theta}")).length).toBeGreaterThan(1);
  });
});

describe("implicit curves", () => {
  test("a circle is one closed line, on the circle", () => {
    const path = curve("x^2+y^2=25");
    const [line, ...others] = lines(path);
    expect(others).toHaveLength(0);
    expect(line[0]).toEqual(line.at(-1));
    expect(off(path, (x, y) => Math.hypot(x, y) - 5)).toBeLessThan(0.05);
    // All the way round.
    const angles = line.map(([x, y]) => Math.atan2(y, x)).sort((a, b) => a - b);
    expect(Math.max(...angles.map((a, i) => (i ? a - angles[i - 1] : 0)))).toBeLessThan(0.05);
  });
  test("two branches, and one that leaves the view", () => {
    expect(lines(curve("x^2-y^2=1"))).toHaveLength(2);
    expect(off(curve("x^2-y^2=1"), (x, y) => (x * x - y * y - 1) / (2 * Math.hypot(x, y)))).toBeLessThan(0.05);
    expect(lines(curve("x^3+y^3=6xy")).length).toBeLessThanOrEqual(2);
  });
  test("a pole is no line", () => {
    const path = curve("\\frac{1}{x}=y^2-y^2");
    expect(points(path)).toHaveLength(0);
    const hyperbola = curve("\\frac{y}{x}=\\frac{1}{x^2}");
    expect(off(hyperbola, (x, y) => (x * y - 1) / Math.hypot(x, y))).toBeLessThan(0.1);
  });
  test("cut off by a restriction", () => {
    const ys = points(curve("x^2+y^2=25\\left\\{y>0\\right\\}")).map((p) => p[1]);
    expect(Math.min(...ys)).toBeGreaterThan(0);
    expect(Math.min(...ys)).toBeLessThan(0.15);
  });
  test("round names work in it", () => expect(off(curve("r=2+0\\cdot x"), (x, y) => Math.hypot(x, y) - 2)).toBeLessThan(0.05));
});

describe("inequalities", () => {
  test("shaded on the right side, dashed when the edge isn't part of it", () => {
    expect(only(flat("y<x"), "line")[0]).toMatchObject({ dashed: true, shade: "down" });
    expect(only(flat("y\\ge x"), "line")[0]).toMatchObject({ dashed: false, shade: "up" });
    expect(only(flat("2>y"), "line")[0]).toMatchObject({ dashed: true, shade: "down" });
    expect(only(flat("x>y^2"), "line")[0]).toMatchObject({ dashed: true, shade: "right" });
  });
  /** Whether a point is inside closed outlines: how often a ray from it crosses them, odd or even. */
  const inside = (path: Path, [x, y]: [number, number]) => {
    let crossings = 0;
    for (const line of lines(path)) for (let i = 1; i < line.length; i++) {
      const [[x0, y0], [x1, y1]] = [line[i - 1], line[i]];
      if (y0 > y !== y1 > y && x < x0 + ((y - y0) / (y1 - y0)) * (x1 - x0)) crossings++;
    }
    return crossings % 2 === 1;
  };
  test.each<[string, (x: number, y: number) => boolean]>([
    ["x^2+y^2<25", (x, y) => x * x + y * y < 25], ["x^2+y^2>25", (x, y) => x * x + y * y > 25], ["xy>1", (x, y) => x * y > 1], ["0<y<x", (x, y) => 0 < y && y < x], ["1<x^2+y^2\\le16", (x, y) => 1 < x * x + y * y && x * x + y * y <= 16],
    ["\\frac{1}{x}>y-y+0.5", (x) => 1 / x > 0.5],
  ])("%s", (latex, holds) => {
    const [{ path }] = only(flat(latex), "inside");
    for (const line of lines(path)) expect(line[0]).toEqual(line.at(-1));
    for (let x = -9.13; x < 10; x += 1.37) for (let y = -9.21; y < 10; y += 1.19) expect(inside(path, [x, y]), `${x}, ${y}`).toBe(holds(x, y));
  });
  test("a chain draws only the edges that count", () => {
    const drawn = only(flat("0<y<x"), "line");
    for (const [x, y] of points(drawn[0].path)) expect(Math.min(Math.abs(y), 1) < 0.01 && x > -0.05).toBe(true);
  });
});

describe("points worth knowing", () => {
  test("where a parabola meets the axes and turns", () => {
    expect(spots(["y=x^2-2x-3"]).sort()).toEqual([["axis", -1, 0], ["axis", 0, -3], ["axis", 3, 0], ["turn", 1, -4]]);
  });
  test("maxima and minima of a cubic", () => expect(spots(["y=x^3-3x"]).filter(([kind]) => kind === "turn").sort()).toEqual([["turn", -1, 2], ["turn", 1, -2]]));
  test("where curves of every kind meet", () => {
    const meet = (...rows: string[]) => spots(rows).filter(([kind]) => kind === "meet").sort((a, b) => Number(a[1]) - Number(b[1]));
    expect(meet("y=x^2", "y=x+2")).toEqual([["meet", -1, 1], ["meet", 2, 4]]);
    expect(meet("x^2+y^2=25", "y=x+1")).toEqual([["meet", -4, -3], ["meet", 3, 4]]);
    // They meet at (−5, 0) too, which is named as a place on the axis already.
    expect(meet("x^2+y^2=25", "x=y^2-5")).toEqual([["meet", 4, -3], ["meet", 4, 3]]);
    const [[, x, y]] = meet("\\left(2\\cos t,2\\sin t\\right)\\left\\{0<t<\\frac{\\pi}{2}\\right\\}", "y=x");
    expect(x).toBeCloseTo(Math.SQRT2, 3);
    expect(y).toBeCloseTo(Math.SQRT2, 3);
  });
  test("sin x crosses the axis at multiples of π, and none at a pole", () => {
    expect(spots(["y=\\sin x"]).filter(([kind, , y]) => kind === "axis" && y === 0)).toHaveLength(7);
    expect(spots(["y=\\frac{1}{x}"])).toEqual([]);
    expect(spots(["y=\\tan x"]).filter(([kind]) => kind === "turn")).toEqual([]);
  });
  test("a turn at a part of π is exactly there, and a number like one is that number", () => {
    const turns = (latex: string, up = 0) => {
      const made = engine([latex]);
      made.flat("r0", view([-10, 10], [up - 10, up + 10]));
      return made.spots("r0", new Set(["r0"])).filter((s) => s.kind === "turn").sort((a, b) => a.x - b.x);
    };
    const named = (latex: string, up?: number) => turns(latex, up).map((s) => partOfPi(s.x));
    expect(named("y=\\sin x")).toEqual(["−5π/2", "−3π/2", "−π/2", "π/2", "3π/2", "5π/2"]);
    // Also far up, where numbers say less about which is higher.
    expect(named("y=1000+\\sin x", 1000)).toEqual(["−5π/2", "−3π/2", "−π/2", "π/2", "3π/2", "5π/2"]);
    expect(named("y=\\cos\\left(4x-\\frac{\\pi}{2}\\right)").slice(-3)).toEqual(["21π/8", "23π/8", "25π/8"]);
    expect(turns("y=\\left(x-1.5708\\right)^2").map((s) => [s.x, partOfPi(s.x)])).toEqual([[1.5708, undefined]]);
  });
  test("a flat line has no turns, and what is out of view isn't named", () => {
    expect(spots(["y=2"]).filter(([kind]) => kind === "turn")).toEqual([]);
    expect(spots(["y=x^2-400"])).toEqual([]);
  });
});

describe("3D", () => {
  const box = { x: [-5, 5] as Span, y: [-5, 5] as Span, z: [-5, 5] as Span };
  const solid = (latex: string, detail = 0.5) => engine([latex], true).solid("r0", box, detail);
  const mesh = (latex: string) => (solid(latex)[0] as Built & { as: "mesh" }).mesh;
  /** The corners as they are in the plot, not in the box. */
  const corners = ({ at }: Mesh) => Array.from({ length: at.length / 3 }, (_, i) => [at[3 * i] * 5, at[3 * i + 1] * 5, at[3 * i + 2] * 5]);
  const upright = ({ normal }: Mesh) => Array.from({ length: normal.length / 3 }, (_, i) => [normal[3 * i], normal[3 * i + 1], normal[3 * i + 2]]);
  /** The sides of triangles that belong to only one of them, as two corners. */
  const open = ({ index }: Mesh) => {
    const sides = new Map<number, [number, number, number]>();
    for (let t = 0; t < index.length; t += 3)
      for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) {
        const [a, b] = [index[t + p], index[t + q]].sort((a, b) => a - b);
        const key = a * 2 ** 26 + b;
        sides.set(key, [a, b, (sides.get(key)?.[2] ?? 0) + 1]);
      }
    return [...sides.values()].flatMap(([a, b, n]) => (n === 1 ? [[a, b]] : []));
  };
  test("z = f(x, y) is on the surface, with normals upright on it", () => {
    const made = mesh("z=\\frac{x^2-y^2}{5}");
    const places = corners(made);
    for (const [x, y, z] of places) expect(z).toBeCloseTo((x * x - y * y) / 5, 4);
    upright(made).forEach(([a, b, c], i) => {
      const [x, y] = places[i];
      const size = Math.hypot((2 * x) / 5, (2 * y) / 5, 1);
      expect(a).toBeCloseTo((-2 * x) / 5 / size, 2);
      expect(b).toBeCloseTo((2 * y) / 5 / size, 2);
      expect(c).toBeCloseTo(1 / size, 2);
    });
  });
  test("cut off cleanly where it stops being defined", () => {
    const edge = corners(mesh("z=\\sqrt{9-x^2-y^2}")).map(([x, y]) => Math.hypot(x, y));
    expect(Math.max(...edge)).toBeLessThanOrEqual(3 + 1e-6);
    expect(edge.filter((r) => r > 2.99).length).toBeGreaterThan(50);
  });
  test("a sphere is closed, round, and faces outwards", () => {
    const made = mesh("x^2+y^2+z^2=9");
    const places = corners(made);
    for (const [x, y, z] of places) expect(Math.hypot(x, y, z)).toBeCloseTo(3, 2);
    upright(made).forEach(([a, b, c], i) => {
      const [x, y, z] = places[i];
      expect(Math.abs(a * x + b * y + c * z) / 3).toBeGreaterThan(0.99);
    });
    expect(open(made)).toEqual([]);
  });
  // Far away from it, a bowl is much narrower than what is between two places that are looked at first.
  test.each([
    ["z=x^2+y^2", 0, 0, 1],
    ["z=x^2+y^2", 0, 0, 0.35],
    ["z=\\left(x-3\\right)^2+\\left(y-5\\right)^2", 3, 5, 1],
  ])("%s about (%d, %d) is whole and round from near and far, at %d", (latex, a, b, detail) => {
    for (const r of [10, 400, 10_000]) {
      const made = (engine([latex], true).solid("r0", { x: [-r, r], y: [-r, r], z: [-r, r] }, detail)[0] as Built & { as: "mesh" }).mesh;
      const places = Array.from({ length: made.at.length / 3 }, (_, i) => [0, 1, 2].map((k) => made.at[3 * i + k]));
      expect(Math.min(...places.map((p) => p[2])), "it reaches its lowest point").toBeLessThan(0.006);
      expect(Math.max(...places.map((p) => p[2])), "and ends at the lid").toBeCloseTo(1, 5);
      const edge = open(made).flat().map((i) => Math.max(places[i][2], Math.abs(places[i][0]), Math.abs(places[i][1])));
      expect(Math.min(...edge), "no holes").toBeCloseTo(1, 4);
      // The middle of every triangle, by how far it is from the real one as it is seen.
      let [low, off] = [0, 0];
      for (let t = 0; t < made.index.length; t += 3) {
        const [x, y, z] = [0, 1, 2].map((k) => ([0, 1, 2].reduce((sum, c) => sum + places[made.index[t + c]][k], 0) / 3) * r);
        const out = Math.hypot(x - a, y - b);
        const by = Math.abs(out - Math.sqrt(Math.max(0, z))) / r;
        if (z < 1) low = Math.max(low, by);
        else off = Math.max(off, by);
      }
      expect(low, "round at the bottom").toBeLessThan(0.03);
      expect(off, "and further up").toBeLessThan(detail < 1 ? 0.012 : 0.004);
      const rim = places.filter((p) => p[2] > 1 - 1e-6).map(([x, y]) => Math.atan2(y * r - b, x * r - a)).sort((p, q) => p - q);
      if (r > 10) expect(Math.max(...rim.map((v, i) => (rim[i + 1] ?? rim[0] + 2 * Math.PI) - v)), "round at the lid").toBeLessThan(detail < 1 ? 0.9 : 0.45);
      expect(made.index.length / 3).toBeLessThan(detail < 1 ? 20_000 : 70_000);
    }
  });
  test("a narrow valley across the box, a small sphere far from 0, and steps have no holes", () => {
    const at = (latex: string, r: number) => (engine([latex], true).solid("r0", { x: [-r, r], y: [-r, r], z: [-r, r] }, 1)[0] as Built & { as: "mesh" }).mesh;
    const valley = at("z=\\left(x-2y-7\\right)^2", 10_000);
    // All along it: in each tenth of the box.
    const found = new Set(Array.from({ length: valley.at.length / 3 }, (_, i) => Math.floor((valley.at[3 * i + 1] + 0.5) * 10)));
    for (let k = 0; k < 10; k++) expect(found.has(k)).toBe(true);
    const sphere = at("\\left(x-30\\right)^2+\\left(y+50\\right)^2+z^2=100", 400);
    expect(sphere.index.length).toBeGreaterThan(300);
    expect(open(sphere)).toEqual([]);
  });
  test("what bends everywhere stays within limits", () => {
    for (const latex of ["z=\\tan x", "z=\\sin\\left(xy\\right)", "z=\\operatorname{floor}\\left(x\\right)", "z=\\int_0^x\\sin\\left(ty\\right)dt"])
      for (const detail of [0.35, 1]) {
        const began = performance.now();
        const { mesh } = solid(latex, detail)[0] as Built & { as: "mesh" };
        expect(mesh.index.length / 3, latex).toBeLessThan(detail < 1 ? 25_000 : 80_000);
        expect(mesh.index.length, latex).toBeGreaterThan(300);
        // A great deal more than it takes, as others may be busy here.
        expect(performance.now() - began, latex).toBeLessThan(6000);
      }
  });
  test("a pole is no surface", () => {
    const made = mesh("\\frac{1}{x}=z-z");
    expect(made.index).toHaveLength(0);
    const wall = corners(mesh("z=\\frac{1}{x}"));
    expect(wall.length).toBeGreaterThan(100);
  });
  test("surfaces in u and v, curves in t, points, shapes", () => {
    for (const [x, y, z] of corners(mesh("\\left(\\left(3+\\cos v\\right)\\cos u,\\left(3+\\cos v\\right)\\sin u,\\sin v\\right)"))) expect(Math.hypot(Math.hypot(x, y) - 3, z)).toBeCloseTo(1, 4);
    expect(solid("\\left(\\cos t,\\sin t,\\frac{t}{5}\\right)")[0]).toMatchObject({ as: "trail" });
    expect(solid("\\left(1,2,3\\right)")[0]).toMatchObject({ as: "points", at: Float32Array.of(0.2, 0.4, 0.6) });
    expect(solid("\\operatorname{vector}\\left(\\left(0,0,0\\right),\\left(5,0,0\\right)\\right)")[0]).toMatchObject({ as: "trail", arrow: true, trail: { at: Float32Array.of(0, 0, 0, 1, 0, 0) } });
    expect(solid("\\operatorname{sphere}\\left(\\left(1,0,0\\right),2\\right)")[0]).toMatchObject({ as: "mesh" });
    expect(solid("y=x^2")[0]).toMatchObject({ as: "mesh" });
  });
  test("cylinders and cones by their names", () => {
    for (const [x, y] of corners(mesh("r=2"))) expect(Math.hypot(x, y)).toBeCloseTo(2, 2);
    for (const [x, y, z] of corners(mesh("z=r"))) expect(z).toBeCloseTo(Math.hypot(x, y), 4);
  });
});
