import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Plus } from "lucide-react";
import { cn } from "cn";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { isLocal, voiceHost } from "@/lib/account";
import { api, failure, type VoiceChoice, type VoiceSettings } from "@/lib/api";
import type { Learning } from "@/lib/schema/speech";
import { voiceLanguage, type LearningChange } from "@/lib/schema/voice";
import { accentsOf, languageName, languages } from "@/lib/speech/languages";
import { changeLearning, loadLearning, useLearning } from "@/lib/speech/learning";
import { stopSample } from "@/lib/voice/sample";
import { wordsOf } from "@/lib/speech/words";
import { LessonSettings } from "./lesson-settings";
import { PanelButton, Problem, Segments, SettingRow } from "./panel";
import { VoicePicker } from "./voice-picker";
import { VoiceRow } from "./voice-row";

/** The languages somebody is learning, each on a card of its own. */
export function LanguageSettings() {
  const learning = useLearning();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  /** Those in the account at ElevenLabs, for the names of the voices in use. */
  const [voices, setVoices] = useState<VoiceSettings>();
  const [noVoices, setNoVoices] = useState("");
  /** The language whose voices are open to choose from. */
  const [open, setOpen] = useState<string>();
  const [adding, setAdding] = useState(false);
  /** How many were added since the page was opened. */
  const [added, setAdded] = useState(0);
  const cards = useRef<HTMLDivElement>(null);
  const add = useRef<HTMLButtonElement>(null);

  const loadVoices = async () => {
    if (!voiceHost) return;
    await api.voiceSettings().then(
      (v) => (setVoices(v), setNoVoices("")),
      (e) => setNoVoices(failure(e, "Couldn’t load the voices.")),
    );
  };
  const load = () =>
    Promise.all([loadLearning(), loadVoices()]).then(
      () => (setReady(true), setError("")),
      (e) => setError(failure(e, "Couldn’t load your languages.")),
    );
  useEffect(() => (void load(), stopSample), []);
  // One goes on with the language that was just added: it is the last.
  useEffect(() => {
    const card = added ? (cards.current?.lastElementChild as HTMLElement | null) : null;
    card?.focus({ preventScroll: true });
    card?.scrollIntoView({ block: "nearest" });
  }, [added]);

  async function save(change: LearningChange) {
    await changeLearning(change);
    // Which voice says what is different now, and so which can be removed.
    await loadVoices();
  }
  /** Whether it worked. If not, it says why. */
  const change = (change: LearningChange) =>
    save(change).then(
      () => true,
      (e) => (toast("Couldn’t save that. " + failure(e), { tone: "error" }), false),
    );
  async function start(lang: string) {
    setAdding(true);
    if (await change({ set: { lang } })) {
      setOpen(lang);
      setAdded((n) => n + 1);
    }
    setAdding(false);
  }
  async function setAccent(before: Learning, accent: string) {
    const { lang, voice } = before;
    const name = voices?.voices.find((v) => v.id === voice)?.name;
    // The voice was chosen for its accent, and goes with it.
    if (!(await change({ set: { lang, accent } })) || !voice) return;
    setOpen(lang);
    toast(`${name ?? "The voice before"} has another accent. Choose a ${accent} voice.`, { action: { label: "Undo", run: () => void change({ set: before }) } });
  }
  async function drop(before: Learning) {
    if (!(await change({ drop: before.lang }))) return;
    setOpen((now) => (now === before.lang ? undefined : now));
    add.current?.focus();
    toast(languageName(before.lang) + " removed." + (wordsOf(before.lang).length ? " Your words are kept if you come back." : ""), { action: { label: "Undo", run: () => void change({ set: before }) } });
  }

  if (!ready)
    return error ? (
      <>
        <Problem>{error}</Problem>
        <Button variant="link" size="text" onClick={() => void load()}>
          Try again
        </Button>
      </>
    ) : (
      <p className="flex items-center gap-2.5 text-muted-foreground" role="status">
        <Spinner /> Loading…
      </p>
    );
  return (
    <>
      <p className="mb-3.5 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
        {isLocal
          ? "In a chat, phrases of a language you’re learning are underlined: press one to see what it means, and to hear it if this computer has a voice for the language. A native voice, and practising how you say them, come with a Learnbetter account: sign in under Account."
          : `In a chat, phrases of a language you’re learning are underlined: press one to hear it and to practise saying it. ${voiceHost ? "A native voice with the accent you choose says them." : "Your browser’s own voice says them, where it has one for the language."}`}
      </p>
      {noVoices && (
        <div className="mb-3.5">
          <Problem>{noVoices}</Problem>
          <Button variant="link" size="text" onClick={() => void loadVoices()}>
            Try again
          </Button>
        </div>
      )}
      <div ref={cards} className="grid gap-3.5">
        {learning.map((l) => (
          <Language
            key={l.lang}
            learning={l}
            voices={noVoices ? undefined : voices}
            open={open === l.lang}
            onOpen={(on) => (stopSample(), setOpen(on ? l.lang : undefined))}
            onAccent={(accent) => setAccent(l, accent)}
            onVoices={setVoices}
            onVoice={async ({ id, name }) => {
              await save({ set: { lang: l.lang, voice: id } });
              stopSample();
              setOpen(undefined);
              toast(`${name} says your ${languageName(l.lang)} phrases now.`);
            }}
            onDrop={() => void drop(l)}
          />
        ))}
      </div>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <PanelButton ref={add} className={cn("pointer-coarse:h-11", learning.length > 0 && "mt-3.5")}>
            {adding ? <Spinner /> : <Plus />} Add a language
          </PanelButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" collisionPadding={8} className="max-h-[min(420px,var(--radix-dropdown-menu-content-available-height))] w-[230px]">
          {languages
            .filter((lang) => !learning.some((l) => l.lang === lang))
            .map((lang) => (
              <DropdownMenuItem key={lang} className="pointer-coarse:h-11" onSelect={() => void start(lang)}>
                {languageName(lang)}
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {!isLocal && (
        <p className="mx-1 mt-6 max-w-[64ch] text-[13px] text-pretty text-muted-foreground">
          {voiceHost && "ElevenLabs gets the phrases it reads aloud. "}When you practise saying a phrase, your recording stays on this device.
        </p>
      )}
    </>
  );
}

/** One language: a card of rows, each something to set for it. */
function Language({
  learning,
  voices,
  open,
  onOpen,
  onAccent,
  onVoices,
  onVoice,
  onDrop,
}: {
  learning: Learning;
  /** Nothing where the browser's own voice speaks, or while they can't be loaded. */
  voices?: VoiceSettings;
  open: boolean;
  onOpen: (open: boolean) => void;
  onAccent: (accent: string) => Promise<void>;
  onVoices: (voices: VoiceSettings) => void;
  /** Rejects with the reason when it can't be used. */
  onVoice: (voice: VoiceChoice) => Promise<void>;
  onDrop: () => void;
}) {
  const { lang, accent, voice } = learning;
  const id = useId();
  const name = languageName(lang);
  const accents = accentsOf(lang);
  const spoken = accents.find((a) => a.name === accent);
  const own = voices?.voices.find((v) => v.id === voice);
  /** The accent that is being saved. */
  const [next, setNext] = useState<string>();
  const toggle = useRef<HTMLButtonElement>(null);
  // The voice that was pressed is gone with its list, and the focus with it.
  useEffect(() => {
    if (!open) return;
    return () => void setTimeout(() => document.activeElement === document.body && toggle.current?.focus());
  }, [open]);
  const choose = (
    <PanelButton
      ref={toggle}
      // As far from the edge as the other rows' choices.
      className={cn("flex-none pointer-coarse:h-11", own && "mr-1.5 max-sm:mr-0.5")}
      aria-expanded={open}
      aria-controls={id + "-voices"}
      aria-label={(own ? "Change the voice for " : "Choose a voice for ") + name}
      onClick={() => onOpen(!open)}
    >
      {own ? "Change" : "Choose a voice"} <ChevronDown className={cn("transition-[rotate] duration-160", open && "rotate-180")} />
    </PanelButton>
  );
  return (
    <Card tabIndex={-1} aria-label={name} className="scroll-my-4 divide-y overflow-hidden outline-none">
      <div className="flex items-center justify-between gap-3 py-2 pr-2.5 pl-[18px] max-sm:pr-1.5 max-sm:pl-3.5">
        <h3 className="text-[15px] font-[650]">{name}</h3>
        <Button variant="ghost" size="sm" className="text-[13px] pointer-coarse:h-11" aria-label={"Remove " + name} onClick={onDrop}>
          Remove
        </Button>
      </div>
      {accents.length > 0 && (
        <SettingRow
          id={id}
          label="Accent"
          about={
            isLocal
              ? "Your teacher uses it."
              : spoken?.judged
                ? `Your teacher uses it, but when you practise you’re judged by ${spoken.judged} sounds. Some that are right can score low.`
                : "Your teacher uses it, and when you practise you’re judged by its sounds."
          }
        >
          {accents.length > 1 ? (
            <Segments
              aria-label={"Accent of " + name}
              aria-describedby={id + "-about"}
              options={accents.map((a) => [a.name, a.name] as const)}
              value={next ?? accent}
              onValueChange={(accent) => {
                setNext(accent);
                void onAccent(accent).then(() => setNext(undefined));
              }}
            />
          ) : (
            <span className="text-[13.5px] text-muted-foreground">{accent}</span>
          )}
        </SettingRow>
      )}
      {voices &&
        (own ? (
          <VoiceRow voice={own}>{choose}</VoiceRow>
        ) : (
          <SettingRow label="Voice" about={(voice ? "Its voice isn’t available any more. " : "") + "The voice of your replies says its phrases until you choose a native one."}>
            {choose}
          </SettingRow>
        ))}
      {voices && open && (
        <div id={id + "-voices"} className="bg-secondary/40 p-3.5 max-sm:p-2">
          <VoicePicker key={accent} settings={voices} chosen={voice} onSettings={onVoices} onUse={onVoice} language={voiceLanguage(lang)} accent={spoken?.find[0]} example={spoken?.said} />
        </div>
      )}
      <LessonSettings learning={learning} />
    </Card>
  );
}
