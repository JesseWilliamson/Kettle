// The groups of the graph as this page has them: those the server sent with the
// graph, with what was changed here since. A change shows at once and is sent
// when typing pauses; a removal waits, so that it can be undone.
import { create } from "zustand";
import { dismiss, toast } from "@/components/toaster";
import { api, failure, type Topic, type TopicEdit } from "./api";
import { plural } from "./format";
import { atWork, type Job } from "./schema/graph";
import { isFilter, nextColour, sameName } from "./schema/groups";
import { getApp, setApp, startedJob, useApp } from "./store";

type State = {
  /** What was changed or added here and the server doesn't have yet. */
  edits: Record<string, TopicEdit>;
  /** Removed, and not sent yet. */
  hidden: string[];
  /** The request for groups is on its way. */
  asking: boolean;
};
export const useGroups = create<State>(() => ({ edits: {}, hidden: [], asking: false }));
const { getState: get, setState: set } = useGroups;

/** The groups as they are on the screen. Under a new name nobody knows yet who belongs to it. */
export function groupsNow(stored: Topic[] = [], { edits, hidden }: Pick<State, "edits" | "hidden">): Topic[] {
  const fresh = (edit: TopicEdit): Topic => ({ ...edit, members: [], sorted: isFilter(edit.name), near: {} });
  const known = new Set(stored.map((g) => g.id));
  return [
    ...stored.map((g) => (!edits[g.id] ? g : sameName(edits[g.id].name, g.name) ? { ...g, ...edits[g.id] } : fresh(edits[g.id]))),
    ...Object.values(edits).filter((e) => !known.has(e.id)).map(fresh),
  ].filter((g) => !hidden.includes(g.id));
}
const now = () => groupsNow(getApp().graph?.groups, get());

let turn = 0;
/** The server's answer to a change, unless a later one is on its way. */
function took(mine: number, { groups, job }: { groups: Topic[]; job: Job | null }) {
  const { graph } = getApp();
  if (graph && mine === turn) setApp({ graph: { ...graph, groups } });
  if (job) startedJob(job);
}
const forget = (id: string) => set(({ edits: { [id]: _, ...edits } }) => ({ edits }));

const PAUSE = { name: 1200, color: 400 };
const saves = new Map<string, number>();
export function edit(id: string, change: Partial<Omit<TopicEdit, "id">>) {
  const group = now().find((g) => g.id === id);
  if (!group) return;
  set(({ edits }) => ({ edits: { ...edits, [id]: { id, name: group.name, color: group.color, ...change } } }));
  window.clearTimeout(saves.get(id));
  saves.set(id, window.setTimeout(() => void save(id), change.name === undefined ? PAUSE.color : PAUSE.name));
}
/** Sends what was changed, as typing pauses or ends. */
export async function save(id: string) {
  window.clearTimeout(saves.get(id));
  if (!saves.delete(id)) return;
  const edited = get().edits[id];
  if (!edited?.name.trim()) return;
  const stored = getApp().graph?.groups?.find((g) => g.id === id);
  if (stored?.name === edited.name && stored.color === edited.color) return forget(id);
  const mine = ++turn;
  try {
    const answer = await api.groups({ save: edited });
    took(mine, answer);
    // Not what was typed since.
    if (get().edits[id] === edited) forget(id);
  } catch (e) {
    // Leaving the field, or the page, tries again.
    saves.set(id, 0);
    toast("Couldn’t save the group. " + failure(e), { tone: "error" });
  }
}
/** Puts an empty group in the list, to be named. */
export function add() {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const id = "g_" + Array.from(bytes, (b) => (b % 36).toString(36)).join("");
  set(({ edits }) => ({ edits: { ...edits, [id]: { id, name: "", color: nextColour(now().map((g) => g.color)) } } }));
  return id;
}

const removals = new Map<string, number>();
export function remove(id: string) {
  const group = now().find((g) => g.id === id);
  if (!group) return;
  window.clearTimeout(saves.get(id));
  saves.delete(id);
  if (!getApp().graph?.groups?.some((g) => g.id === id) && !group.name.trim()) return forget(id);
  set(({ hidden }) => ({ hidden: [...hidden, id] }));
  const back = () => set(({ hidden }) => ({ hidden: hidden.filter((h) => h !== id) }));
  const send = async () => {
    removals.delete(id);
    const mine = ++turn;
    try {
      took(mine, await api.groups({ remove: id }));
      const { graph } = getApp();
      if (graph?.groups) setApp({ graph: { ...graph, groups: graph.groups.filter((g) => g.id !== id) } });
      forget(id);
    } catch (e) {
      toast("Couldn’t remove the group. " + failure(e), { tone: "error" });
    }
    back();
  };
  removals.set(id, window.setTimeout(() => void send(), 6000));
  const note = toast("Group removed.", {
    ms: 6000,
    action: {
      label: "Undo",
      run: () => {
        window.clearTimeout(removals.get(id));
        if (!removals.delete(id)) return;
        back();
        // What was typed just before it was removed still has to be sent.
        if (get().edits[id]) edit(id, {});
        dismiss(note);
      },
    },
  });
}
window.addEventListener("pagehide", () => {
  for (const [id, timer] of removals) {
    window.clearTimeout(timer);
    api.leaving("/v2/graph/groups", { remove: id });
  }
  removals.clear();
  for (const [id, timer] of saves) {
    window.clearTimeout(timer);
    const edited = get().edits[id];
    if (edited?.name.trim()) api.leaving("/v2/graph/groups", { save: edited });
  }
  saves.clear();
});

/** Whether an agent is looking for groups. */
export const finding = ({ jobs }: { jobs: Job[] }) => jobs.some((j) => j.kind === "groups" && j.target === "find" && atWork(j));
/** Has an agent find groups, and says what came of it. */
export async function find() {
  if (get().asking || finding(getApp())) return;
  set({ asking: true });
  const before = new Set(getApp().graph?.groups?.map((g) => g.id));
  const mine = ++turn;
  try {
    const answer = await api.groups({ find: true });
    took(mine, answer);
    const stop = useApp.subscribe(({ graph }) => {
      const job = graph?.jobs.find((j) => j.id === answer.job?.id);
      if (!job || atWork(job)) return;
      stop();
      if (job.state !== "done") return;
      const found = graph!.groups?.filter((g) => !before.has(g.id)).length;
      toast(found ? `Found ${plural(found, "group")}.` : "Found no other groups.");
    });
  } catch (e) {
    toast(failure(e), { tone: "error" });
  } finally {
    set({ asking: false });
  }
}
/** Hands over the groups that were kept in this browser. Resolves to whether the account has them. */
export async function handOver(old: { query: string; color: string }[]) {
  const mine = ++turn;
  try {
    took(mine, await api.groups({ take: old }));
    return true;
  } catch {
    return false;
  }
}
