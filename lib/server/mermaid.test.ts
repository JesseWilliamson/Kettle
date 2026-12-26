import { describe, expect, test } from "vitest";
import { Problems } from "@/lib/diagram/model";
import { Picture } from "@/lib/schema/sketch";
import { mermaids } from "@/lib/sketch/examples";
import { drawMermaid } from "./mermaid";

const problems = async (source: string) => {
  try {
    await drawMermaid(source);
  } catch (e) {
    if (e instanceof Problems) return e.list.join("\n");
    throw e;
  }
  return "";
};
const words = (p: Picture) => p.marks.flatMap((m) => (m.type === "text" ? [m.text] : [])).join(" ");
const heads = (p: Picture) => p.marks.flatMap((m) => (m.type === "path" ? (m.ends ?? []).filter(Boolean) : []));

describe("every kind", () => {
  for (const [name, { mermaid }] of Object.entries(mermaids))
    test(name + " is drawn, and always the same", async () => {
      const made = await drawMermaid(mermaid);
      expect(made.advice).toBeUndefined();
      expect(await drawMermaid(mermaid)).toEqual(made);
      for (const picture of [made.wide, made.narrow]) {
        // Only shapes and words, in colours of the page.
        expect(Picture.parse(picture)).toEqual(picture);
        for (const m of picture.marks) for (const v of Object.values(m).flat()) if (typeof v === "number") expect(Number.isFinite(v)).toBe(true);
      }
    });
  test("every arrow has its head, and every step its words", async () => {
    const { wide, narrow } = await drawMermaid(mermaids.steps.mermaid);
    for (const p of [wide, narrow]) {
      expect(heads(p)).toEqual(Array(7).fill("arrow"));
      for (const word of ["Too big?", "Go lower", "Found it", "yes", "no"]) expect(words(p)).toContain(word);
    }
  });
  test("a class inherits by an open triangle", async () => {
    expect(heads((await drawMermaid(mermaids.classes.mermaid)).wide)).toEqual(["triangle_outline", "triangle_outline"]);
  });
});

describe("lanes", () => {
  test("each step lies in its own", async () => {
    const { wide } = await drawMermaid(mermaids.lanes.mermaid);
    const lanes = wide.marks.filter((m) => m.type === "rect" && m.color === "$ink-half").filter((m) => m.type === "rect" && m.w > 200);
    expect(lanes).toHaveLength(3);
    const y = (said: string) => (wide.marks.find((m) => m.type === "text" && m.text === said) as { y: number }).y;
    for (const [i, step] of [[0, "Places order"], [1, "Cancels"], [2, "Packs it"]] as const) {
      const lane = lanes[i] as { y: number; h: number };
      expect(y(step)).toBeGreaterThan(lane.y);
      expect(y(step)).toBeLessThan(lane.y + lane.h);
    }
  });
});

test("a colour becomes the nearest one of the page's", async () => {
  const { wide } = await drawMermaid("flowchart TD\n A --> B\n style A fill:#fdd,stroke:#c00");
  expect(wide.marks.find((m) => m.type === "rect" && m.color === "$red")).toMatchObject({ fill: expect.stringMatching(/^\$red-/) });
});

describe("maths", () => {
  const formulas = (p: Picture) => p.marks.flatMap((m) => (m.type === "maths" ? [m] : []));
  test("is set where Mermaid left room for it, and the box around it is big enough", async () => {
    const { wide, narrow } = await drawMermaid('flowchart TD\n A["Area $\\frac{1}{2}bh$ is"] -->|"$x^2$"| B["$\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$"]');
    for (const p of [wide, narrow]) {
      const all = formulas(p);
      expect(all).toHaveLength(3);
      const boxes = p.marks.flatMap((m) => (m.type === "rect" ? [m] : []));
      for (const f of all) {
        const [w, h] = [(f.w * f.size) / 1000, ((f.up + f.down) * f.size) / 1000];
        expect(boxes.some((b) => b.x <= f.x - w / 2 && b.x + b.w >= f.x + w / 2 && b.y <= f.y - h / 2 && b.y + b.h >= f.y + h / 2)).toBe(true);
      }
      expect(words(p)).toContain("Area");
      expect(words(p)).not.toContain("$");
    }
  });
  test("in the name of a lane it is turned with it", async () => {
    const { wide } = await drawMermaid('swimlane LR\n subgraph a["Lane $x_1$"]\n  p[One]\n end\n subgraph b[Two]\n  q[Two]\n end\n p --> q');
    const [f] = formulas(wide);
    const name = wide.marks.find((m) => m.type === "text" && m.text === "Lane") as { x: number; y: number; turn: number };
    expect(f.turn).toBe(name.turn);
    expect(Math.abs(f.x - name.x)).toBeLessThan(8);
    expect(Math.abs(f.y - name.y)).toBeGreaterThan(20);
  });
  test("each formula that is wrong is named with its line", async () => {
    expect(await problems('flowchart TD\n A["$x$"] --> B["$\\foo$"]\n B --> C["$\\frac{1}{2$"]')).toMatch(/^line 2, “\$\\foo\$”: .*foo.*\nline 3, .*missing/);
  });
  test("money stays words", async () => {
    expect(words((await drawMermaid('flowchart TD\n A["It costs $5 or $6"] --> B')).wide)).toContain("$5 or $6");
  });
});

describe("what is wrong goes back with its line", () => {
  test("a syntax error", async () => {
    expect(await problems("flowchart LR\n A --> B\n B[foo")).toMatch(/^line 3, “B\[foo”: .*\]/);
    expect(await problems("sequenceDiagram\n A->>B hi")).toMatch(/^line 2/);
  });
  test("another kind, or nothing", async () => {
    expect(await problems("pie\n a: 1")).toMatch(/must start with flowchart/);
    expect(await problems("")).toMatch(/must start with/);
  });
  test("more than fits", async () => {
    expect(await problems("flowchart TD\n" + Array.from({ length: 50 }, (_, i) => `a${i}-->a${i + 1}`).join("\n"))).toMatch(/40 nodes/);
    expect(await problems("flowchart TD\n A[" + "x".repeat(6000) + "]")).toMatch(/5000/);
  });
});

describe("it isn't trusted", () => {
  test("settings are refused wherever they are", async () => {
    for (const source of ['%%{init: {"securityLevel": "loose"}}%%\nflowchart TD\n A-->B', "---\nconfig:\n  securityLevel: loose\n---\nflowchart TD\n A-->B", "flowchart TD\n A-->B\n %% {init: {}}%%", "flowchart TD\n A-->B\n %%  { init: {} }%%"])
      expect(await problems(source)).toMatch(/front matter/);
  });
  test("links, calls, HTML and styles leave nothing but words", async () => {
    const { wide } = await drawMermaid('flowchart TD\n A["<img src=x onerror=alert(1)><b>hi</b>"] --> B\n click A "javascript:alert(1)"\n click B call alert()\n linkStyle 0 stroke:#f00');
    const all = JSON.stringify(wide);
    expect(all).not.toMatch(/javascript|evil|onerror=.*src/);
    for (const m of wide.marks) expect(Object.keys(m).every((k) => ["type", "x", "y", "w", "h", "round", "color", "width", "dash", "fill", "points", "close", "curve", "ends", "text", "size", "turn"].includes(k))).toBe(true);
  });
});
