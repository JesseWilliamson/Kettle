// The question on the home page and the replies to it. They were written
// beforehand: the page asks nothing of the server, and says so.
import { create } from "zustand";
import type { Answer, Question } from "@/lib/schema/chat";

/** What the visitor answered. The day's ring further down counts it. */
export const useLesson = create<{ answer?: Answer }>()(() => ({}));

export const question = {
  id: "q_home00000002",
  kind: "choice",
  question: "$F$ is differentiable on $[a,b]$, and $F'$ is bounded.\n\nIs $\\int_a^b F'(x)\\,dx = F(b)-F(a)$, as a Riemann integral?",
  options: ["Yes, that is the fundamental theorem", "Only if $F'$ is continuous", "Only if $F'$ is Riemann integrable"],
  confidence: true,
} satisfies Question;
const RIGHT = 2;

/** What a teacher would say, by the rules in lib/server/teacher.ts: first whether it is right. */
export function reply({ choice, confidence = 0 }: Answer): string[] {
  const sure = confidence >= 70;
  if (choice === "unknown")
    return [
      "Then start with what you do know. Cut $[a,b]$ into pieces and write $F(b)-F(a)$ as the sum of the changes over them.",
      "What does the mean value theorem say about one piece? And what would you then need, for those sums to settle on a number?",
    ];
  if (choice === RIGHT)
    return sure
      ? ["Yes. And it can fail: Volterra built an $F$ with a bounded derivative that has no Riemann integral.", "So, a harder one. Would the Lebesgue integral save the statement?"]
      : [
          `Yes, and you were only ${confidence} % sure, so here is why you can trust it. On each piece of a partition, the mean value theorem gives $F(x_i)-F(x_{i-1})=F'(c_i)(x_i-x_{i-1})$.`,
          "Add them up: $F(b)-F(a)$ is a Riemann sum of $F'$, however fine the partition. If $F'$ is integrable, those sums can only go to its integral.",
        ];
  if (choice === 1)
    return [
      `Not quite${sure ? `, and you were ${confidence} % sure` : ""}. Continuity is enough, but it isn’t needed. Take $F(x)=x^2\\sin(1/x)$ with $F(0)=0$, on $[0,1]$. Its derivative jumps about near $0$, and the formula still holds.`,
      "Go through the proof and look for the place where you use continuity. What do you use there?",
    ];
  return [
    `Not quite${sure ? `, and you were ${confidence} % sure, so this one is worth taking apart` : `. You were ${confidence} % sure, and right to have doubts`}. The theorem has a second hypothesis: $F'$ has to be integrable. Being a bounded derivative doesn’t make it so. Volterra found one that isn’t, in 1881.`,
    "Where does the proof use it? Cut $[a,b]$ into pieces, and use the mean value theorem on each.",
  ];
}
