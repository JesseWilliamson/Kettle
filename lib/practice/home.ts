// What the practice page shows before a session, kept while other views are
// open, and starting a session from anywhere.
import { create } from "zustand";
import { api, failure } from "@/lib/api";
import { getRoute, navigate } from "@/lib/route";
import type { PracticeHome, PracticeSession, PracticeStart } from "@/lib/schema/practice";
import type { Place } from "./forms";
import { placeNow } from "./place";
import { adopt, useLive } from "./session";

type State = {
  home?: PracticeHome;
  error?: string;
  /** What is being started: "all", or the topic or the piece. */
  starting?: string;
  startError?: string;
};
export const useHome = create<State>()(() => ({}));

let asked = 0;
export async function loadHome(place: Place = placeNow()) {
  const mine = ++asked;
  try {
    const home = await api.practice(place);
    if (mine === asked) useHome.setState({ home, error: undefined });
  } catch (e) {
    if (mine === asked) useHome.setState({ error: failure(e, "Couldn’t load your practice.") });
  }
}

/** The page as last loaded keeps up with a session until it is loaded again. */
function follow({ id, items, length, about, done }: PracticeSession) {
  const { home } = useHome.getState();
  if (!home) return;
  const { open, ...rest } = home;
  if (!done) useHome.setState({ home: { ...rest, open: { id, asked: items.filter((i) => i.outcome).length, length, ...(about ? { about } : {}) } } });
  else if (open?.id === id) useHome.setState({ home: rest });
}
useLive.subscribe((now, before) => {
  for (const [id, { session }] of Object.entries(now)) if (session && session !== before[id]?.session) follow(session);
});

/** Starts a session about everything, one topic or one piece, and opens it. */
export async function practise(start: Omit<PracticeStart, "place">) {
  if (useHome.getState().starting) return;
  useHome.setState({ starting: start.topic ?? start.node ?? "all", startError: undefined });
  // From the graph the page comes first, so that something happens at once.
  const passing = getRoute().view !== "practice";
  if (passing) navigate({ view: "practice" });
  try {
    const session = await api.startPractice({ ...start, place: placeNow() });
    adopt(session);
    if (getRoute().view === "practice") navigate({ view: "practice", sessionId: session.id }, { replace: passing });
  } catch (e) {
    useHome.setState({ startError: failure(e, "Couldn’t start. Try again.") });
  } finally {
    useHome.setState({ starting: undefined });
  }
}
