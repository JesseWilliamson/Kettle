import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { api, failure, type Accent, type VoiceChoice } from "@/lib/api";
import { languageName, LibraryQuery, voiceLanguages } from "@/lib/schema/voice";
import { VoiceList, type RowActions } from "./voice-list";

const TYPING_MS = 300;
const defaults = LibraryQuery.parse({});
const languages = voiceLanguages
  .filter((code) => code !== "en")
  .map((code) => [code, languageName(code)])
  .sort((a, b) => a[1].localeCompare(b[1]));
const genders = [
  ["female", "Female"],
  ["male", "Male"],
  ["neutral", "Neutral"],
];
const ages = [
  ["young", "Young"],
  ["middle_aged", "Middle-aged"],
  ["old", "Old"],
];
const uses = [
  ["conversational", "Conversation"],
  ["informative_educational", "Teaching"],
  ["narrative_story", "Narration"],
  ["characters_animation", "Characters"],
  ["social_media", "Social media"],
  ["entertainment_tv", "Entertainment"],
  ["advertisement", "Advertising"],
];

type Found = { voices: VoiceChoice[]; total: number; /** The page after these. */ next?: number };
/** What the library has for a query, page after page. The voices of the query
    before stay until there are others. */
function useLibrary(query: LibraryQuery) {
  const [found, setFound] = useState<Found>();
  const [accents, setAccents] = useState<Accent[]>([]);
  const [error, setError] = useState("");
  /** "new": another query, "more": the next page. */
  const [loading, setLoading] = useState<"new" | "more">();
  const running = useRef<AbortController>(undefined);
  const load = useCallback(
    async (page: number) => {
      running.current?.abort();
      const { signal } = (running.current = new AbortController());
      setLoading(page ? "more" : "new");
      setError("");
      try {
        const got = await api.voiceLibrary({ ...query, page }, signal);
        if (signal.aborted) return;
        const next = got.more ? page + 1 : undefined;
        if (got.accents.length) setAccents(got.accents);
        setFound((before) => {
          if (!page || !before) return { voices: got.voices, total: got.total, next };
          // The order moves while one reads on.
          const known = new Set(before.voices.map((v) => v.id));
          return { voices: [...before.voices, ...got.voices.filter((v) => !known.has(v.id))], total: got.total, next };
        });
      } catch (e) {
        if (signal.aborted) return;
        if (!page) setFound(undefined);
        setError(failure(e, "Couldn’t load the voices."));
      }
      setLoading(undefined);
    },
    [query],
  );
  useEffect(() => {
    void load(0);
    return () => running.current?.abort();
  }, [load]);
  return { found, accents, error, loading, load };
}

