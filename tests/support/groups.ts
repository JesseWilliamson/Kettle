// An invented graph in six subjects, for groups by meaning: calculus and shaders
// rest on some trigonometry, and a few propositions fit nowhere.
import { graph, id } from "./graph";

const subjects = {
  Trigonometry: ["Radian", "Unit circle", "Sine as a ratio", "Cosine as a ratio", "Pythagorean identity", "Sine repeats", "Tangent", "Amplitude", "Law of sines", "Law of cosines", "Angle sum for sine", "Phase shift"],
  Calculus: ["Limit", "Derivative as a limit", "Power rule", "Product rule", "Chain rule", "Derivative of sine", "Definite integral", "Fundamental theorem", "Maximum at zero slope", "Substitution", "Exponential is its own derivative", "Second derivative"],
  Shaders: ["Fragment shader", "Vertex shader", "Uniform", "Varying", "Runs in parallel", "smoothstep", "Signed distance function", "Soft edges", "Waves with sine", "Texture sampling", "Normal map", "Overdraw"],
  Vietnamese: ["Six tones", "Dấu sắc", "Dấu nặng", "Tone changes meaning", "Chào", "Pronouns by age", "Classifiers in Vietnamese", "Không for negation", "Questions with không", "No conjugation", "Đã for the past", "Chữ Quốc ngữ", "Initial đ", "Phở"],
  Mandarin: ["Four tones", "Third tone change", "Pinyin", "Measure words", "Particle le", "Ma for questions", "Radicals", "Sound parts", "Topic first"],
  Buddhism: ["First noble truth", "Second noble truth", "Third noble truth", "Eightfold path", "Impermanence", "No fixed self", "Dependent origination", "Middle way", "Mindfulness", "Bodhisattva", "Zen", "Karma"],
  Loose: ["Compound interest", "Maillard reaction", "Affordance", "Sourdough starter"],
};
const chains = [
  "Unit circle > Pythagorean identity",
  "Radian + Unit circle > Sine repeats",
  "Sine as a ratio + Cosine as a ratio > Tangent",
  "Sine repeats > Amplitude",
  "Sine as a ratio > Law of sines",
  "Cosine as a ratio > Law of cosines",
  "Unit circle > Angle sum for sine",
  "Sine repeats > Phase shift",
  "Limit > Derivative as a limit",
  "Derivative as a limit > Power rule",
  "Derivative as a limit > Product rule",
  "Derivative as a limit > Chain rule",
  "Derivative as a limit + Angle sum for sine + Radian > Derivative of sine",
  "Limit > Definite integral",
  "Definite integral + Derivative as a limit > Fundamental theorem",
  "Derivative as a limit > Maximum at zero slope",
  "Chain rule + Fundamental theorem > Substitution",
  "Derivative as a limit > Exponential is its own derivative",
  "Derivative as a limit > Second derivative",
  "Vertex shader + Fragment shader > Varying",
  "Fragment shader > Runs in parallel",
  "smoothstep + Signed distance function > Soft edges",
  "Uniform + Sine repeats > Waves with sine",
  "Fragment shader > Texture sampling",
  "Texture sampling > Normal map",
  "Fragment shader > Overdraw",
  "Six tones > Dấu nặng",
  "Six tones > Tone changes meaning",
  "Pronouns by age > Chào",
  "Không for negation > Questions with không",
  "No conjugation > Đã for the past",
  "Four tones > Third tone change",
  "Radicals > Sound parts",
  "First noble truth > Second noble truth",
  "Second noble truth > Third noble truth",
  "Third noble truth > Eightfold path",
  "Impermanence > No fixed self",
  "Impermanence > Mindfulness",
  "Dependent origination > Karma",
];
type Subject = Exclude<keyof typeof subjects, "Loose">;
const colours: Record<Subject, string> = { Trigonometry: "#e07b77", Calculus: "#ecae68", Shaders: "#a4c97c", Vietnamese: "#62bbad", Mandarin: "#73a7e9", Buddhism: "#b49ae9" };
/** How alike they are in meaning, as lib/server/meaning.ts has it. */
const near = [
  [1, -0.02, -0.03, -0.34, -0.43, -0.23],
  [-0.02, 1, 0.07, -0.48, -0.34, -0.4],
  [-0.03, 0.07, 1, -0.45, -0.28, -0.36],
  [-0.34, -0.48, -0.45, 1, 0.44, 0.06],
  [-0.43, -0.34, -0.28, 0.44, 1, -0.08],
  [-0.23, -0.4, -0.36, 0.06, -0.08, 1],
];

export const names = (subject: Subject) => subjects[subject];
export const members = (subject: Subject) => subjects[subject].map(id);
const order = Object.keys(colours) as Subject[];
const groupId = (subject: string) => "g_" + subject.padEnd(12, "0").slice(0, 12);
export const topic = (subject: Subject) => ({
  id: groupId(subject),
  name: subject,
  color: colours[subject],
  members: members(subject),
  sorted: true,
  near: Object.fromEntries(order.map((other, i) => [groupId(other), near[order.indexOf(subject)][i]]).filter(([other]) => other !== groupId(subject))),
});
/** The graph, sorted into its subjects or into some of them. */
export function grouped(some: Subject[] = order) {
  const all = Object.values(subjects).flat();
  const g: any = graph(all, chains);
  // Known well at the bottom of a subject, and less further up.
  g.recall = Object.fromEntries(Object.values(subjects).flatMap((s) => s.map((name, i) => [id(name), { now: Math.max(0.1, 0.98 - (0.9 * i) / s.length), answers: 1 }])));
  g.groups = some.map(topic);
  g.topics = order.map((subject) => ({ name: subject, color: colours[subject] }));
  g.belongs = Object.fromEntries(order.map((subject) => [subject.toLowerCase(), members(subject)]));
  return g;
}
