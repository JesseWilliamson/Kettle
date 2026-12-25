import { useEffect, useMemo, useState, useRef } from "react";
import { Dialog } from "radix-ui";
import {
  GraduationCap,
  ArrowRight,
  Plus,
  ChevronUp,
  X,
  Undo2,
  Sparkles,
  Trash2,
  BookOpen,
  Layers,
} from "lucide-react";
import {
  cards,
  defaults,
  due,
  rate,
  styles,
  clean,
  type Book,
  type Grade,
  type Rule,
  type Item,
} from "./study";
import { preferences } from "./account";
import { Select } from "./Select";
import { tutor, tutorOptions } from "./StudyTutor";
import "./study.css";

const storage = (key: string) => "kettle-study-1:" + key;
function load(key: string): Book {
  const raw = preferences.getItem(storage(key));
  return raw ? JSON.parse(raw) : { rules: defaults, progress: {} };
}
export function moveStudy(key: string, map: Map<string, string>) {
  const book = load(key);
  const entries = Object.entries(book.progress);
  if (!entries.length) return;
  book.progress = Object.fromEntries(
    entries.map(([id, p]) => {
      const [path, q, d] = JSON.parse(id);
      return [JSON.stringify([map.get(path) || path, q, d]), p];
    }),
  );
  preferences.setItem(storage(key), JSON.stringify(book));
}
type Props = {
  initialTutor: string;
  vault: Record<string, string>;
  scope: string;
  path: string;
  close: () => void;
  openNote: (path: string) => void;
  edit: (path: string, value: string) => void;
};
function interval(ms: number) {
  if (ms < 60000) return "Now";
  if (ms < 3600000) return Math.round(ms / 60000) + " min";
  if (ms < 86400000) return Math.round(ms / 3600000) + " hr";
  return Math.round(ms / 86400000) + " d";
}
const ratings = ["Again", "Hard", "Good", "Easy"];
const hint = [
  "Recall the answer before revealing it.",
  "Explain in your own words and give an example.",
  "Describe your approach, edge cases and time and space complexity.",
  "Translate from memory. Include any accents.",
];
export function StudyRoom({
  initialTutor,
  scope,
  vault,
  path,
  close,
  openNote,
  edit,
}: Props) {
  const [book, set] = useState<Book>(() => load(scope)),
    [page, go] = useState("Review"),
    [filter, choose] = useState("*"),
    [now, time] = useState(Date.now),
    [error, err] = useState(""),
    [undo, remember] = useState<Book>(),
    [thread, pick] = useState(initialTutor);
  const [source, select] = useState(
    /\.md$/i.test(path)
      ? path
      : Object.keys(vault).find((k) => /\.md$/i.test(k)) || "",
  );
  const [q, Q] = useState(""),
    [a, A] = useState(""),
    [draft, draftRules] = useState(book.rules);
  const all = useMemo(() => cards(vault, book.rules), [vault, book.rules]);
  const deck = all.filter((c) => filter === "*" || filter === c.rule.tag);
  const when = (c: Item) => due(book.progress[c.id], c.rule);
  const queue = deck
    .filter((c) => when(c) <= now)
    .sort((a, b) => (when(a) || Infinity) - (when(b) || Infinity));
  const [current, focus] = useState(() =>
      initialTutor === "local"
        ? ""
        : queue.find((c) => c.path === path)?.id || "",
    ),
    card = queue.find((c) => c.id === current) || queue[0];
  useEffect(() => {
    const id = setInterval(() => time(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    focus(card?.id || "");
    document.querySelector(".study-body")?.scrollTo(0, 0);
  }, [card?.id]);
  const reviewed = deck.filter((c) => book.progress[c.id]);
  const sum = (k: "hits" | "attempts") =>
    reviewed.reduce((n, c) => n + book.progress[c.id][k], 0);
  const attempts = sum("attempts");
  const next = reviewed
    .map(when)
    .filter((t) => t > now)
    .sort((a, b) => a - b)[0];
  function save(b: Book) {
    try {
      if (JSON.stringify(load(scope)) !== JSON.stringify(book))
        throw Error(
          "Study changed in another window. Reopen Study to refresh.",
        );
      preferences.setItem(storage(scope), JSON.stringify(b));
      set(b);
      err("");
      time(Date.now());
      return true;
    } catch (e: any) {
      err(e.message);
      return false;
    }
  }
  function change(p: string) {
    err("");
    go(p);
  }
  const opts = tutorOptions();
  function grade(n: Grade) {
    if (!card) return;
    if (
      save({
        ...book,
        progress: {
          ...book.progress,
          [card.id]: rate(book.progress[card.id], card.rule, n),
        },
      })
    ) {
      remember(book);
      // Avoid immediately testing the inverse of the answer just revealed.
      const other = queue.find(
        (c) =>
          c.id !== card.id &&
          !(c.answer === card.question && c.question === card.answer),
      );
      focus(other?.id || "");
    }
  }
  function update(i: number, p: Partial<Rule>) {
    draftRules(draft.map((r, j) => (i === j ? { ...r, ...p } : r)));
  }
  function add() {
    if (!source || !q.trim() || !a.trim())
      return err("Enter a question and an answer.");
    const line = q.trim() + " :: " + a.trim();
    const body = vault[source].trimEnd() + "\n\n" + line + "\n";
    const next = cards({ [source]: body }, book.rules);
    if (
      !next.some((c) => c.question === q.trim() && c.answer === a.trim()) ||
      all.some((c) => c.path === source && c.question === q.trim())
    )
      return err(
        "Use a unique question without the :: separator. Check the source note for unfinished code blocks or study: false.",
      );
    edit(source, body);
    Q("");
    A("");
    choose("*");
    change("Review");
  }
  return (
    <Dialog.Root open onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="study-shade" />
        <Dialog.Content
          className="study-room"
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <div className="study-head">
            <Dialog.Title>
              <GraduationCap /> Study
            </Dialog.Title>
            <button aria-label="Close Study" onClick={close}>
              <X />
            </button>
          </div>
          <nav>
            {["Review", "Cards", "Tag rules"].map((p) => (
              <button
                key={p}
                aria-pressed={p === page}
                onClick={() => change(p)}
              >
                {p}
              </button>
            ))}
            <button className="study-end" onClick={() => change("Add")}>
              <Plus />
              New card
            </button>
          </nav>
          <div className="study-body" key={page}>
            {page === "Add" ? (
              <>
                <h2>New flashcard</h2>
                <p>
                  Save a question and answer directly in a Markdown note. The
                  note’s tags determine the schedule.
                </p>
                {source ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      add();
                    }}
                  >
                    <label>
                      Source note
                      <select
                        value={source}
                        onChange={(e) => select(e.target.value)}
                      >
                        {Object.keys(vault)
                          .filter((p) => /\.md$/i.test(p))
                          .sort()
                          .map((p) => (
                            <option key={p}>{p}</option>
                          ))}
                      </select>
                    </label>
                    <label>
                      Question
                      <input
                        required
                        placeholder="What does O(log n) mean?"
                        value={q}
                        onChange={(e) => Q(e.target.value)}
                      />
                    </label>
                    <label>
                      Answer
                      <input
                        required
                        placeholder="Each step reduces the search space by a constant factor."
                        value={a}
                        onChange={(e) => A(e.target.value)}
                      />
                    </label>
                    <p>
                      Stored as <code>Question :: Answer</code>. For a
                      multi-line answer, use the note’s question and answer
                      properties.
                    </p>
                    <button className="study-primary">Add to note</button>
                  </form>
                ) : (
                  <p>Create a Markdown note first.</p>
                )}
              </>
            ) : page === "Tag rules" ? (
              <>
                <h2>Review by tag</h2>
                <p>
                  Matching notes become cards automatically. The first matching
                  rule wins, including nested tags. A higher FSRS retention
                  target brings reviews closer together.
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const rules = draft.map((r) => ({
                      ...r,
                      tag: clean(r.tag),
                    }));
                    if (
                      rules.some(
                        (r, i) =>
                          i < rules.length - 1 &&
                          !/^[\p{L}\p{M}\d_/-]+$/u.test(r.tag),
                      ) ||
                      new Set(rules.map((r) => r.tag)).size !== rules.length
                    )
                      return err("Enter one unique tag per rule.");
                    if (save({ ...book, rules })) {
                      draftRules(rules);
                      choose("*");
                      remember(undefined);
                      change("Review");
                    }
                  }}
                >
                  {draft.map((r, i) => (
                    <section className="study-rule" key={i}>
                      <div className="study-line">
                        {i === draft.length - 1 ? (
                          <b>Other explicit cards</b>
                        ) : (
                          <>
                            <input
                              aria-label="Tag"
                              placeholder="#tag"
                              value={r.tag}
                              onChange={(e) =>
                                update(i, { tag: e.target.value })
                              }
                            />
                            <button
                              type="button"
                              disabled={!i}
                              aria-label="Move rule up"
                              onClick={() => {
                                let v = draft.slice();
                                v.splice(i - 1, 0, ...v.splice(i, 1));
                                draftRules(v);
                              }}
                            >
                              <ChevronUp />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove rule"
                              onClick={() =>
                                draftRules(draft.filter((_, j) => j !== i))
                              }
                            >
                              <Trash2 />
                            </button>
                          </>
                        )}
                      </div>
                      <div className="study-params">
                        {(
                          [
                            ["target", "Target %", 70, 99],
                            ["max", "Max days", 1, 3650],
                            ["retry", "Retry min", 1, 120],
                          ] as const
                        ).map(([k, l, min, max]) => (
                          <label key={k}>
                            {l}
                            <input
                              type="number"
                              required
                              min={min}
                              max={max}
                              value={r[k] || ""}
                              onChange={(e) =>
                                update(i, { [k]: Number(e.target.value) })
                              }
                            />
                          </label>
                        ))}
                        <label>
                          Review style
                          <Select
                            aria-label="Review style"
                            value={r.style}
                            onValueChange={(style) => update(i, { style })}
                          >
                            {styles.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </Select>
                        </label>
                      </div>
                      {i < draft.length - 1 && (
                        <label className="study-toggle">
                          <input
                            type="checkbox"
                            checked={!r.manual}
                            onChange={(e) =>
                              update(i, { manual: !e.target.checked })
                            }
                          />
                          Use the whole note when it has no explicit cards
                        </label>
                      )}
                    </section>
                  ))}
                  <div className="study-line">
                    <button
                      type="button"
                      onClick={() =>
                        draftRules([
                          ...draft.slice(0, -1),
                          { ...defaults[2], tag: "" },
                          draft[draft.length - 1],
                        ])
                      }
                    >
                      <Plus />
                      Add rule
                    </button>
                    <button className="study-end study-primary">
                      Save rules
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <div className="study-line">
                  <Select
                    aria-label="Study deck"
                    value={filter}
                    onValueChange={choose}
                  >
                    <option value="*">All cards</option>
                    {book.rules.map((r) => (
                      <option key={r.tag} value={r.tag}>
                        {r.tag ? "#" + r.tag : "Other cards"}
                      </option>
                    ))}
                  </Select>
                  {undo && (
                    <button
                      className="study-end"
                      onClick={() => {
                        if (save(undo)) {
                          remember(undefined);
                          focus("");
                        }
                      }}
                    >
                      <Undo2 />
                      Undo rating
                    </button>
                  )}
                </div>
                <div className="study-metrics">
                  <div>
                    <b>{queue.length}</b>Due now
                  </div>
                  <div>
                    <b>{deck.length - reviewed.length}</b>New
                  </div>
                  <div title="Successful repeat attempts divided by all repeat attempts. First attempts are excluded.">
                    <b>
                      {attempts
                        ? Math.round((100 * sum("hits")) / attempts) + "%"
                        : "—"}
                    </b>
                    Recall · {attempts} tries
                  </div>
                </div>
                {page === "Cards" && deck.length ? (
                  deck.map((c) => (
                    <button
                      className="study-row"
                      key={c.id}
                      onClick={() => openNote(c.path)}
                    >
                      <BookOpen />
                      <span>
                        {c.question}
                        <small>{c.path}</small>
                      </span>
                      <small>
                        {!book.progress[c.id] ? "New" : interval(when(c) - now)}
                      </small>
                    </button>
                  ))
                ) : !card ? (
                  <div className="study-empty">
                    <Layers />
                    <h2>{next ? "All caught up" : "No cards in this deck"}</h2>
                    <p>
                      {next
                        ? "Next review in " + interval(next - now) + "."
                        : "Tag a note #leetcode or #vocab, or add a line like this to any note."}
                    </p>
                    {!next && <code>Hà Nội :: Hanoi</code>}
                    <button
                      className="study-primary"
                      onClick={() => change("Add")}
                    >
                      <Plus />
                      New card
                    </button>
                  </div>
                ) : (
                  <Review
                    key={JSON.stringify([card.id, card.answer, card.rule])}
                    {...{ card, vault, grade, thread, pick, opts, openNote }}
                    progress={book.progress[card.id]}
                  />
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Review({
  card,
  vault,
  grade,
  progress,
  thread,
  pick,
  opts,
  openNote,
}: {
  card: Item;
  vault: Props["vault"];
  grade: (n: Grade) => void;
  progress: Book["progress"][string];
  thread: string;
  pick: (v: string) => void;
  opts: ReturnType<typeof tutorOptions>;
  openNote: Props["openNote"];
}) {
  const [question, ask] = useState(card.question),
    [reply, answer] = useState(""),
    [shown, reveal] = useState(false),
    [busy, wait] = useState(false),
    [error, err] = useState(""),
    [feedback, result] = useState<Awaited<ReturnType<typeof tutor>>>();
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const rule = card.rule;
  async function run(check: boolean) {
    const c = new AbortController();
    ctrl.current = c;
    wait(true);
    err("");
    try {
      const res = await tutor({
        vault,
        path: card.path,
        question,
        answer: card.answer,
        response: check ? reply : undefined,
        style: rule.style,
        signal: c.signal,
        threadId: thread,
      });
      if (c.signal.aborted) return;
      if (check) {
        result(res);
        reveal(true);
      } else {
        ask(res.question);
        answer("");
      }
    } catch (e: any) {
      if (!c.signal.aborted) err(e.message);
    } finally {
      if (!c.signal.aborted) wait(false);
    }
  }
  return (
    <>
      <section className="study-sheet">
        <div className="study-line">
          <small>{rule.tag ? "#" + rule.tag : rule.style}</small>
          <small className="study-end">{rule.target}% target</small>
        </div>
        <h2>{question}</h2>
        <p>{hint[styles.indexOf(rule.style)]}</p>
        {!shown ? (
          <textarea
            aria-label="Your answer"
            placeholder="Type your answer…"
            value={reply}
            disabled={busy}
            onChange={(e) => answer(e.target.value)}
          />
        ) : (
          <>
            {reply && (
              <>
                <small>Your answer</small>
                <pre>{reply}</pre>
              </>
            )}
            {feedback && (
              <p className="study-feedback">
                {feedback.feedback}{" "}
                <b>Suggested · {ratings[feedback.rating - 1]}</b>
              </p>
            )}
            <small>Reference</small>
            <pre>{card.answer}</pre>
            <button onClick={() => openNote(card.path)}>
              <BookOpen />
              {card.path}
            </button>
          </>
        )}
      </section>
      {shown ? (
        <>
          <p>Choose Again for a miss, Hard for effortful recall.</p>
          <div className="study-grade">
            {ratings.map((label, i) => {
              const n = (i + 1) as Grade;
              return (
                <button
                  key={label}
                  data-pick={feedback?.rating === n}
                  onClick={() => grade(n)}
                >
                  {label}
                  <small>
                    {interval(+rate(progress, rule, n).card.due - Date.now())}
                  </small>
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="study-line study-actions">
            {opts.length > 0 && (
              <Select
                aria-label="Review tutor"
                value={thread}
                onValueChange={pick}
              >
                <option value="local">On device</option>
                {opts.map((o) => (
                  <option key={o.threadId} value={o.threadId}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
            {busy ? (
              <button
                onClick={() => {
                  ctrl.current?.abort();
                  wait(false);
                }}
              >
                Cancel
              </button>
            ) : (
              <>
                {thread !== "local" && (
                  <button onClick={() => run(false)} disabled={!!reply}>
                    <Sparkles />
                    Quiz me
                  </button>
                )}
                <button disabled={!reply.trim()} onClick={() => run(true)}>
                  {thread === "local" ? "Check wording" : "Evaluate"}
                </button>
                <button
                  className="study-primary study-end"
                  onClick={() => reveal(true)}
                >
                  Reveal
                  <ArrowRight />
                </button>
              </>
            )}
          </div>
          <p>
            {busy
              ? "Checking with your tutor…"
              : thread !== "local"
                ? "Claude receives the question, reference and any answer you submit. For automatic cards, the reference is the note body."
                : opts.length
                  ? "On-device checks compare wording. Select a Claude chat for AI feedback."
                  : "On-device checks compare wording. Open AI chat on your synced notes for Claude feedback."}
          </p>
          {error && <p role="alert">{error}</p>}
        </>
      )}
    </>
  );
}
