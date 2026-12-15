import { createRoot } from "react-dom/client";
import { useState, type ChangeEvent } from "react";
import {
  addTask,
  FILE_LIMIT,
  readTask,
  saveJson,
  validateTask,
  type Task,
} from "./contract";
import "./style.css";

const storageKey = "kettlebot:inbox:v1";
function restore(): Task[] {
  const raw = localStorage.getItem(storageKey);
  if (!raw) return [];
  const list: unknown = JSON.parse(raw);
  if (!Array.isArray(list) || list.length > 50) throw Error();
  return list
    .reduce<Task[]>((items, t) => addTask(items, validateTask(t)), [])
    .reverse();
}

function App() {
  const [initial] = useState(() => {
    try {
      return { items: restore(), problem: "" };
    } catch {
      return {
        items: [] as Task[],
        problem:
          "This browser could not read the local inbox. Imported tasks won’t overwrite it.",
      };
    }
  });
  const [items, setItems] = useState(initial.items);
  const [active, select] = useState(items[0]?.id);
  const [confirmed, confirm] = useState<string>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState(initial.problem);
  const task = items.find((t) => t.id === active);
  function save(next: Task[]) {
    if (initial.problem) throw Error(initial.problem);
    const onDisk = restore();
    if (JSON.stringify(onDisk) !== JSON.stringify(items))
      throw Error("The inbox changed in another tab. Reload before saving.");
    localStorage.setItem(storageKey, JSON.stringify(next));
    setItems(next);
  }
  async function importTask(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    setStatus("");
    setError("");
    try {
      if (file.size > FILE_LIMIT) throw Error("Task file exceeds 32 KiB.");
      const task = readTask(await file.text());
      const next = addTask(items, task);
      save(next);
      select(task.id);
      confirm(undefined);
      setStatus(
        next === items
          ? "Task already in the inbox."
          : "Task added for review.",
      );
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not import the task.",
      );
    }
  }

  return (
    <main>
      <header>
        <div className="avatar" aria-hidden="true">
          <i />
          <i />
        </div>
        <div>
          <p className="eyebrow">LOCAL WORKSPACE</p>
          <h1>Kettlebot</h1>
        </div>
        <span className="pill">Preview</span>
      </header>
      <p className="lead">
        Review tasks from Kettle Notes before handing them to Factory.
      </p>
      <label className="upload">
        Import task JSON
        <input
          aria-label="Import task JSON"
          type="file"
          accept=".json,application/json"
          onChange={importTask}
          disabled={!!initial.problem}
        />
      </label>
      <p className="privacy">
        Stored in this browser. Nothing is sent or run automatically.
      </p>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <div className="work">
        <nav aria-label="Task inbox">
          <h2>
            Inbox <span>{items.length}</span>
          </h2>
          {items.length ? (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={task?.id === item.id}
                onClick={() => {
                  select(item.id);
                  confirm(undefined);
                  setStatus("");
                  setError("");
                }}
              >
                {item.issue.title}
              </button>
            ))
          ) : (
            <p>
              In Kettle Notes, open AI chat and choose{" "}
              <strong>Export task to Kettlebot</strong>. Import that file here.
            </p>
          )}
        </nav>
        {task && (
          <article>
            <p className="eyebrow">FACTORY HANDOFF</p>
            <h2>{task.issue.title}</h2>
            <h3>Acceptance criteria</h3>
            <ul>
              {task.issue.acceptance.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <h3>Allowed source files</h3>
            <ul>
              {task.issue.files.map((line, i) => (
                <li key={i}>
                  <code>{line}</code>
                </li>
              ))}
            </ul>
            <label className="approve">
              <input
                type="checkbox"
                checked={confirmed === task.id}
                onChange={(e) =>
                  confirm(e.target.checked ? task.id : undefined)
                }
              />
              I reviewed this task and its allowed files.
            </label>
            <div className="actions">
              <button
                type="button"
                disabled={confirmed !== task.id}
                onClick={() => {
                  saveJson("factory-issue-" + task.id + ".json", task.issue);
                  confirm(undefined);
                  setStatus("Factory issue downloaded. No job was started.");
                }}
              >
                Download Factory issue
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  try {
                    const next = items.filter((item) => item.id !== task.id);
                    save(next);
                    select(next[0]?.id);
                    confirm(undefined);
                    setError("");
                    setStatus("Task removed.");
                  } catch (error) {
                    setError(
                      error instanceof Error
                        ? error.message
                        : "Could not remove the task.",
                    );
                  }
                }}
              >
                Remove from inbox
              </button>
            </div>
          </article>
        )}
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
