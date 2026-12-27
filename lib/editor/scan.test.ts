// @vitest-environment node
import { expect, test } from "vitest";
import { dice, noise, someNote } from "./generate";
import { mask, retag, scan, tagOf } from "./scan";

test("tags, links and files are found where they are words", () => {
  const text = `---
tags: [maths, Shader/noise]
---
# On #light

A #light/diffuse surface (#x1), not a#b, #12 or \\#hidden. In \`#code\` and $#x$ and [a](https://a.b/#frag) and https://a.b/#frag none.

\`\`\`c
#define X
\`\`\`
> [!tip] #Ánh-sáng
> - see [[Rendering|the words]], [[Rendering#Part]] and ![[pic_Abc123def456.png|a #caption|40]]

![[draw_Abc123def456]]

![[note_Abc123def456|Other]]

| #cell | b |
|---|---|

<div>#html</div>

#Light again, #日本語, #🚀go.`;
  expect(scan(text)).toEqual({
    tags: ["maths", "Shader/noise", "light", "light/diffuse", "x1", "Ánh-sáng", "cell", "日本語", "🚀go"],
    links: ["Rendering", "note_Abc123def456"],
    files: ["pic_Abc123def456.png", "draw_Abc123def456"],
  });
  expect(["Integration by parts", "#a", "12", "", "a.b", "x/", "日本"].map(tagOf)).toEqual(["Integration-by-parts", "a", "", "", "", "x", "日本"]);
});

test("a tag is renamed or taken out, and nothing else changes", () => {
  const text = "---\ntags: [a, b]\nother: 1 # why\n---\nOn #a, #A/deep and #ab, `#a`, [[#a]].\n\n    #a in code\n";
  expect(retag(text, "a", "c/d")).toBe("---\ntags: [c/d, b]\nother: 1 # why\n---\nOn #c/d, #c/d/deep and #ab, `#a`, [[#a]].\n\n    #a in code\n");
  expect(retag(text, "a", null)).toBe("---\ntags: [b]\nother: 1 # why\n---\nOn a, #A/deep and #ab, `#a`, [[#a]].\n\n    #a in code\n");
  expect(retag(text, "none", "x")).toBe(text);
  expect(retag("---\ntags: a\n---\nx", "a", null)).toBe("x");
});

test("what is hidden for the search keeps its length", () => {
  for (let seed = 1; seed < 400; seed++)
    for (const make of [someNote, noise]) {
      const text = make(dice(seed));
      const hidden = mask(text);
      expect(hidden.length, String(seed)).toBe(text.length);
      for (let i = 0; i < text.length; i++) if (hidden[i] !== text[i] && hidden[i] !== "\0") throw new Error(`${seed}: ${i}`);
      expect(retag(text, "tag", "tag")).toBe(text);
    }
});
