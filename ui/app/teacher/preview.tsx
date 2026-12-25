// Development preview: every state of the question card, under a Claude
// message on the app's own styles, plus the composer's action row with the
// mic. Used by teacher-ui-test.mjs.
import { useLayoutEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUp, AtSign, Moon, Sun } from "lucide-react";
import "@fontsource-variable/inter/index.css";
import "katex/dist/katex.min.css";
import "../app.css";
import "../chat.css";
import "./preview.css";
import { QuestionCard } from "./QuestionCard";
import { Dictate } from "./MicButton";
import { appendText } from "./dictation";
import type { Answer, Question } from "./types";

declare global {
  interface Window {
    __answers: Answer[];
    __messages: string[];
  }
}
window.__answers = [];
window.__messages = [];

const pendulum: Question = {
  id: "q-choice",
  kind: "choice",
  question: "A pendulum swings with period $T$. If you make its string **four times** as long, what happens to the period?",
  options: ["It stays the same", "It doubles", "It becomes four times as long", "It halves"],
  confidence: true,
};

const heavier: Question = {
  id: "q-open",
  kind: "open",
  question: "Before I explain: why do you think a heavier bob *doesn't* make the pendulum swing faster?",
  placeholder: "Your prediction, in your own words",
  confidence: true,
};

