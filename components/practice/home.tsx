"use client";

// The page before a session: how much was practised, one way to begin, and
// quietly what comes next and why.
import { useEffect, useState } from "react";
import { Keyboard, Play, RotateCw, Smartphone } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { ViewHeader } from "@/components/shell/view-header";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { ViewLink } from "@/components/view-link";
import { chatAvailable, preferences } from "@/lib/account";
import { plural } from "@/lib/format";
import { newNote } from "@/lib/notes";
import { loadHome, practise, useHome } from "@/lib/practice/home";
import { setPlace, usePlace } from "@/lib/practice/place";
import { finishPractice } from "@/lib/practice/session";
import { comeBack, restsOn, whyNext } from "@/lib/practice/words";
import { navigate } from "@/lib/route";
import { lengths, type NextPiece, type PracticeHome, type Topic } from "@/lib/schema/practice";
import { startChat } from "@/lib/sessions";
import { Year } from "./year";

const lengthKey = "fillament:practice-length";
/** As chosen last. A short one at first: it is easier to go on than to have to stop. */
const savedLength = () => lengths.find((l) => String(l) === preferences.getItem(lengthKey)) ?? lengths[0];

export function Home() {
  const place = usePlace();
  const { home, error } = useHome();
  useEffect(() => void loadHome(place), [place]);
  return (
    <section className="relative flex min-h-0 flex-col [&>header:not(:has(button))]:h-5" aria-labelledby="page-title">
      <ViewHeader />
      <div className="min-h-0 flex-1 overflow-y-auto px-10 pt-5 pb-[72px] [scrollbar-gutter:stable] *:mx-auto *:max-w-[880px] max-desk:px-5 max-desk:pt-1 max-sm:px-4 max-sm:pb-12">
        <h1 id="page-title" className="mb-5 text-[30px] leading-tight font-[680] tracking-[-0.024em] max-sm:mb-4 max-sm:text-[26px]">
          Practice
        </h1>
        {home ? (
          <Loaded home={home} />
        ) : error ? (
          <EmptyState
            title="Couldn’t load your practice"
            actions={
              <Button variant="outline" onClick={() => void loadHome(place)}>
                <RotateCw /> Try again
              </Button>
            }
          >
            {error}
          </EmptyState>
        ) : (
          <div className="animate-pulse" role="status" aria-label="Loading practice">
            <div className="h-[21px] w-64 rounded-md bg-secondary" />
            <div className="mt-3 h-[156px] rounded-lg bg-secondary/60" />
            <div className="mt-8 h-[104px] rounded-xl bg-secondary/60" />
          </div>
        )}
      </div>
    </section>
  );
}

function Loaded({ home }: { home: PracticeHome }) {
  return (
    <div>
      <Year answers={home.answers} />
      {home.pieces ? (
        <>
          <Begin home={home} />
          <div className="mt-9 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-x-12 gap-y-9 max-desk:grid-cols-1 max-sm:mt-8">
            {!home.open && home.next.length > 0 && <Next pieces={home.next} />}
            {home.topics.length > 0 && <Topics topics={home.topics} />}
          </div>
        </>
      ) : (
        <div className="mt-6 flex rounded-xl border">
          <EmptyState
            title="Nothing to practise yet"
            actions={
              <>
                <Button onClick={() => startChat()}>New chat</Button>
                <Button variant="outline" onClick={newNote}>
                  New note
                </Button>
              </>
            }
          >
            Practice asks about the pieces in your graph, and that is still empty. What you show you understand in a chat, or write in a note, goes in.
          </EmptyState>
        </div>
      )}
    </div>
  );
}