/** Where to begin in the library. */
export type LibraryStart = {
  /** A language, in ElevenLabs' code. Its voices are what no filter shows. */
  language?: string;
  /** An accent of it, as ElevenLabs labels them. */
  accent?: string;
  /** A search that is worth trying. */
  example?: string;
};
/** All voices of ElevenLabs' library, to search, filter and hear. */
export function VoiceLibrary({ language = "en", accent = "", example = "calm teacher", ...actions }: RowActions & LibraryStart) {
  const everything: LibraryQuery = { ...defaults, language };
  const [query, setQuery] = useState<LibraryQuery>({ ...everything, accent });
  const [words, setWords] = useState("");
  const { found, accents, error, loading, load } = useLibrary(query);
  const set = (change: Partial<LibraryQuery>) => setQuery((now) => ({ ...now, ...change }));
  useEffect(() => {
    const search = words.trim();
    const timer = setTimeout(() => setQuery((now) => (now.search === search ? now : { ...now, search })), TYPING_MS);
    return () => clearTimeout(timer);
  }, [words]);
  const field = useRef<HTMLInputElement>(null);
  // The one that was chosen before their list is here.
  const named = !query.accent || accents.some((a) => a.accent === query.accent) ? accents : [{ accent: query.accent, name: query.accent.replace(/^./u, (c) => c.toUpperCase()) }, ...accents];
  const filtered = (["search", "language", "accent", "gender", "age", "use"] as const).some((name) => query[name] !== everything[name]);
  function clear() {
    setWords("");
    setQuery({ ...everything, sort: query.sort });
    field.current?.focus();
  }
  return (
    <>
      <div className="border-b p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            ref={field}
            type="search"
            aria-label="Search voices"
            placeholder={"Search, e.g. " + example}
            maxLength={100}
            className="px-9 pointer-coarse:h-11 [&::-webkit-search-cancel-button]:hidden"
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
          {words && (
            <Button variant="ghost" size="icon" className="absolute top-1/2 right-1 size-7 -translate-y-1/2 pointer-coarse:size-10" aria-label="Clear the search" onClick={() => (setWords(""), field.current?.focus())}>
              <X className="size-4" />
            </Button>
          )}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label="Filters">
          <Filter label="Accent" any="Any accent" options={named.map((a) => [a.accent, a.name])} value={query.accent} onChange={(accent) => set({ accent })} />
          <Filter label="Female, male or neutral" any="Female or male" options={genders} value={query.gender} onChange={(gender) => set({ gender: gender as LibraryQuery["gender"] })} />
          <Filter label="Age" any="Any age" options={ages} value={query.age} onChange={(age) => set({ age: age as LibraryQuery["age"] })} />
          <Filter label="Use" any="Any use" options={uses} value={query.use} onChange={(use) => set({ use: use as LibraryQuery["use"] })} />
          <Filter label="Language" options={[["en", "English"], ...languages]} normal={language} value={query.language} onChange={(language) => set({ language, accent: "" })} />
        </div>
      </div>
      <div className="flex min-h-10 items-center justify-between gap-3 border-b px-3 text-[13px] text-muted-foreground">
        <p role="status" className="flex items-center gap-2 pl-1.5">
          {loading === "new" ? (
            <>
              <Spinner /> Loading voices…
            </>
          ) : (
            found && (found.total === 1 ? "1 voice" : found.total.toLocaleString("en") + " voices")
          )}
        </p>
        <span className="flex items-center gap-1">
          {filtered && (
            <Button variant="ghost" size="sm" className="pointer-coarse:h-10" onClick={clear}>
              Clear filters
            </Button>
          )}
          <Filter
            plain
            label="Order"
            options={[
              ["used", "Most used"],
              ["newest", "Newest"],
            ]}
            normal="used"
            value={query.sort}
            onChange={(sort) => set({ sort: sort as LibraryQuery["sort"] })}
          />
        </span>
      </div>
      {found?.voices.length || found?.next ? (
        <VoiceList
          // Another search starts at its top.
          key={JSON.stringify(query)}
          label="Voices of the library"
          voices={found.voices}
          dim={loading === "new"}
          onEnd={found.next && !loading && !error ? () => void load(found.next!) : undefined}
          {...actions}
        >
          {error ? (
            <Trouble retry={() => void load(found.next ?? 0)}>{error}</Trouble>
          ) : (
            found.next && (
              <p className="flex items-center justify-center gap-2.5 p-4 text-[13px] text-muted-foreground">
                <Spinner /> Loading more…
              </p>
            )
          )}
        </VoiceList>
      ) : error ? (
        <Trouble retry={() => void load(0)}>{error}</Trouble>
      ) : found ? (
        <div className="px-5 py-12 text-center text-sm">
          <p className="font-[550]">No voices found</p>
          <p className="mt-1 text-[13px] text-muted-foreground">Try fewer filters or another word.</p>
        </div>
      ) : (
        <div className="divide-y" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center gap-3.5 px-[18px] py-2.5 max-sm:px-3.5">
              <Skeleton className="size-9 rounded-full" />
              <span>
                <Skeleton className="h-3.5 w-32" />
                <Skeleton className="mt-2 h-3 w-52" />
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

const Trouble = ({ children, retry }: { children: string; retry: () => void }) => (
  <div className="flex flex-col items-center gap-2 px-5 py-8 text-center text-sm">
    <p role="alert" className="text-pretty text-danger">
      {children}
    </p>
    <Button variant="link" size="text" className="pointer-coarse:h-11" onClick={retry}>
      Try again
    </Button>
  </div>
);

/** `any`: the choice of none. `normal`: the value that doesn't narrow anything. */
function Filter({ label, any, options, normal = "", value, onChange, plain }: { label: string; any?: string; options: string[][]; normal?: string; value: string; onChange: (value: string) => void; plain?: boolean }) {
  return (
    <span className="relative inline-flex max-w-full">
      <select
        aria-label={label}
        className={cn(
          "h-8 max-w-full appearance-none rounded-full border pr-7 pl-3 text-[13px] font-[550] [field-sizing:content] pointer-coarse:h-11",
          plain ? "border-transparent bg-transparent text-muted-foreground hover:text-foreground" : value === normal ? "border-input bg-secondary hover:border-muted-foreground" : "border-brand-line bg-brand-soft",
        )}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {any && <option value="">{any}</option>}
        {options.map(([value, name]) => (
          <option key={value} value={value}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </span>
  );
}
