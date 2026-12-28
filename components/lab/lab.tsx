"use client";

// The drawing lab (cloud/LAB.md), laid out like Storybook: what there is on the
// left, one of them or all in the middle, and what can be changed on the right.
import { useEffect, useMemo } from "react";
import { Toaster } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { applyAppearance } from "@/lib/appearance";
import { StyleProvider } from "@/lib/figures/use-style";
import { goTo, groupsFor, isPage, loadLab, needsLook, shelfOf, SHELVES, showing, useLab, usePlace, type Place } from "@/lib/lab";
import type { LabDrawing } from "@/lib/schema/lab";
import { Panel } from "./panel";
import { Sounds } from "./sounds";
import { Gallery, One } from "./stage";
import { Teacher } from "./teacher";
import { Tree } from "./tree";

applyAppearance();

export default function Lab() {
  const place = usePlace();
  const drawings = useLab((s) => s.drawings);
  const failed = useLab((s) => s.failed);
  const style = useLab((s) => s.style);
  useEffect(() => void loadLab(), []);
  useEffect(() => {
    if (drawings && !place) goTo({ at: drawings.some((d) => d.chat) ? "chats" : "sketch" });
  }, [drawings, place]);
  return (
    <StyleProvider value={style}>
      <div className="grid h-dvh grid-cols-[256px_minmax(0,1fr)_clamp(336px,20vw,400px)] grid-rows-[minmax(0,1fr)] has-[>[data-tab=source]]:grid-cols-[256px_minmax(0,1fr)_max(400px,30vw)] max-[1100px]:grid-cols-[216px_minmax(0,1fr)] max-[1100px]:grid-rows-[minmax(0,1fr)_minmax(0,44%)] max-[1100px]:[&>nav]:row-span-2">
        <Tree place={place} drawings={drawings ?? []} />
        {place?.at === "sounds" ? (
          <Sounds />
        ) : drawings && place ? (
          <Here place={place} drawings={drawings} />
        ) : (
          <main className="col-span-full col-start-2 grid place-content-center justify-items-center gap-3 text-muted-foreground" role="status">
            {failed ?? "Getting the drawings…"}
            {failed && (
              <Button variant="outline" size="sm" onClick={() => void loadLab()}>
                Try again
              </Button>
            )}
          </main>
        )}
      </div>
      <Toaster />
    </StyleProvider>
  );
}

const everything = { ...SHELVES, issues: "Something to look at" };
function Here({ place, drawings }: { place: Place; drawings: LabDrawing[] }) {
  const { at, id } = place;
  const one = id ? drawings.find((d) => d.id === id && shelfOf(d) === at) : undefined;
  // Once all have been looked at the list stays, also when an option makes a drawing's last issue go.
  const looking = useLab((s) => (at === "issues" && drawings.some((d) => !s.drawn[d.id]) ? s.drawn : undefined));
  const shown = useMemo(() => {
    if (isPage(at) || at === "sounds") return [];
    if (one) return [one];
    if (at !== "issues") return drawings.filter((d) => shelfOf(d) === at);
    const all = useLab.getState().drawn;
    return drawings.filter((d) => needsLook(d, all[d.id]));
  }, [at, one, drawings, looking]);
  useEffect(() => showing(shown.map((d) => d.id)), [shown]);
  // A note that is saved changes the drawing, and the place it is about stays marked.
  useEffect(() => useLab.setState({ look: undefined }), [at, id]);
  const kinds = useMemo(() => [...new Set(shown.map((d) => d.kind))], [shown]);
  // This page is only shown for drawings and the teacher.
  if (at === "sounds") return null;
  if (isPage(at))
    return (
      <>
        <Teacher page={at} />
        <Panel groups={["teacher"]} />
      </>
    );
  if (one)
    return (
      <>
        <One key={"one " + one.id} drawing={one} />
        <Panel key={"panel " + one.id} groups={groupsFor(kinds)} drawing={one} />
      </>
    );
  return (
    <>
      <Gallery key={"all " + at} name={everything[at]} drawings={shown} />
      <Panel key={"panel " + at} groups={groupsFor(kinds)} />
    </>
  );
}
