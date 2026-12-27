// The question at the top of the home page and the diagram that answers it.
import type { Question } from "@/lib/schema/chat";

export const question = {
  id: "q_home00000001",
  kind: "choice",
  question:
    "Two equal coins lie flat on a table, edge to edge. You roll one all the way round the other, without slipping, until it is back where it started.\n\nHow many full turns does it make?",
  options: ["Half a turn", "One", "Two", "It depends on how big the coins are"],
  confidence: true,
} satisfies Question;
/** Which option is right. */
export const RIGHT = 2;

/** `R` is how many times as wide the inner coin is. Both always fit in the same
    circle, so that the drawing fills its frame. */
export const rolling = {
  title: "Roll one coin round the other",
  alt: "Two coins that touch. The outer one can be dragged round the inner one and rolls as it goes, with an arrow on it that shows how far it has turned. The parts of the two edges that have touched are marked.",
  controls: [
    { name: "a", label: "Way round", min: 0, max: 360, step: 5, value: 0, unit: "°", play: true },
    { name: "k", label: "Inner coin", options: ["equal", "twice as wide", "three times"], value: 0 },
  ],
  values: [
    { name: "R", expr: "k + 1" },
    { name: "s", expr: "3/(R + 2)" },
    { name: "t", expr: "(R + 1)*a" },
  ],
  points: [{ name: "C", at: ["(R + 1)*s*sin(a*deg)", "(R + 1)*s*cos(a*deg)"], drag: ["a"] }],
  shapes: [
    { type: "circle", center: [0, 0], r: "(R + 1)*s", color: "muted", dashed: true },
    { type: "circle", center: [0, 0], r: "R*s", fill: true },
    { type: "circle", center: "C", r: "s", color: "accent", fill: true },
    { type: "arc", center: [0, 0], r: "R*s", from: "(90 - a)*deg", to: "90*deg", color: "amber", show: "a > 0" },
    { type: "arc", center: "C", r: "s", from: "(-90 - t)*deg", to: "(-90 - a)*deg", color: "amber", show: "a > 0" },
    { type: "line", arrow: true, color: "accent", points: ["C", ["C.x + 0.82*s*sin(t*deg)", "C.y + 0.82*s*cos(t*deg)"]] },
  ],
  notes: ["Turns made: {{t/360|2}}"],
};
