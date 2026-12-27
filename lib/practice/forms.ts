// The forms a practice question can take, in one list (cloud/PRACTICE.md). To
// add one, say here what it asks for, when and where it may be asked, how it is
// answered and what a right or wrong answer proves. The model reads `brief`.

/** How demanding a question is, from recalling an idea to a whole problem. */
export const demands = ["recall", "explain", "use", "tell", "combine", "solve"] as const;
export type Demand = (typeof demands)[number];

/** Whether someone can write at length here: a keyboard, or only a touch screen. */
export const places = ["keys", "touch"] as const;
export type Place = (typeof places)[number];

export type Form = {
  /** What to ask for, as the model is told. */
  brief: string;
  demands: readonly Demand[];
  /** Only here. Both without it. */
  place?: Place;
  /** How it is answered. */
  box: "choice" | "order" | "text";
  /** How often somebody who couldn't do the whole thing gets it right anyway. */
  guess: number;
  /** How often somebody who could gets it wrong anyway. */
  slip: number;
  /** Asks how sure they are: where a guess could pass for knowledge. */
  sure?: true;
};

const define = <Id extends string>(forms: Record<Id, Form>) => forms;
export const forms = define({
  choose: {
    brief: "Pick the one right answer among three to five, each wrong one a mistake somebody who half knows it makes.",
    demands: ["recall", "tell"],
    box: "choice",
    guess: 0.5,
    slip: 0.05,
    sure: true,
  },
  recall: {
    brief: "Say the idea itself from memory: the rule, the condition, the definition, the formula. A line or two.",
    demands: ["recall"],
    box: "text",
    guess: 0.4,
    slip: 0.05,
    sure: true,
  },
  order: {
    brief: "Put four to six steps in order: of a proof, a derivation, an algorithm, a process. Only one order may be right.",
    demands: ["combine", "solve"],
    box: "order",
    guess: 0.4,
    slip: 0.1,
  },
  spot: {
    brief: "Show a short piece of work with one real mistake in it, or whose outcome hangs on one line. They say which, and why.",
    demands: ["tell", "solve"],
    box: "text",
    guess: 0.3,
    slip: 0.1,
    sure: true,
  },
  next: {
    brief: "Stop in the middle of something and ask what comes next, or what it gives in the end.",
    demands: ["use", "solve"],
    box: "text",
    guess: 0.3,
    slip: 0.1,
    sure: true,
  },
  plan: {
    brief: "Set a whole problem and ask only how to go about it: the technique, why it fits here, and what it costs or what has to hold (running time, invariant, condition). They don't carry it out.",
    demands: ["combine", "solve"],
    box: "text",
    guess: 0.3,
    slip: 0.15,
    sure: true,
  },
  explain: {
    brief: "Explain in their own words why it is so, or how it works, to somebody who hasn't met it.",
    demands: ["explain", "tell"],
    box: "text",
    guess: 0.1,
    slip: 0.15,
  },
  draw: {
    brief: "Draw it: the figure, the graph, the forces, the layout. Say what has to be marked. Only when a drawing really shows whether they have it.",
    demands: ["explain", "use"],
    box: "text",
    guess: 0.1,
    slip: 0.2,
  },
  use: {
    brief: "Work out a case they haven't met, whose surface looks different, and say how they got there.",
    demands: ["use", "combine"],
    box: "text",
    guess: 0.05,
    slip: 0.2,
  },
  solve: {
    brief: "A whole problem, done in full: derive the formula, prove it, write the code, make the thing and give reasons. The piece has to do real work in it.",
    demands: ["solve"],
    place: "keys",
    box: "text",
    guess: 0,
    slip: 0.4,
  },
});
export type FormId = keyof typeof forms;
export const formIds = Object.keys(forms) as FormId[];
export const isForm = (id: unknown): id is FormId => typeof id === "string" && Object.hasOwn(forms, id);

/** The forms a question this demanding can take here. */
export const formsFor = (demand: Demand, place: Place) =>
  formIds.filter((id) => {
    const { demands, place: only } = forms[id];
    // Where the whole thing can be done, nothing less counts as solving it.
    if (demand === "solve" && place === "keys") return id === "solve";
    // With a keyboard, picking the idea from a list would only be easier.
    if (demand === "recall" && place === "keys") return id === "recall";
    return demands.includes(demand) && (!only || only === place);
  });