function Begin({ home }: { home: PracticeHome }) {
  const { open, ready, due, next, topics } = home;
  const { starting, startError } = useHome();
  // A row in the lists below shows it itself.
  const here = !!starting && !next.some((p) => p.id === starting) && !topics.some((t) => t.key === starting);
  const [length, setLength] = useState<number>(savedLength);
  const [ending, setEnding] = useState(false);
  const line = "text-[14px] leading-[1.5] text-muted-foreground";
  const title = "text-[17px] leading-snug font-[620] tracking-[-0.01em]";
  return (
    <section className="mt-7 rounded-xl border bg-card px-5 py-[18px] max-sm:px-4" aria-label="Begin">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
        {open ? (
          <>
            <div className="min-w-0 flex-[1_1_260px]">
              <h2 className={title}>{open.asked ? `${open.asked} of ${open.length} questions answered` : "A session is open"}</h2>
              {open.about && <p className={line}>About “{open.about}”.</p>}
            </div>
            <div className="flex items-center gap-1.5 max-sm:w-full">
              <Button
                variant="ghost"
                className="max-sm:h-11"
                disabled={ending}
                onClick={async () => {
                  setEnding(true);
                  await finishPractice(open.id);
                  await loadHome();
                  setEnding(false);
                }}
              >
                End session
              </Button>
              <Button className="px-5 max-sm:h-11 max-sm:flex-1" onClick={() => navigate({ view: "practice", sessionId: open.id })}>
                Continue
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-[1_1_260px]">
              <h2 className={title}>{ready ? (ready === 1 ? "1 piece is ready" : `${ready.toLocaleString()} pieces are ready`) : "Nothing needs practice right now"}</h2>
              {!ready && <p className={line}>{comeBack(due) ?? "More will be ready later today."}</p>}
            </div>
            <div className="flex items-center gap-3 max-sm:w-full">
              <ToggleGroup
                type="single"
                value={String(length)}
                onValueChange={(value) => {
                  if (!value) return;
                  setLength(Number(value));
                  preferences.setItem(lengthKey, value);
                }}
                aria-label="Number of questions"
                className="gap-0.5 rounded-lg bg-secondary p-[3px]"
              >
                {lengths.map((l) => (
                  <ToggleGroupItem
                    key={l}
                    value={String(l)}
                    aria-label={l + " questions"}
                    className="h-[30px] min-w-10 rounded-md! px-2 text-[13.5px] font-[550] text-muted-foreground tabular-nums hover:bg-transparent hover:text-foreground data-[state=on]:bg-raised data-[state=on]:text-foreground data-[state=on]:shadow-[0_0_0_1px_var(--input)] max-sm:h-[38px] max-sm:min-w-11"
                  >
                    {l}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <Button
                className="min-w-[104px] px-5 max-sm:h-11 max-sm:flex-1"
                variant={ready ? "default" : "outline"}
                disabled={!chatAvailable || !!starting}
                onClick={() => void practise({ length })}
              >
                {here && <Spinner />}
                {ready ? "Start" : "Practise ahead"}
              </Button>
            </div>
          </>
        )}
      </div>
      <PlaceLine />
      {(startError || !chatAvailable) && (
        <p className="mt-3 text-[13.5px] text-danger" role="alert">
          {startError ?? "Practice needs the teacher, which isn’t available here."}
        </p>
      )}
    </section>
  );
}

/** What kind of questions the device gets, and a way to say otherwise. */
function PlaceLine() {
  const keys = usePlace() === "keys";
  const Icon = keys ? Keyboard : Smartphone;
  return (
    <p className="mt-3.5 flex items-start gap-2 border-t pt-3 text-[13px] leading-[1.5] text-muted-foreground">
      <Icon className="mt-[2px] size-[15px] flex-none max-sm:mt-1.5" aria-hidden="true" />
      <span>
        {keys ? "With a keyboard: whole problems, proofs and code." : "By touch: little to type."}{" "}
        <button type="button" className="text-brand-ink underline-offset-2 hover:underline max-sm:py-1" onClick={() => setPlace(keys ? "touch" : "keys")}>
          {keys ? "Ask for less typing" : "I have a keyboard here"}
        </button>
      </span>
    </p>
  );
}

const heading = "mb-1 text-[13px] font-semibold text-muted-foreground";
const row = "flex min-h-[54px] items-center gap-3 border-b py-2 last:border-b-0";
function PlayButton({ name, busy, onClick }: { name: string; busy: boolean; onClick: () => void }) {
  const { starting } = useHome();
  return (
    <Button variant="ghost" size="icon" className="-mr-1.5 max-sm:size-11" aria-label={`Practise ${name}`} title="Practise only this" disabled={!chatAvailable || !!starting} onClick={onClick}>
      {busy ? <Spinner /> : <Play className="size-[15px]!" />}
    </Button>
  );
}

function Next({ pieces }: { pieces: NextPiece[] }) {
  const { starting } = useHome();
  return (
    <section aria-labelledby="practice-next">
      <h2 id="practice-next" className={heading}>
        Up next
      </h2>
      <ul>
        {pieces.map((piece) => (
          <li key={piece.id} className={row}>
            <div className="min-w-0 flex-1">
              <ViewLink to={{ view: "graph", nodeId: piece.id }} className="block truncate text-[14.5px] font-[530] hover:underline" title={piece.name}>
                {piece.name}
              </ViewLink>
              <span className="block truncate text-[12.5px] text-muted-foreground">{whyNext(piece)}</span>
            </div>
            <Chance now={piece.chance} basis={restsOn(piece)} />
            <PlayButton name={`“${piece.name}”`} busy={starting === piece.id} onClick={() => void practise({ length: lengths[0], node: piece.id })} />
          </li>
        ))}
      </ul>
    </section>
  );
}
/** How likely it is to be recalled now, and on what that rests. */
function Chance({ now, basis }: { now?: number; basis?: string }) {
  if (now === undefined) return null;
  const percent = Math.round(now * 100) + " %";
  return (
    <span className="flex-none text-[13px] text-muted-foreground tabular-nums" title={percent + " likely to recall" + (basis ? ", " + basis : "")}>
      <span className="sr-only">Likely to recall: </span>
      {percent}
    </span>
  );
}

const few = 5;
function Topics({ topics }: { topics: Topic[] }) {
  const { starting } = useHome();
  const [all, setAll] = useState(false);
  return (
    <section aria-labelledby="practice-topics">
      <h2 id="practice-topics" className={heading}>
        By topic
      </h2>
      <ul>
        {(all ? topics : topics.slice(0, few)).map(({ key, name, pieces, ready }) => (
          <li key={key} className={row}>
            <div className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-[530]" title={name}>
                {name}
              </span>
              <span className="block text-[12.5px] text-muted-foreground">{ready ? `${ready} of ${plural(pieces, "piece")} ready` : `${plural(pieces, "piece")}, none ready`}</span>
            </div>
            <PlayButton name={`“${name}”`} busy={starting === key} onClick={() => void practise({ length: savedLength(), topic: key })} />
          </li>
        ))}
      </ul>
      {topics.length > few && !all && (
        <Button variant="link" size="text" className="mt-2 text-[13px]" onClick={() => setAll(true)}>
          Show all {topics.length}
        </Button>
      )}
    </section>
  );
}