const limit: Question = {
  id: "q-math",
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

// Only on request: model-written HTML must stay text.
const hostile: Question = {
  id: "q-xss",
  kind: "choice",
  question:
    'Is this safe? <img src=x onerror="window.__xss=1"> <script>window.__xss=2</script> [click](javascript:window.__xss=3) [docs](https://example.com)',
  options: ['<b onclick="window.__xss=4">bold?</b>', "**really** bold"],
  confidence: false,
};

type Scenario = { name: string; label: string; prose?: string; card: () => ReactNode };
const scenarios: Scenario[] = [
  {
    name: "choice",
    label: "Multiple choice",
    prose: "Good question. Before I show you the formula, let's check your intuition.",
    card: () => <Interactive question={pendulum} />,
  },
  {
    name: "open",
    label: "Open question",
    prose: "Here's a prediction to make first.",
    card: () => <Interactive question={heavier} />,
  },
  {
    name: "answered",
    label: "Answered, with dictated thinking",
    card: () => (
      <QuestionCard
        question={{ ...pendulum, id: "q-done" }}
        answered={{
          questionId: "q-done",
          choice: 1,
          confidence: 70,
          thinking:
            "um so the period goes with the square root of the length I think, because T equals two pi root L over g, so if L is four times bigger then root four is two, so it doubles. Although I'm not totally sure whether gravity changes anything here, uh, it shouldn't, it's the same planet, so yeah it just doubles.",
          dictated: true,
        }}
        onSubmit={() => {}}
      />
    ),
  },
  {
    name: "answered-open",
    label: "Answered open question",
    card: () => (
      <QuestionCard
        question={{ ...heavier, id: "q-open-done" }}
        answered={{
          questionId: "q-open-done",
          text: "Gravity pulls harder on a heavier bob, but it also takes more force to get it moving. The two cancel out exactly, so it swings the same way.",
          confidence: 60,
        }}
        onSubmit={() => {}}
      />
    ),
  },
  {
    name: "unknown",
    label: "Answered “I don't know”",
    card: () => (
      <QuestionCard
        question={{ ...pendulum, id: "q-unknown" }}
        answered={{ questionId: "q-unknown", choice: "unknown", thinking: "I haven't seen the formula for the period yet." }}
        onSubmit={() => {}}
      />
    ),
  },
  {
    name: "skipped",
    label: "Skipped",
    card: () => <QuestionCard question={{ ...pendulum, id: "q-skipped" }} skipped onSubmit={() => {}} />,
  },
  {
    name: "disabled",
    label: "Disabled while Claude replies",
    card: () => <QuestionCard question={{ ...pendulum, id: "q-disabled" }} disabled onSubmit={() => {}} />,
  },
  {
    name: "math",
    label: "Long question with math",
    prose: "Let's test the idea on a limit that trips a lot of people up.",
    card: () => <Interactive question={limit} />,
  },
];

function Interactive({ question }: { question: Question }) {
  const [answer, setAnswer] = useState<Answer>();
  return (
    <>
      <QuestionCard
        question={question}
        answered={answer}
        onSubmit={(a) => {
          window.__answers.push(a);
          setAnswer(a);
        }}
      />
      {answer && (
        <div className="pv-after">
          <pre className="pv-log" data-testid="payload">
            {JSON.stringify(answer, null, 2)}
          </pre>
          <button type="button" className="fa-btn fa-btn-small" onClick={() => setAnswer(undefined)}>
            Reopen
          </button>
        </div>
      )}
    </>
  );
}

// The app's composer markup (ui/app/Composer.tsx) with <Dictate> in its
// `extra` slot, as the chat view would mount it.
function Composer() {
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState<string[]>([]);
  const send = () => {
    if (!draft.trim()) return;
    window.__messages.push(draft.trim());
    setSent((s) => [...s, draft.trim()]);
    setDraft("");
  };
  return (
    <>
      {sent.map((m, i) => (
        <div key={i} className="fa-msg fa-msg-user">
          <div className="fa-bubble">{m}</div>
        </div>
      ))}
      <form
        className="fa-composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <label className="fa-sr" htmlFor="pv-box">
          Message Claude
        </label>
        <textarea
          id="pv-box"
          rows={1}
          value={draft}
          placeholder="Answer the question above, or type to skip it"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="fa-composer-row">
          <button type="button" className="fa-composer-tool" aria-label="Attach propositions">
            <AtSign />
            <span>Attach</span>
          </button>
          <i className="fa-grow" />
          <Dictate onText={(phrase) => setDraft((d) => appendText(d, phrase))} />
          <button type="submit" className="fa-send" disabled={!draft.trim()} aria-label="Send message">
            <ArrowUp />
          </button>
        </div>
      </form>
    </>
  );
}

function Preview() {
  const params = new URLSearchParams(location.search);
  const only = params.get("scenario");
  const [light, setLight] = useState(params.get("theme") === "light");
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
    document.documentElement.style.colorScheme = light ? "light" : "dark";
  }, [light]);
  const shown: Scenario[] =
    only === "xss"
      ? [{ name: "xss", label: "Hostile Markdown", card: () => <Interactive question={hostile} /> }]
      : scenarios.filter((s) => !only || s.name === only);
  return (
    <main className="pv-page" data-only={only || undefined}>
      {!only && (
        <header className="pv-top">
          <h1>Question card</h1>
          <button type="button" className="fa-btn fa-btn-small" onClick={() => setLight(!light)}>
            {light ? <Moon aria-hidden="true" /> : <Sun aria-hidden="true" />}
            {light ? "Dark theme" : "Light theme"}
          </button>
        </header>
      )}
      <div className="fa-thread">
        {shown.map((s) => (
          <section key={s.name} className="pv-scenario" data-scenario={s.name} aria-label={s.label}>
            {!only && <h2>{s.label}</h2>}
            <article className="fa-msg fa-msg-assistant" aria-label="Claude">
              <div className="fa-msg-head">
                <span className="fa-avatar pv-avatar" aria-hidden="true" />
                <span>Claude</span>
              </div>
              {s.prose && (
                <div className="fa-md">
                  <p>{s.prose}</p>
                </div>
              )}
              {s.card()}
            </article>
          </section>
        ))}
        {(!only || only === "composer") && (
          <section className="pv-scenario" data-scenario="composer" aria-label="Composer with mic">
            {!only && <h2>Composer with mic</h2>}
            <Composer />
          </section>
        )}
      </div>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
