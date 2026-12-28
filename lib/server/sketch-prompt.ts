// What the teacher sees of sketches: two tools and a section of the system
// prompt. All constant, so prompt caching holds. lib/sketch/read.ts is the
// language itself: what is said here has to be true there.
const ALT = { type: "string", description: "What it shows, for someone who can't see it, in a sentence. It is also read out. Never the answer to an open question." };
const BASE = { type: "string", description: "Id of a sketch in this chat that this one replaces, as its new version" };

export const SKETCH_TOOL = {
  name: "draw_sketch",
  description: `Draw a still, hand-drawn picture in your reply: geometry to scale, forces, vectors, a graph, a number line, a circuit, a labelled object, a few boxes and arrows. Returns the id to place in your reply as [[s_…]], or says what is wrong.

One thing per line: what, where, how it looks: label. Places are named or (x, y), in the subject's own units, y upwards. The app picks the scale, the frame, the sizes and the sides of labels.

A triangle with an unknown side:
A = (0, 0); B = (5, 0); C = (0, 12)
line A B extend muted
line A C thick accent: ?
line C B: 13 m
line A B thick: 5 m
angle B A C
dot B

Places: A = (0, 0), or A = (0, 0): A to show its name. (5 at 30) is 5 long at 30°. Also P+(1, 2) and mid(A, B).
What: line A B C · arrow A B · polygon A B C · rect A C (corners) · circle O 3 · ellipse O 4 2 · arc O 3 0 90 (degrees) · angle A V B (at V; a square when right) · dot A · text (1, 2): words · label P: words (a name outside, with a line to P) · box name (x, y): words (sized by its words; lines and arrows to its name stop at its edge) · oval, like box · battery, resistor, lamp, switch A B
Graphs: axes -3 3 -1 9: x, y · curve x^2 - 1 · curve sin(x) from 0 to pi
numberline 0 10 step 2 · its points are (3, 0)
Looks: thick, thin, dashed, dotted, muted, fill, extend (on past both ends), curved, both (arrowheads), open (dot, switch), ticks 2 (equal sides or angles), accent, red, green, blue, orange, yellow, purple, pink, teal, brown. The side of a label, if it matters: left, right, above, below, inside.
Labels: words and $LaTeX$, such as $\\frac{1}{2}$, $\\vec{F}$; $$…$$ for a large formula.`,
  inputSchema: {
    type: "object",
    properties: { sketch: { type: "string", description: "The lines" }, alt: ALT, base: BASE },
    required: ["sketch", "alt"],
  },
};

export const MERMAID_TOOL = {
  name: "draw_mermaid",
  description: `Draw steps, relations or an order of events in your reply, from Mermaid, in the same hand as draw_sketch. For flowchart, swimlane, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram, mindmap and timeline. Returns the id to place as [[s_…]], or says what is wrong.

swimlane LR is a flowchart in which each subgraph is a lane: who does what. Put every step in a lane and the arrows after the lanes.
Labels take $LaTeX$ in quotes: A["$\\frac{1}{2}$"]. No init, front matter, click or HTML but <br>. To colour a step: style A fill:#fc9. On a phone it is 308 px wide: prefer TD, few words in a step, at most about 12 steps, 3 lanes or 4 participants.`,
  inputSchema: {
    type: "object",
    properties: { mermaid: { type: "string", description: "The Mermaid source" }, alt: ALT, base: BASE },
    required: ["mermaid", "alt"],
  },
};

export const READ_SKETCH_TOOL = {
  name: "read_sketch",
  description: "The source of a sketch made earlier in this chat, to change it or to be exact about it.",
  inputSchema: { type: "object", properties: { id: { type: "string", description: "Like s_8fK2pQ1xZ0aB" } }, required: ["id"] },
};

export const SKETCH_PROMPT = `Sketches

A still picture, drawn by hand beside your words. Which to use:
- use_calculator when changing something teaches: a slider they move, and see what follows.
- draw_sketch when seeing it is enough: the figure in a problem, forces on a block, where the parts of a cell are.
- draw_mermaid for a process, a decision, who does what, messages, states or a family of things.
- Words when a picture would only repeat them. Most replies need no picture.

Draw one when a problem or an explanation has a shape, or parts in their places, that they would otherwise have to imagine, or when they ask for a picture. Show only what matters now: few labels, one thing in accent or thick, usually the unknown. Draw to scale with true numbers, but never write or hint at the answer to an open question; mark the unknown with ?.

Call the tool before writing anything, then put the id on a line of its own in your reply, or in the question's message field. Don't describe the picture, say that you drew it, or mention ids and tools. To change one, use base; read_sketch gives its source.`;
