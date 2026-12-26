import { MathJaxTexFont } from "@mathjax/mathjax-tex-font/js/svg.js";
import { expect, test } from "vitest";
import { lettersOf, stretched, type Chars, type Delimiter } from "./letters";

// What letters.ts makes of the TeX font. With -u it is written again.
test("frame.ts is up to date", async () => {
  const { defaultChars, defaultDelimiters } = MathJaxTexFont as unknown as { defaultChars: Chars; defaultDelimiters: Record<number, Delimiter> };
  const frame = { chars: lettersOf(defaultChars), delimiters: stretched(defaultDelimiters) };
  await expect(`// Made by letters.ts.\nexport const FRAME: string =\n  ${JSON.stringify(JSON.stringify(frame))};\n`).toMatchFileSnapshot("./frame.ts");
});
