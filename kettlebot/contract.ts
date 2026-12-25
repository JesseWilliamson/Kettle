import { factoryIssue, type FactoryIssue } from "../pilot/issue-policy.mjs";

export const FILE_LIMIT = 32 * 1024;
export type Task = {
  version: 1;
  id: string;
  destination: "factory";
  issue: FactoryIssue;
};
type TaskFields = { title: string; acceptance: string; files: string };
export function createTask(fields: TaskFields, id: string): Task {
  const lines = (value: string) => [
    ...new Set(
      value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
  return validateTask({
    version: 1,
    id,
    destination: "factory",
    issue: {
      title: fields.title.trim(),
      acceptance: lines(fields.acceptance),
      files: lines(fields.files),
    },
  });
}
const exact = (value: unknown, keys: string[]) =>
  !!value &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).length === keys.length &&
  keys.every((key) => Object.hasOwn(value, key));

export function validateTask(value: unknown): Task {
  const t = value as Task;
  if (
    !exact(t, ["version", "id", "destination", "issue"]) ||
    t.version !== 1 ||
    t.destination !== "factory" ||
    typeof t.id !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
      t.id,
    ) ||
    !exact(t.issue, ["title", "acceptance", "files"])
  ) {
    throw Error("Not a supported Fillamentbot task.");
  }
  const issue = factoryIssue(t.issue);
  if (
    issue.title.length > 120 ||
    /[\u0000-\u001f]/.test(issue.title) ||
    issue.acceptance.length > 12 ||
    issue.files.length > 12 ||
    issue.acceptance.some(
      (s) => s.length > 1000 || /[\u0000-\u001f]/.test(s),
    ) ||
    issue.files.some((f) => f.length > 240)
  ) {
    throw Error("Keep the task to 12 short criteria and 12 source paths.");
  }
  return { version: 1, id: t.id, destination: "factory", issue };
}

export function readTask(raw: string) {
  if (new TextEncoder().encode(raw).length > FILE_LIMIT)
    throw Error("Task file exceeds 32 KiB.");
  try {
    return validateTask(JSON.parse(raw));
  } catch (error) {
    if (error instanceof SyntaxError)
      throw Error("Task file is not valid JSON.");
    throw error;
  }
}

export function addTask(list: Task[], task: Task): Task[] {
  const old = list.find((t) => t.id === task.id);
  if (old) {
    if (JSON.stringify(old) !== JSON.stringify(task))
      throw Error("This task ID already has different content.");
    return list;
  }
  if (list.length >= 50)
    throw Error("The inbox is full. Remove a task before importing another.");
  return [task, ...list];
}

export function saveJson(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2) + "\n"], {
      type: "application/json",
    }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // Give the download manager a chance to open the blob.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
