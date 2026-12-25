// Questions from the teacher, and a chat that has just asked one.
import { iso, seed, server } from "./account";
import type { Opened, OpenOptions } from "./app";

export const pendulum = {
  id: "q_Pendulum0001",
  kind: "choice",
  question: "A pendulum swings with period $T$. If you make its string **four times** as long, what happens to the period?",
  options: ["It stays the same", "It doubles", "It becomes four times as long", "It halves"],
  confidence: true,
};
export const heavier = {
  id: "q_HeavierBob01",
  kind: "open",
  question: "Before I explain: why do you think a heavier bob *doesn't* make the pendulum swing faster?",
  placeholder: "Your prediction, in your own words",
  confidence: true,
};
export const limit = {
  id: "q_LimitMaths01",
  kind: "choice",
  question: String.raw`Let $f(x) = \dfrac{x^2 - 4}{x - 2}$ for $x \neq 2$. A student writes

$$\lim_{x \to 2} f(x) = \frac{\lim_{x \to 2}(x^2 - 4)}{\lim_{x \to 2}(x - 2)} = \frac{0}{0},$$

and concludes that the limit doesn't exist. Which statement is right, and where does the argument go wrong? Recall that $\sqrt{x^2} = |x|$ and that $f$ is only defined on $\mathbb{R} \setminus \{2\}$.`,
  options: [
    String.raw`The limit is $4$: factor $x^2 - 4 = (x - 2)(x + 2)$ and cancel, which is allowed because $x \neq 2$ near the limit`,
    String.raw`The limit doesn't exist, because $\frac{0}{0}$ is undefined`,
    String.raw`The limit is $0$, because the numerator tends to $0$ first`,
    String.raw`The limit is $\infty$, because $\sqrt{(x - 2)^2} \to 0$ in the denominator`,
  ],
  confidence: true,
};
/** Model-written HTML must stay text. */
export const hostile = {
  id: "q_Hostile00001",
  kind: "choice",
  question:
    'Is this safe? <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> [click](javascript:window.__xss=3) [docs](https://example.com)',
  options: ['<b onclick="window.__xss=4">bold?</b>', "**really** bold"],
  confidence: false,
};
export const ramblingAnswer = {
  choice: 1,
  confidence: 70,
  thinking:
    "um so the period goes with the square root of the length I think, because T equals two pi root L over g, so if L is four times bigger then root four is two, so it doubles. Although I'm not totally sure whether gravity changes anything here, uh, it shouldn't, it's the same planet, so yeah it just doubles.",
  dictated: true,
};
export const openAnswer = {
  text: "Gravity pulls harder on a heavier bob, but it also takes more force to get it moving. The two cancel out exactly, so it swings the same way.",
  confidence: 60,
};
export const unknownAnswer = {
  choice: "unknown",
  thinking: "I haven't seen the formula for the period yet.",
};

/** Opens a chat that ends with `question`, or continues with an `answer` or a `typed` reply to it. */
export async function ask(
  open: (o?: OpenOptions) => Promise<Opened>,
  question: any,
  { answer, typed, ...options }: OpenOptions & { answer?: any; typed?: string } = {},
) {
  const db = options.db ?? seed();
  const at = iso(server.now() - 60_000);
  const messages: any[] = [
    { id: "m_ask1", role: "user", text: "Teach me about pendulums", at },
    {
      id: "m_ask2",
      role: "assistant",
      text: "Before I show you the formula, let’s check your intuition.",
      at,
      usd: 0.01,
      question,
    },
  ];
  if (answer)
    messages.push({
      id: "m_ask3",
      role: "user",
      text: "",
      at,
      answer: { questionId: question.id, ...answer },
    });
  if (typed) messages.push({ id: "m_ask3", role: "user", text: typed, at });
  if (answer || typed)
    messages.push({
      id: "m_ask4",
      role: "assistant",
      text: "Let’s take that further.",
      at,
      usd: 0.01,
    });
  db.chats.push({
    id: "c_Pendulum0001",
    title: "Pendulums",
    createdAt: at,
    updatedAt: at,
    messages,
  });
  const opened = await open({ ...options, db, at: "/c/c_Pendulum0001" });
  const { page } = opened;
  const form = page.getByRole("form", { name: "Question" });
  await page.getByText("Before I show you the formula").waitFor();
  return {
    ...opened,
    /** The question while it's open. */
    form,
    /** The question once it's answered, or replied to in the chat. */
    summary: page.getByRole("region", { name: "Question", exact: true }),
    radio: (name: string) => page.getByRole("radio", { name, exact: true }),
    submit: page.getByRole("button", { name: "Submit answer" }),
    slider: page.getByRole("slider", { name: "How sure are you?" }),
    thinking: page.getByRole("textbox", { name: "Your thinking" }),
    /** The answers the page has sent. */
    answers: () => db.turns.filter((t: any) => t.answer).map((t: any) => t.answer),
  };
}

/** What a sighted user reads: the text without parts for screen readers only. */
export const seen = (locator: any) =>
  locator.evaluate((el: HTMLElement) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll(".qc-sr, .fa-sr, .sr-only").forEach((n) => n.remove());
    el.after(copy);
    const text = copy.innerText;
    copy.remove();
    return text;
  });
