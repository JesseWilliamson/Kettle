// Measures how often a recording of a phrase gets a score, and one of something
// else none, with the real judge and lib/speech/doubt.ts. The results so far are
// in cloud/SPEECH.md, "When the judge doubts".
//
//   node cloud/sounds/doubt.mjs <folder> <language>
//
// It needs uv, a language with spaces between its words, and a folder with what
// isn't in the repository: model.onnx and pronunciada-<language>.bin from
// Pronunciada's page, and natives' recordings (mono, 16 kHz, 16 bit), listed in
// <language>.json:
//
//   [{ "wav": "a.wav", "text": "…", "accent": "north", "half": "A", "cut": true }, …]
//
// half: limits are chosen on A and checked on B, so nobody may speak in both.
// cut: longer than a phrase, so phrases of one to six words are cut out of it.
// Recordings in other languages may lie in <folder>/foreign.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { createScorer } from "pronunciada";
import { isDoubted, settle } from "../../lib/speech/doubt.ts";

const [folder, lang] = process.argv.slice(2);
if (!lang) throw Error("node cloud/sounds/doubt.mjs <folder> <language>");
const file = (name) => readFileSync(resolve(folder, name));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** What cloud/sounds makes of each text; nothing where it can't read all of it. */
function targets(asked) {
  const lines = asked.map(([text, accent = ""]) => JSON.stringify({ text, lang, accent }) + "\n");
  const { stdout, stderr } = spawnSync("uv", ["run", "--locked", "python", "-W", "ignore::SyntaxWarning", "sounds.py"], { cwd: import.meta.dirname, input: lines.join(""), encoding: "utf8", maxBuffer: 2 ** 31 - 1 });
  const answers = stdout.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((l) => "target" in l || "error" in l);
  if (answers.length !== asked.length) throw Error("cloud/sounds answered " + answers.length + " of " + asked.length + "\n" + stderr.slice(-500));
  return answers.map(({ target }) => (target?.warnings?.some((w) => /^(no_pron|ipa_dropped)/.test(w)) ? undefined : target));
}
function samplesOf(wav) {
  const bytes = file(wav);
  let at = 12;
  while (bytes.toString("latin1", at, at + 4) !== "data") at += 8 + bytes.readUInt32LE(at + 4);
  return Float32Array.from({ length: (bytes.length - at - 8) >> 1 }, (_, i) => bytes.readInt16LE(at + 8 + 2 * i) / 32768);
}
const make = (seconds, of) => Float32Array.from({ length: Math.round(seconds * 16_000) }, (_, i) => of(i / 16_000));
const hiss = (loud) => () => (Math.random() - 0.5) * loud;
/** With the quiet around it that a microphone records. */
function recorded(said) {
  const all = make(said.length / 16_000 + 1, hiss(0.0008));
  said.forEach((v, i) => (all[6_400 + i] += v));
  return all;
}
const words = (text) => text.replace(/[^\p{L}\p{M}\s'’-]/gu, " ").split(/\s+/).filter(Boolean);
/** Tones aren't judged, so words that only differ in them are the same. */
const toneless = (text) => text.toLowerCase().normalize("NFD").replace(/[\u0300\u0301\u0303\u0309\u0323]/g, "").normalize("NFC");

const scorer = await createScorer({ lang, model: new Uint8Array(file("model.onnx")), bundle: new Uint8Array(file(`pronunciada-${lang}.bin`)) });
const readings = JSON.parse(file(lang + ".json"));
const phrases = [];
targets(readings.map((r) => [r.text, r.accent])).forEach((target, i) => {
  const { cut, wav, text, accent, half } = readings[i];
  if (!target) return;
  const samples = samplesOf(wav);
  if (!cut) return void phrases.push({ accent, half, text, samples });
  const { warnings, prob, words: said } = scorer.score(samples, target);
  if (isDoubted(warnings) || prob < 0.5) return;
  for (let n = 1; n <= Math.min(6, said.length); n++) {
    const at = Math.floor(Math.random() * (said.length - n + 1));
    const run = said.slice(at, at + n);
    // What the judge didn't hear well in the whole reading may not have been read.
    if (run.some((w) => w.omitted || w.prob < 0.5)) continue;
    const from = Math.max(said[at - 1]?.end ?? 0, run[0].start - 0.06);
    const to = Math.min(said[at + n]?.start ?? Infinity, run[n - 1].end + 0.08);
    phrases.push({ accent, half, text: run.map((w) => w.text).join(" "), samples: samples.slice(from * 16_000, to * 16_000) });
  }
});

const foreign = existsSync(resolve(folder, "foreign")) ? readdirSync(resolve(folder, "foreign")).map((f) => samplesOf(join("foreign", f))) : [];
const tries = phrases.flatMap((p) => {
  const mine = words(p.text);
  const beside = phrases.filter((o) => o !== p && o.half === p.half && o.accent === p.accent && toneless(o.text) !== toneless(p.text));
  const others = beside.filter((o) => words(o.text).length === mine.length);
  const at = Math.floor(Math.random() * mine.length);
  const word = beside.length && pick(words(pick(beside).text));
  const list = [{ kind: "said right", ...p }];
  if (others.length) list.push({ kind: "another phrase", ...p, text: pick(others).text });
  if (mine.length > 1 && word && toneless(word) !== toneless(mine[at])) list.push({ kind: "one word exchanged", ...p, at, text: mine.with(at, word).join(" ") });
  if (foreign.length && Math.random() < 0.25) {
    const from = pick(foreign);
    const start = Math.floor(Math.random() * Math.max(1, from.length - p.samples.length));
    list.push({ kind: "another language", ...p, samples: from.slice(start, start + p.samples.length) });
  }
  const seconds = p.samples.length / 16_000;
  if (Math.random() < 0.25) list.push({ kind: "no speech", ...p, samples: pick([make(seconds, hiss(0.12)), make(seconds, hiss(0.002)), make(seconds, (t) => 0.1 * Math.sin(880 * t) + 0.05 * Math.sin(1760 * t))]) });
  return list;
});

const asked = targets(tries.map((t) => [t.text, t.accent]));
const noScore = (s) => isDoubted(s.warnings) || s.words.every((w) => w.omitted);
const halves = {};
tries.forEach(({ kind, half, samples, at }, i) => {
  if (i % 100 === 99) console.error(i + 1, "of", tries.length);
  if (!asked[i]) return;
  const judged = scorer.score(recorded(samples), asked[i]);
  const settled = settle(judged);
  const sum = ((halves[half] ??= {})[kind] ??= { tries: 0, "no score from the judge": 0, "nor from the app": 0, "words in the difference": 0, "clear ones": 0, "clear, but exchanged": 0 });
  sum.tries++;
  sum["no score from the judge"] += noScore(judged);
  sum["nor from the app"] += noScore(settled);
  if (settled === judged) return;
  settled.words.forEach((w, j) => {
    if (j === at) return void (sum["clear, but exchanged"] += w.prob >= 0.5);
    sum["words in the difference"]++;
    sum["clear ones"] += w.prob >= 0.5;
  });
});
for (const half of Object.keys(halves).sort()) {
  console.log(`${lang}, half ${half}`);
  console.table(halves[half]);
}
