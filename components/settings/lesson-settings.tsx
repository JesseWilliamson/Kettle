import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { failure } from "@/lib/api";
import { composing } from "@/lib/composing";
import { type Learning, type Level, PACES, USUAL_PACE } from "@/lib/schema/speech";
import type { WordList } from "@/lib/schema/words";
import { languageName } from "@/lib/speech/languages";
import { changeLearning } from "@/lib/speech/learning";
import { countOf, loadWords, useWords } from "@/lib/speech/words";
import { PanelButton, Segments, SettingRow } from "./panel";
import { WordListPanel } from "./word-list";

const LEVELS: [Level, string][] = [["new", "Knew nothing"], ["some", "Knew some"], ["good", "Got by"]];
/** On a phone the choices of a row are as wide as the card. */
const WIDE = "max-sm:flex max-sm:w-full max-sm:[&>button]:flex-1 max-sm:[&>button]:px-1.5 pointer-coarse:[&>button]:min-h-9";

/** What the lessons in a language go by: more rows on its card. */
export function LessonSettings({ learning }: { learning: Learning }) {
  const { lang } = learning;
  const id = useId();
  const name = languageName(lang);
  /** What is being saved shows at once. */
  const [saving, setSaving] = useState<Partial<Learning>>({});
  const { level = "", pace = USUAL_PACE, quiet = false, goal = "" } = { ...learning, ...saving };
  async function set(change: Partial<Learning>) {
    setSaving((now) => ({ ...now, ...change }));
    await changeLearning({ set: { lang, ...change } }).catch((e) => toast("Couldn’t save that. " + failure(e), { tone: "error" }));
    setSaving((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => change[key as keyof Learning] !== value)));
  }
  // The teacher may have saved another number.
  const paces = [...new Set([...PACES, pace])].sort((a, b) => a - b).map((n) => [String(n), String(n)] as const);
  return (
    <>
      <SettingRow id={id + "-say"} label="Say new words when they appear" about="And what a card gives you to listen to.">
        <Switch aria-labelledby={id + "-say-label"} aria-describedby={id + "-say-about"} checked={!quiet} onCheckedChange={(on) => void set({ quiet: !on })} />
      </SettingRow>
      <SettingRow id={id + "-pace"} label="New words a day" about="At most. There are fewer while many others are due again.">
        <Segments aria-label={`New ${name} words a day`} aria-describedby={id + "-pace-about"} className={WIDE} options={paces} value={String(pace)} onValueChange={(n) => void set({ pace: Number(n) })} />
      </SettingRow>
      <SettingRow id={id + "-level"} label="When you started" about="Lessons begin from what you knew.">
        <Segments aria-label={`How much ${name} you knew when you started`} aria-describedby={id + "-level-about"} className={WIDE} options={LEVELS} value={level} onValueChange={(level) => void set({ level: level as Level })} />
      </SettingRow>
      <SettingRow id={id + "-goal"} label="What it’s for" about="Your teacher picks words that fit.">
        <Goal goal={goal} labelledBy={id + "-goal-label"} describedBy={id + "-goal-about"} onSave={(goal) => void set({ goal })} />
      </SettingRow>
      <YourWords lang={lang} />
    </>
  );
}

/** Saved when they leave it or press Enter. */
function Goal({ goal, labelledBy, describedBy, onSave }: { goal: string; labelledBy: string; describedBy: string; onSave: (goal: string) => void }) {
  const [text, setText] = useState(goal);
  const writing = useRef(false);
  useEffect(() => {
    // The teacher may have saved something else, but not while they write.
    if (!writing.current) setText(goal);
  }, [goal]);
  function save() {
    writing.current = false;
    const next = text.trim();
    setText(next);
    if (next !== goal) onSave(next);
  }
  return (
    <Input
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      placeholder="Travel, family, work…"
      maxLength={200}
      className="flex-[1_1_260px] pointer-coarse:h-11 pointer-coarse:text-base"
      value={text}
      onChange={(e) => {
        writing.current = true;
        setText(e.target.value);
      }}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !composing(e)) save();
      }}
    />
  );
}

/** "46 words: 12 known, 20 learning, 14 new". */
function summary({ words }: WordList) {
  if (!words.length) return "None yet. The words of your lessons are kept here.";
  const many = (["known", "learning", "new"] as const).map((status) => [words.filter((w) => w.status === status).length, status] as const);
  return `${countOf(words.length)}: ${many
    .filter(([n]) => n)
    .map(([n, status]) => `${n.toLocaleString("en")} ${status}`)
    .join(", ")}`;
}

function YourWords({ lang }: { lang: string }) {
  const id = useId();
  const list = useWords(lang);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const load = () => {
    setError("");
    // A lesson in another tab may have brought some in.
    loadWords(lang, true).catch((e) => setError(failure(e, "Couldn’t load your words.")));
  };
  useEffect(load, [lang]);
  return (
    <>
      <SettingRow label="Your words" about={list ? summary(list) : error || "Loading…"}>
        {!list && error ? (
          <Button variant="link" size="text" onClick={load}>
            Try again
          </Button>
        ) : (
          <PanelButton
            className="flex-none pointer-coarse:h-11"
            aria-expanded={open}
            aria-controls={id}
            aria-label={(open ? "Hide" : "Show") + ` your ${languageName(lang)} words`}
            disabled={!list}
            onClick={() => setOpen(!open)}
          >
            {open ? "Hide" : "Show"} <ChevronDown className={cn("transition-[rotate] duration-160", open && "rotate-180")} />
          </PanelButton>
        )}
      </SettingRow>
      {open && list && (
        <div id={id} className="bg-secondary/40 p-3.5 max-sm:p-2">
          <WordListPanel list={list} />
        </div>
      )}
    </>
  );
}
