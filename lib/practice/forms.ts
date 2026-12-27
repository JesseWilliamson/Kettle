// The forms a question took in the practice sessions there used to be. The log
// of answers names them (lib/server/memory.ts), and each says what an answer
// proves (cloud/PRACTICE.md).

/** How demanding a question was. */
export type Demand = "recall" | "explain" | "use" | "tell" | "combine" | "solve";
/** Whether it was answered with a keyboard or by touch. */
export type Place = "keys" | "touch";

type Form = {
  /** How often somebody who couldn't do the whole thing gets it right anyway. */
  guess: number;
  /** How often somebody who could gets it wrong anyway. */
  slip: number;
};
const define = <Id extends string>(forms: Record<Id, Form>) => forms;
export const forms = define({
  choose: { guess: 0.5, slip: 0.05 },
  recall: { guess: 0.4, slip: 0.05 },
  order: { guess: 0.4, slip: 0.1 },
  spot: { guess: 0.3, slip: 0.1 },
  next: { guess: 0.3, slip: 0.1 },
  plan: { guess: 0.3, slip: 0.15 },
  explain: { guess: 0.1, slip: 0.15 },
  draw: { guess: 0.1, slip: 0.2 },
  use: { guess: 0.05, slip: 0.2 },
  solve: { guess: 0, slip: 0.4 },
});
export type FormId = keyof typeof forms;
export const formIds = Object.keys(forms) as FormId[];
