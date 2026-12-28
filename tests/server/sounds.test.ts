// The program that works out sounds: that all parts are of one version, and what
// it says about Vietnamese. The second needs Python's packages in cloud/sounds/.venv
// (`uv sync --locked` there), which only a computer that has practised with has.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { LANGUAGES } from "pronunciada";
import { expect, test } from "vitest";
import { JUDGED, PRONUNCIADA, type Target } from "../../lib/speech/judged";

const root = join(import.meta.dirname, "../..");
const folder = join(root, "cloud/sounds");
const read = (path: string) => readFileSync(join(root, path), "utf8");

test("the judge, the sounds and the files are of one version", () => {
  expect(JSON.parse(read("package.json")).dependencies.pronunciada).toBe(PRONUNCIADA);
  expect(JSON.parse(read("node_modules/pronunciada/package.json")).version).toBe(PRONUNCIADA);
  expect(read("cloud/sounds/pyproject.toml")).toContain(`"pronunciada==${PRONUNCIADA}"`);
  expect(read("cloud/sounds/uv.lock")).toMatch(new RegExp(`name = "pronunciada"\\nversion = "${PRONUNCIADA.replaceAll(".", "\\.")}"`));
  expect([...JUDGED].sort()).toEqual([...LANGUAGES].sort());
});

const python = join(folder, ".venv/bin/python");
/** Each word with its sounds, the first of each being the main one: "da z/j aː". */
function ask(requests: object[]): (string[] | string)[] {
  const out = execFileSync(python, ["sounds.py"], { cwd: folder, input: requests.map((r) => JSON.stringify(r) + "\n").join(""), encoding: "utf8", env: { PATH: process.env.PATH, PYTHONDONTWRITEBYTECODE: "1" } as any });
  const [ready, ...answers] = out.trim().split("\n").map((l) => JSON.parse(l));
  expect(ready).toEqual({ ready: PRONUNCIADA });
  return answers.map((a: { target: Target; error?: string }) => a.error ?? a.target.words.map((w: any) => w.text + " " + w.syllables.flatMap((s: any) => s.phones.map((p: any) => [p.ipa, ...p.alts.map(([ipa]: [string]) => ipa).sort()].join("/"))).join(" ")));
}

test.skipIf(!existsSync(python))("Hanoi's sounds come first when asked for, and Saigon's are accepted as well", () => {
  const text = "da gia ra sa tra va";
  const first = (words: string[] | string) => (words as string[]).map((w) => w.split(" ")[1]);
  const [north, south, nothing, unknown] = ask([{ text, lang: "vi", accent: "north" }, { text, lang: "vi", accent: "" }, { text: "!!!", lang: "vi" }, { text: "a", lang: "tlh" }]);
  expect(first(north).map((s) => s.split("/")[0])).toEqual(["z", "z", "z", "s", "tɕ", "v"]);
  expect(first(south).map((s) => s.split("/")[0])).not.toEqual(first(north).map((s) => s.split("/")[0]));
  // Whatever is right in Saigon's order is right in Hanoi's.
  first(south).forEach((s, i) => expect(first(north)[i].split("/")).toEqual(expect.arrayContaining(s.split("/"))));
  expect(first(north)[4].split("/")).toEqual(expect.arrayContaining(["tɕ", "ʈ"]));
  expect(nothing).toBe("unreadable");
  expect(["unreadable", "failed"]).toContain(unknown);
});
