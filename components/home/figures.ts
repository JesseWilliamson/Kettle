// What the home page draws, in the lines a teacher writes (cloud/SKETCHES.md).
import { drawSketch, type Pictures } from "@/lib/sketch/check";
import { checkDiagram } from "@/lib/diagram/check";
import type { DiagramRef } from "@/lib/schema/diagram";
import { rolling } from "./lesson";

type Source = { alt: string; sketch: string };
export type Drawing = Pick<Pictures, "wide" | "narrow"> & { alt: string };

/** Not how it ends: the question is still open. */
const coins: Source = {
  alt: "Two equal coins, one on top of the other, edge to edge. The upper one has an arrow on it that points up. A curved arrow shows the way it will roll, all the way round the lower one.",
  sketch: `C = (0, 2)
circle (0, 0) 1 fill muted
circle C 1 thick accent fill
arrow C+(0,-0.55) C+(0,0.55) thick
arrow (1.34, 1.49) (1.87, 0.71) (1.99, -0.22) (1.67, -1.11) (0.98, -1.75) (0.07, -2.0) (-0.85, -1.81) (-1.58, -1.22) (-1.97, -0.36) (-1.91, 0.58) (-1.44, 1.39) curved muted
text (3.1, 0.17) muted: all the way
text (3.1, -0.17) muted: round`,
};
const sheet: (Source & { asks: string; answer: string })[] = [
  {
    asks: "Why is there so often a desert behind a mountain range?",
    answer: "Air cools as it climbs, and drops its rain on the way up. What comes down the other side is dry.",
    alt: "A mountain in cross-section. Wet air blows up one side, under a cloud that rains, with forest below. Dry air comes down the other side, to a desert.",
    sketch: `polygon (0,0) (3.4,0) (6.4,4) (9.4,0) (13,0) (13,-0.7) (0,-0.7) fill muted
line (3.4,0) (6.4,4) (9.4,0) thick
polygon (2.26,4.59) (2.1,4.77) (2.05,5.01) (2.11,5.24) (2.28,5.42) (2.51,5.5) (2.88,5.71) (3.08,5.93) (3.35,6.05) (3.65,6.05) (3.92,5.93) (4.12,5.71) (4.6,5.54) (4.83,5.46) (5.0,5.27) (5.07,5.03) (5.01,4.78) (4.85,4.59) fill muted
line (2.7,4.1) (2.4,3.3) blue
line (3.5,4.1) (3.2,3.3) blue
line (4.3,4.1) (4,3.3) blue
line (3.1,3.1) (2.8,2.3) blue
line (3.9,3.1) (3.6,2.3) blue
arrow (0.1,0.9) (1.9,1) (3.5,1.9) curved thick blue
arrow (8,3.4) (9.7,1.5) (12.4,1) curved thick orange
text (0.9,1.7) blue: wet air
text (11.2,2.5) orange: dry air
text (1.7,-1.3): forest
text (11.2,-1.3): desert`,
  },
  {
    asks: "Which way up is the picture in your eye?",
    answer: "Upside down. Light from the top and from the foot of the tree crosses in the lens.",
    alt: "A tree and an eye in cross-section. Lines from the top and the foot of the tree cross in the lens, and a small tree stands on its head on the retina.",
    sketch: `circle (0,0) 2.4
ellipse (-2,0) 0.4 1.05 fill accent
line (-7.5,-1.1) (-7.5,0.1) brown thick
circle (-7.5,0.55) 0.55 fill green
line (-7.5,1.1) (-2,0) (2.1,-0.82) muted
line (-7.5,-1.1) (-2,0) (2.1,0.82) muted
line (2.05,0.82) (2.05,0) brown thick
circle (2.05,-0.41) 0.41 fill green
text (-3,-1.6): lens
label (2.3,0.6): retina`,
  },
  {
    asks: "Why does one string sound like several notes?",
    answer: "It swings whole, in halves and in thirds, all at once.",
    alt: "One string drawn three times. Swinging whole it sounds a C, in halves the next C, an octave up, and in thirds the G above that.",
    sketch: `curve 7 + 0.75*sin(x/3) from 0 to 9.4248 thick accent
curve 7 - 0.75*sin(x/3) from 0 to 9.4248 muted
curve 3.5 + 0.75*sin(2*x/3) from 0 to 9.4248 thick accent
curve 3.5 - 0.75*sin(2*x/3) from 0 to 9.4248 muted
curve 0.75*sin(x) from 0 to 9.4248 thick accent
curve -0.75*sin(x) from 0 to 9.4248 muted
text (4.71, 8.4): whole: a C
text (4.71, 4.9): halves: the next C
text (4.71, 1.4): thirds: the G above`,
  },
  {
    asks: "Does the Moon turn?",
    answer: "Once on every trip round the Earth, as going round alone made the coin turn. That is why we only ever see one side.",
    alt: "The Moon at four places on its way round the Earth. A mark on it points at the Earth each time.",
    sketch: `circle (0,0) 1.1 fill blue: Earth
circle (0,0) 3 dashed muted
circle (3,0) 0.6 fill muted
circle (0,3) 0.6 fill muted
circle (-3,0) 0.6 fill muted
circle (0,-3) 0.6 fill muted
line (2.4,0) (3,0) thick accent
line (0,2.4) (0,3) thick accent
line (-2.4,0) (-3,0) thick accent
line (0,-2.4) (0,-3) thick accent
text (4.35,0): Moon`,
  },
  {
    asks: "What are the buttresses of a cathedral for?",
    answer: "An arch pushes outwards as well as down. The buttresses push back.",
    alt: "A stone arch with its weight pressing down, a push outwards on each side, and a sloping buttress leaning against each side.",
    sketch: `arc (0,3) 2 0 180 thick
arc (0,3) 2.6 0 180 thick
line (2,3) (2,0) thick
line (2.6,3) (2.6,0) thick
line (-2,3) (-2,0) thick
line (-2.6,3) (-2.6,0) thick
line (-6.5,0) (6.5,0) muted
polygon (2.6,3) (5.4,0) (4.4,0) (2.6,2.1) fill muted
polygon (-2.6,3) (-5.4,0) (-4.4,0) (-2.6,2.1) fill muted
arrow (0,7) (0,5.8) red thick: weight
arrow (2.8,3.5) (4.6,3.5) red thick
arrow (-2.8,3.5) (-4.6,3.5) red thick
text (3.8,4.2) red: push
text (-3.8,4.2) red: push`,
  },
  {
    asks: "Why does a heart have two halves?",
    answer: "Blood passes through it twice on every round: on the way to the lungs, and on the way to the body.",
    alt: "A heart in two halves, with the lungs above and the body below. Blood goes from the right half to the lungs, back to the left half, on to the body, and back to the right half.",
    sketch: `polygon (0.0, 0.5) (-0.03, 0.63) (-0.2, 0.93) (-0.57, 1.16) (-1.04, 1.15) (-1.44, 0.86) (-1.6, 0.4) (-1.44, -0.09) (-1.04, -0.55) (-0.57, -0.96) (-0.2, -1.33) (-0.03, -1.6) (0.0, -1.7) fill blue
polygon (0.0, 0.5) (0.03, 0.63) (0.2, 0.93) (0.57, 1.16) (1.04, 1.15) (1.44, 0.86) (1.6, 0.4) (1.44, -0.09) (1.04, -0.55) (0.57, -0.96) (0.2, -1.33) (0.03, -1.6) (0.0, -1.7) fill red
oval lungs (0,4.1): lungs
oval body (0,-4.1): body
arrow (-1.25, 1.55) (-1.76, 2.11) (-1.95, 2.67) (-1.71, 3.24) (-1.15, 3.8) curved thick blue
arrow (1.15, 3.8) (1.71, 3.24) (1.95, 2.67) (1.76, 2.11) (1.25, 1.55) curved thick red
arrow (1.25, -1.3) (1.76, -1.93) (1.95, -2.55) (1.71, -3.17) (1.15, -3.8) curved thick red
arrow (-1.15, -3.8) (-1.71, -3.17) (-1.95, -2.55) (-1.76, -1.92) (-1.25, -1.3) curved thick blue
text (-2.9,0.3) blue: right
text (-2.9,-0.2) blue: half
text (2.9,0.3) red: left
text (2.9,-0.2) red: half`,
  },
];

const draw = async <T extends Source>({ sketch, ...rest }: T) => {
  const { wide, narrow } = await drawSketch(sketch);
  return { wide, narrow, ...rest };
};
const make = async () => ({
  coins: await draw(coins),
  sheet: await Promise.all(sheet.map(draw)),
  rolling: { id: "d_home00000001", version: 1, title: rolling.title, diagram: checkDiagram(rolling).diagram } satisfies DiagramRef,
});
let made: ReturnType<typeof make> | undefined;
/** Worked out once, for as long as the server runs. */
export const figures = () => (made ??= make());
