// Practice without a model, for looking at the page in local dev: a sample
// question for each form, and a judge who goes by a word in the answer. "half",
// "wrong" and "fault" come out as that, "fail" is a model that doesn't answer,
// anything else is right.
import { forms, isForm, type FormId } from "@/lib/practice/forms";

type Sample = { question: string; options?: string[]; correct?: number; steps?: string[]; code?: string; hint?: string; figure?: object };
const samples: Record<FormId, Sample> = {
  choose: {
    question: "A sum over all pairs in a sorted list takes $O(n^2)$. You are asked for one pair with a given sum. Which idea brings it down to $O(n)$, and needs no extra memory?",
    options: ["One index from each end, moving the one that can't be part of an answer", "A binary search for the partner of every element", "A hash map of the values seen so far", "Splitting the list in halves and solving each on its own"],
    correct: 0,
  },
  recall: { question: "What has to be true of a function on $[a, b]$ for the mean value theorem to hold?", hint: "Both conditions" },
  order: {
    question: "A fragment shader draws a soft circle. Put its steps in order.",
    steps: ["Move the origin to the middle of the picture and correct for its width", "Take the length of the position", "Turn that distance into an edge with `smoothstep`", "Mix the two colours by the result"],
  },
  spot: { question: "This should return the index of the first element that isn't smaller than `x`. What goes wrong, and for which input?\n\n```python\nlo, hi = 0, len(a) - 1\nwhile lo < hi:\n    mid = (lo + hi) // 2\n    if a[mid] < x: lo = mid + 1\n    else: hi = mid\nreturn lo\n```" },
  next: { question: "Euclid multiplies the primes on a finite list and adds one: $N = p_1 p_2 \\cdots p_n + 1$. What is the next line of the argument?", hint: "One sentence" },
  plan: { question: "Given a string, find the length of the longest stretch without a repeated letter. Which technique, why does it fit, and what has to stay true at every step?" },
  explain: { question: "Why does a poster with four sizes of type look calmer when the sizes follow one ratio than when each was chosen by eye?" },
  draw: { question: "Draw the graph of $f(x) = x^2 e^{-x}$ for $x \\ge 0$, and mark where it is steepest." },
  use: { question: "A tank fills at $r(t) = 6 - 2t$ litres a minute. After how long is it fullest, and why is that not when the rate is highest?", hint: "The time, and why" },
  solve: {
    question: "Given a list of integers and a number `target`, return the positions of two elements that add up to it. There is exactly one such pair, and the list has up to $10^5$ elements.\n\n```\nnums = [2, 7, 11, 15], target = 9  →  [0, 1]\n```\n\nWrite the whole function, and make it run in $O(n)$.",
    code: "python",
  },
};
const figure = { mermaid: "flowchart LR\n  a[Read a letter] --> b{Seen in the window?}\n  b -- yes --> c[Move the left end]\n  b -- no --> d[Widen the window]", alt: "A letter is read; if it was seen in the window the left end moves, or else the window widens." };

/** The practice tool's input, when this is a request of practice. */
export function practiceDemo({ tools, messages }: { tools?: { name?: string }[]; messages: any[] }) {
  if (!tools?.some((t) => t.name === "practice")) return;
  const text: string = messages[0].content.at(-1).text;
  const [judging = "", asking = ""] = text.includes("# Judge") ? text.split(/^# Next question$/m) : ["", text];
  const said = /<their_(?:answer|thinking)>([\s\S]*?)<\/their_/.exec(judging)?.[1] ?? "";
  if (/\bfail\b/i.test(said)) throw Object.assign(Error("overloaded"), { status: 529 });
  const compared = /The app has compared it: (\w+)/.exec(judging)?.[1] ?? (/They said that they don't know/.test(judging) ? "wrong" : undefined);
  const result = !judging ? "none" : /\bfault\b/i.test(said) ? "void" : (compared ?? (/\bhalf\b/i.test(said) ? "half" : /\bwrong\b/i.test(said) ? "wrong" : "right"));
  const shown = { right: "yes", half: "partly", wrong: "no" }[result] ?? "unclear";
  const ref = result === "wrong" && /^n2 /m.test(asking) ? "n2" : "n1";
  const wanted = new RegExp(`^${ref} [\\s\\S]*?^Forms open: ([\\w, ]+)`, "m").exec(asking)?.[1]?.split(", ").filter(isForm);
  // Another form each time, so that all of them come by.
  const form = wanted?.[(judging.length + messages.length) % wanted.length];
  const sample = form && samples[form];
  return {
    result,
    pieces: judging ? [{ id: "t1", shown }] : [],
    feedback: {
      none: "",
      void: "The question left open whether the list may hold the same number twice, and the answer depends on that.",
      right: "The pair that is too small can only grow by moving the left index, so no pair is ever skipped. That argument needs the list to be sorted.",
      half: "The idea is right: one index from each end, and $a_i + a_j$ says which of them to move.\n\nWhat is missing is why nothing is skipped. If $a_i + a_j$ is too small, then $a_i$ is too small with **every** partner that is left, because $a_j$ is the largest of them.",
      wrong: "A hash map finds the pair in $O(n)$ as well, but it holds up to $n$ values, and the question rules that out.\n\nIn a sorted list the order does its work. Take one index from each end. If the sum is too small, the left number is too small with every partner still in play, so move on from it:\n\n```\n1  3  4  8   target 11\n^        ^   1 + 8 = 9, too small\n   ^     ^   3 + 8 = 11\n```",
    }[result],
    ...(form && sample
      ? { next: { about: ref, form, key: "A sample from local dev.", tests: [ref], ...sample, ...(form === "plan" ? { figure } : {}), ...(forms[form].box !== "text" ? { hint: undefined } : {}) } }
      : {}),
  };
}
