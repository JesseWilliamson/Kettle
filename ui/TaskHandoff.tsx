import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight } from "lucide-react";
import { Button } from "./button";
import { createTask, saveJson } from "../kettlebot/contract";
import "./handoff.css";

export function TaskHandoff() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        title="Export task to Fillamentbot"
        aria-label="Export task to Fillamentbot"
        onClick={() => {
          setError("");
          dialog.current?.showModal();
        }}
      >
        <ArrowUpRight />
      </Button>
      {createPortal(
        <dialog
          ref={dialog}
          className="kettle-handoff"
          aria-label="Export task to Fillamentbot"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = new FormData(form);
              try {
                const task = createTask(
                  {
                    title: String(data.get("title")),
                    acceptance: String(data.get("acceptance")),
                    files: String(data.get("files")),
                  },
                  crypto.randomUUID(),
                );
                saveJson("fillamentbot-task-" + task.id + ".json", task);
                form.reset();
                dialog.current?.close();
              } catch (error) {
                setError(
                  error instanceof Error
                    ? error.message
                    : "Task could not be exported.",
                );
              }
            }}
          >
            <h2>Send work to Fillamentbot</h2>
            <p>
              Create a Factory task. Only what you type here goes into the JSON
              file. No notes, chat history or attached files are included.
            </p>
            <label>
              Task title
              <input name="title" required maxLength={120} />
            </label>
            <label>
              What should pass?
              <textarea
                name="acceptance"
                required
                maxLength={12012}
                rows={4}
                placeholder="One acceptance criterion per line"
              />
            </label>
            <label>
              Repository files
              <textarea
                name="files"
                required
                maxLength={2892}
                rows={3}
                placeholder={"One source path per line, e.g. ui/Chat.tsx"}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <div className="handoff-actions">
              <Button
                variant="ghost"
                type="button"
                onClick={() => dialog.current?.close()}
              >
                Cancel
              </Button>
              <Button type="submit">Download task JSON</Button>
            </div>
          </form>
        </dialog>,
        document.body,
      )}
    </>
  );
}
