import { preferences as scopedStorage } from "./account";
import { webChat } from "./ui/chatMode";
import { Switch } from "radix-ui";
import { useState, useLayoutEffect } from "react";
const modules = [
  [
    "AI chat",
    /AI chat/i,
    webChat
      ? "Use ChatGPT with your OpenAI account."
      : "Ask about an attached note or connect your own local model.",
  ],
  [
    "Audio recorder",
    /audio recording/i,
    "Record audio into your folder vault.",
  ],
  ["Bases", /new base/i, "Create table, card and list views of vault files."],
  ["Bookmarks", /bookmark/i, "Keep notes and search queries in the sidebar."],
  ["Canvas", /new canvas/i, "Create connected cards on an infinite board."],
  ["Daily notes", /daily note/i, "Open dated notes with an optional template."],
  [
    "Footnotes",
    /footnotes/i,
    "Browse footnote definitions in the current note.",
  ],
  [
    "Graph view",
    /graph/i,
    "Explore links in the whole vault or a local neighbourhood.",
  ],
  [
    "Note composer",
    /extract selection/i,
    "Extract selected text into a linked note.",
  ],
  ["Outline", /outline/i, "Navigate the headings of the current note."],
  [
    "Properties",
    /properties/i,
    "Inspect metadata on notes and across the vault.",
  ],
  ["Random note", /random note/i, "Open a randomly selected Markdown note."],
  ["Slides", /presentation/i, "Present notes as a sequence of slides."],
  ["Tags", /^tags$/i, "Browse tags in the right sidebar."],
  ["Templates", /insert template/i, "Insert reusable text at the cursor."],
  [
    "Unique note creator",
    /unique note/i,
    "Create notes with timestamped names.",
  ],
  [
    "Web viewer",
    /web viewer/i,
    "Open web pages in an isolated desktop window.",
  ],
  [
    "Word count",
    /word count/i,
    "Display word and character counts below your note.",
  ],
  ["Workspaces", /workspace/i, "Save and restore pane configurations."],
] as const;
export function useCore(
  key: string,
  desktop: boolean,
  changed: (label: string, on: boolean) => void,
) {
  const [hidden, Hide] = useState<string[]>([]),
    [query, Query] = useState("");
  const storage = "slate:modules:" + key;
  useLayoutEffect(() => {
    try {
      const data = JSON.parse(scopedStorage.getItem(storage) || "[]");
      Hide(Array.isArray(data) ? data : []);
    } catch {
      Hide([]);
    }
  }, [key]);
  const enabled = (name: string) =>
    !hidden.length ||
    !modules.some(([label, re]) => hidden.includes(label) && re.test(name));
  const panel = (
    <>
      <input
        aria-label="Find core plugins"
        placeholder="Search core plugins…"
        value={query}
        onChange={(e) => Query(e.target.value)}
      />
      <p>
        These switches control the tools and commands in this vault. Existing
        files remain accessible.
      </p>
      {modules
        .filter(
          ([n]) =>
            n.toLowerCase().includes(query.toLowerCase()) &&
            (desktop || n !== "Web viewer"),
        )
        .map(([label, , desc]) => (
          <label className="plugin-item" key={label}>
            <div>
              {label}
              <small>{desc}</small>
            </div>
            <Switch.Root
              className="switch"
              aria-label={label}
              checked={!hidden.includes(label)}
              onCheckedChange={(on) => {
                const next = on
                  ? hidden.filter((x) => x !== label)
                  : [...hidden, label];
                try {
                  scopedStorage.setItem(storage, JSON.stringify(next));
                } catch {}
                Hide(next);
                changed(label, on);
              }}
            >
              <Switch.Thumb />
            </Switch.Root>
          </label>
        ))}
    </>
  );
  return { panel, enabled, hidden };
}
